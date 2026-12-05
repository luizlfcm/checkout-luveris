// FDL Premium and Formula Auto Pro only. Disabled until explicitly configured; no messages from this module without consent.
import { createHash, timingSafeEqual } from 'crypto';
import { referenciaPedido } from './referencia.js';
import { cmd } from './redis.js';
import { mpFetch } from './mp.js';
import { PRODUTOS } from './produtos.js';
import { enviarPedidoRecebido, enviarExclusivaSeparada } from './email.js';
export const waAtivo=produto=>produto==='fdl'?process.env.WA_FDL_ENABLED==='1':produto==='ap'?process.env.WA_AP_ENABLED==='1':false;
export function normalizaTelefone(v){let n=String(v||'').replace(/\D/g,'');if(n.length===11)n='55'+n;return /^55[1-9]\d9\d{8}$/.test(n)?n:''}
const sha=v=>createHash('sha256').update(v).digest('hex');
const env=n=>String(process.env[n]||'').trim();
export function autorizaWA(req){const a=Buffer.from(String(req.headers.authorization||'')),b=Buffer.from('Bearer '+env('WA_JOB_SECRET'));return !!env('WA_JOB_SECRET')&&a.length===b.length&&timingSafeEqual(a,b)}
export async function agendarWhatsApp(id,tipo,segundos,produto){
 const emailJob=['pedido_email','exclusiva_email'].includes(tipo);
 if(emailJob?(!['fdl','ap'].includes(produto)||process.env.CHECKOUT_PEDIDO_EMAIL!=='1'):!waAtivo(produto))return;
 const token=env('QSTASH_TOKEN'),dest=env('WA_JOB_URL'),secret=env('WA_JOB_SECRET');
 const qstash=(env('QSTASH_URL')||'https://qstash.upstash.io').replace(/\/+$/,'');
 const bypass=process.env.VERCEL_ENV==='production'?'':env('WA_VERCEL_BYPASS');
 if(!token||!/^https:\/\//.test(dest)||!secret){console.warn('wa: fila não configurada');return}
 const k='chk_wa_job:'+tipo+':'+id;
 try{
  if(!await cmd(['SET',k,'1','NX','EX','7776000']))return;
  const r=await fetch(qstash+'/v2/publish/'+dest,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json','Upstash-Forward-Authorization':'Bearer '+secret,...(bypass?{'Upstash-Forward-x-vercel-protection-bypass':bypass}:{}),...(segundos>0?{'Upstash-Delay':segundos+'s'}:{})},body:JSON.stringify({id,tipo}),signal:AbortSignal.timeout(4000)});
  if(!r.ok)throw Error('fila HTTP '+r.status);
 }catch(e){await cmd(['DEL',k]).catch(()=>{});console.error('wa: falha fila',e.message)}
}
export async function executarWhatsApp(id,tipo){
 const emailJob=['pedido_email','exclusiva_email'].includes(tipo);
 if(!/^[A-Za-z0-9_-]{1,100}$/.test(id)||!['lembrete','entrega','pedido','exclusiva','pedido_email','exclusiva_email'].includes(tipo))return 'ignorado';
 const raw=await cmd(['GET','chk_order:'+id]);if(!raw)return 'sem pedido';
 const reg=JSON.parse(raw);const referencia=reg.referencia||referenciaPedido(reg.produto,id);if(!['fdl','ap'].includes(reg.produto)||!['','form'].includes(reg.avulso||''))return 'ignorado';
 if(emailJob?process.env.CHECKOUT_PEDIDO_EMAIL!=='1':(!waAtivo(reg.produto)||!reg.waConsent||!normalizaTelefone(reg.telefone)))return 'sem autorização';
 if(tipo==='lembrete'&&await cmd(['GET','chk_rec_parar:'+reg.email]))return 'opt-out';
 if(emailJob&&process.env.VERCEL_ENV!=='production'&&(!env('WA_TEST_EMAIL')||env('WA_TEST_EMAIL').toLowerCase()!==reg.email))return 'preview sem e-mail autorizado';
 const allowed=env('WA_TEST_PHONE');if(!emailJob&&allowed&&normalizaTelefone(allowed)!==reg.telefone)return 'fora do teste';
 if(!emailJob&&process.env.VERCEL_ENV!=='production'&&!allowed)return 'preview sem destinatário autorizado';
 const base=env('EVOLUTION_URL').replace(/\/$/,''),key=env('EVOLUTION_API_KEY'),inst=env('EVOLUTION_INSTANCE');
 if(!emailJob&&(!/^https:\/\//.test(base)||!key||!inst))throw Error('Evolution não configurada');
 const {ok,data}=await mpFetch('/v1/orders/'+encodeURIComponent(id));if(!ok)throw Error('status MP indisponível');
 const status=String(data.status||'').toLowerCase(),det=String(data.transactions?.payments?.[0]?.status_detail||'').toLowerCase();
 const pago=['processed','accredited'].includes(status)||det==='accredited';
 // The checkout requests PT2H per Pix payment. Prefer the provider's issuance/expiry timestamps when available.
 const pay=data.transactions?.payments?.[0]||{};
 const issued=[pay.created_date,pay.date_created,data.created_date,reg.criadoEm].map(v=>Date.parse(v||'')).find(Number.isFinite);
 const expiry=[pay.date_of_expiration,pay.expiration_date].map(v=>Date.parse(v||'')).find(Number.isFinite) ?? (issued+120*60000);
 const vence=Number.isFinite(expiry)?new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(expiry)):'';
 const pendente=['lembrete','pedido','pedido_email'].includes(tipo), exclusiva=['exclusiva','exclusiva_email'].includes(tipo);
 if(pendente&&(!vence||expiry<=Date.now()))return 'pix vencido ou sem prazo';
 if(!pendente&&!pago)return 'não aprovado';
 if(pendente&&(pago||!['action_required','pending','created'].includes(status)||Date.now()-Date.parse(reg.criadoEm)>105*60000||!reg.retomada))return 'não pendente';
 // One reminder per recipient/product in four days, regardless of duplicate Pix orders; one delivery per approved order.
 const lock=tipo==='lembrete'?'chk_wa_once:'+reg.produto+':'+sha(reg.telefone):tipo==='entrega'?'chk_wa_delivery:'+id:'chk_tx:'+tipo+':'+id;
 if(exclusiva&&!(reg.flags||[]).includes('form'))return 'não adquirido';
 if(exclusiva){const main=await cmd(['GET',emailJob?'chk_mail_sent:'+id:'chk_wa_delivery:'+id]);if(!main||(emailJob?main!=='1':main!=='enviado'))throw Error('entrega principal ainda não confirmada')}
 if(!await cmd(['SET',lock,'tentativa','NX','EX',tipo==='lembrete'?'345600':'7776000'])){if(tipo==='entrega'&&!reg.avulso&&(reg.flags||[]).includes('form')&&await cmd(['GET',lock])==='enviado')await agendarWhatsApp(id,'exclusiva',60,reg.produto);return 'já tentado'}
 const nome=String(reg.nome||'').split(' ')[0]||'cliente';
 const checkout=env('WA_CHECKOUT_BASE').replace(/\/$/,'');
 if(pendente&&!/^https:\/\//.test(checkout)){await cmd(['DEL',lock]);throw Error('WA_CHECKOUT_BASE ausente')}
 const produto=PRODUTOS[reg.produto];
 const nomeProduto=reg.produto==='fdl'?'Fábrica da Limpeza Premium':'Fórmula Auto Pro';
 const link=checkout+'/'+reg.produto+(reg.avulso?'/'+reg.avulso:'')+'#pedido='+reg.retomada;
 const formLink=new URL(produto.appUrl);formLink.searchParams.set('view','exclusiva');
 if(emailJob){try{const r=tipo==='pedido_email'?await enviarPedidoRecebido(reg,id,link,vence):await enviarExclusivaSeparada(reg,id);if(!r.enviado)throw Error('Resend não aceitou');await cmd(['SET',lock,'enviado','EX','7776000']);return 'enviado'}catch(e){await cmd(['DEL',lock]);throw e}}
 const itens=(reg.itens||[]).map(x=>x.nome).filter(Boolean);
 const lista=(itens.length?itens:[reg.avulso==='form'?'Fórmula Exclusiva':nomeProduto]).map(n=>'✓ '+n).join('\n');
 const valor=Number(reg.valor).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
 const cab='[Mensagem automática]', sep='────────────', saudacao='Olá, '+nome+'!';
 const rodape='Qualquer dúvida, estamos à disposição por aqui!\n\n*Equipe Luveris Digital*\nSuporte técnico — João Silva';
 const recebedor='🔒 *Recebedor do Pix:* Luiz Felipe Correa Miranda, responsável financeiro da Luveris Digital. Pagamento processado pelo Mercado Pago.';
 const prazo='⏳ Pix válido por 2 horas após emissão, até '+vence+' (Brasília).';
 const resumo=['📋 *Resumo do pedido*','*Pedido:* '+referencia,lista,'*Total:* '+valor].join('\n');
 let texto;
 if(tipo==='pedido'){
  texto=[cab,'✅ *Pedido recebido!*',saudacao+' Obrigado pela confiança. Falta apenas um passo para liberar seu acesso.',sep,resumo+'\n🟡 Aguardando pagamento',sep,'📋 *Abrir Pix para copiar*\n'+link,'Abra o link, toque em *Copiar Pix* e cole no Pix Copia e Cola do seu banco.\n'+prazo,recebedor,sep,'📲 *Como acessar seu conteúdo?*\nApós a aprovação, seu acesso será liberado automaticamente e enviado ao seu e-mail.\n\n*Link de acesso ao aplicativo:*\n'+produto.appUrl+'\n\n*E-mail de acesso:* '+reg.email,rodape].join('\n\n');
 }else if(tipo==='lembrete'){
  texto=[cab,'🟡 *Seu pedido está aguardando pagamento*',saudacao+' Passando para lembrar que seu Pix ainda está em aberto.',sep,'*Pedido:* '+referencia+'\n'+lista+'\n*Total:* '+valor, '📋 *Abrir Pix para copiar*\n'+link,'Abra o link, toque em *Copiar Pix* e cole no Pix Copia e Cola do seu banco.',prazo,recebedor,'Após a aprovação, seu acesso será liberado automaticamente. Se já pagou, desconsidere esta mensagem.',rodape].join('\n\n');
 }else if(tipo==='exclusiva'){
  texto=[cab,'🧪 *Sua Fórmula Exclusiva*',saudacao+' Vamos desenvolver de 3 a 5 fórmulas personalizadas para o seu negócio.','*Pedido:* '+referencia,sep,'📋 *Envie sua solicitação*\n'+formLink.href,'Entre com o e-mail da compra:\n'+reg.email,'⏳ *Prazo:* até 5 dias úteis após recebermos as informações necessárias.',rodape].join('\n\n');
 }else if(reg.avulso==='form'){
  texto=[cab,'✅ *Pagamento confirmado!*',saudacao+' Obrigado pela confiança. Você adquiriu a Fórmula Exclusiva.',sep,resumo,sep,'🧪 *Envie sua solicitação*\n'+formLink.href,'Entre com o e-mail da compra:\n'+reg.email,'Vamos desenvolver de 3 a 5 fórmulas personalizadas. Prazo de até 5 dias úteis após recebermos as informações necessárias.','As instruções também são enviadas ao seu e-mail.',rodape].join('\n\n');
 }else{
  texto=[cab,'✅ *Pagamento confirmado! Seu acesso está liberado.*',saudacao+' Seja bem-vindo(a) ao '+nomeProduto+'!',sep,resumo,sep,'📲 *Acesse seu aplicativo*\n'+produto.appUrl,'*E-mail de acesso:*\n'+reg.email,'Entre com o mesmo e-mail usado na compra. As instruções também são enviadas ao seu e-mail.','Salve este número para receber suporte técnico quando precisar.',rodape].join('\n\n');
 }
 try{
  const r=await fetch(base+'/message/sendText/'+encodeURIComponent(inst),{method:'POST',headers:{apikey:key,'Content-Type':'application/json'},body:JSON.stringify({number:reg.telefone,text:texto,linkPreview:false}),signal:AbortSignal.timeout(8000)});
  if(!r.ok){console.error('wa: envio falhou',tipo,r.status);await cmd(['SET',lock,'falha HTTP '+r.status,'EX',tipo==='lembrete'?'345600':'7776000']);return 'falha; revisar manualmente'}
  await cmd(['SET',lock,'enviado','EX',tipo==='lembrete'?'345600':'7776000']);
  if(tipo==='entrega'&&!reg.avulso&&(reg.flags||[]).includes('form'))await agendarWhatsApp(id,'exclusiva',60,reg.produto);
  return 'enviado';
 }catch(e){console.error('wa: resultado incerto',tipo);return 'incerto; não repetir automaticamente'}
}
