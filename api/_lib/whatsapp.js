// FDL Premium and Formula Auto Pro only. Disabled until explicitly configured; no messages from this module without consent.
import { createHash, timingSafeEqual } from 'crypto';
import { cmd } from './redis.js';
import { mpFetch } from './mp.js';
import { PRODUTOS } from './produtos.js';
export const waAtivo=produto=>produto==='fdl'?process.env.WA_FDL_ENABLED==='1':produto==='ap'?process.env.WA_AP_ENABLED==='1':false;
export function normalizaTelefone(v){let n=String(v||'').replace(/\D/g,'');if(n.length===11)n='55'+n;return /^55[1-9]\d9\d{8}$/.test(n)?n:''}
const sha=v=>createHash('sha256').update(v).digest('hex');
const env=n=>String(process.env[n]||'').trim();
export function autorizaWA(req){const a=Buffer.from(String(req.headers.authorization||'')),b=Buffer.from('Bearer '+env('WA_JOB_SECRET'));return !!env('WA_JOB_SECRET')&&a.length===b.length&&timingSafeEqual(a,b)}
export async function agendarWhatsApp(id,tipo,segundos,produto){
 if(!waAtivo(produto))return;
 const token=env('QSTASH_TOKEN'),dest=env('WA_JOB_URL'),secret=env('WA_JOB_SECRET');
 if(!token||!/^https:\/\//.test(dest)||!secret){console.warn('wa: fila não configurada');return}
 const k='chk_wa_job:'+tipo+':'+id;
 try{
  if(!await cmd(['SET',k,'1','NX','EX','7776000']))return;
  const r=await fetch('https://qstash.upstash.io/v2/publish/'+dest,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json','Upstash-Forward-Authorization':'Bearer '+secret,...(segundos>0?{'Upstash-Delay':segundos+'s'}:{})},body:JSON.stringify({id,tipo}),signal:AbortSignal.timeout(4000)});
  if(!r.ok)throw Error('fila HTTP '+r.status);
 }catch(e){await cmd(['DEL',k]).catch(()=>{});console.error('wa: falha fila',e.message)}
}
export async function executarWhatsApp(id,tipo){
 if(!waAtivo('fdl')&&!waAtivo('ap'))return 'desativado';
 if(!/^[A-Za-z0-9_-]{1,100}$/.test(id)||!['lembrete','entrega'].includes(tipo))return 'ignorado';
 const raw=await cmd(['GET','chk_order:'+id]);if(!raw)return 'sem pedido';
 const reg=JSON.parse(raw);if(!waAtivo(reg.produto)||reg.avulso||!reg.waConsent||!normalizaTelefone(reg.telefone))return 'sem autorização';
 if(await cmd(['GET','chk_rec_parar:'+reg.email]))return 'opt-out';
 const allowed=env('WA_TEST_PHONE');if(allowed&&normalizaTelefone(allowed)!==reg.telefone)return 'fora do teste';
 if(process.env.VERCEL_ENV!=='production'&&!allowed)return 'preview sem destinatário autorizado';
 const base=env('EVOLUTION_URL').replace(/\/$/,''),key=env('EVOLUTION_API_KEY'),inst=env('EVOLUTION_INSTANCE');
 if(!/^https:\/\//.test(base)||!key||!inst)throw Error('Evolution não configurada');
 const {ok,data}=await mpFetch('/v1/orders/'+encodeURIComponent(id));if(!ok)throw Error('status MP indisponível');
 const status=String(data.status||'').toLowerCase(),det=String(data.transactions?.payments?.[0]?.status_detail||'').toLowerCase();
 const pago=['processed','accredited'].includes(status)||det==='accredited';
 // The checkout requests PT2H per Pix payment. Prefer the provider's issuance/expiry timestamps when available.
 const pay=data.transactions?.payments?.[0]||{};
 const issued=[pay.created_date,pay.date_created,data.created_date,reg.criadoEm].map(v=>Date.parse(v||'')).find(Number.isFinite);
 const expiry=[pay.date_of_expiration,pay.expiration_date].map(v=>Date.parse(v||'')).find(Number.isFinite) ?? (issued+120*60000);
 const vence=Number.isFinite(expiry)?new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(expiry)):'';
 if(tipo==='lembrete'&&(!vence||expiry<=Date.now()))return 'pix vencido ou sem prazo';
 if(tipo==='entrega'&&!pago)return 'não aprovado';
 if(tipo==='lembrete'&&(pago||!['action_required','pending','created'].includes(status)||Date.now()-Date.parse(reg.criadoEm)>105*60000||!reg.retomada))return 'não pendente';
 // One reminder per recipient/product in four days, regardless of duplicate Pix orders; one delivery per approved order.
 const lock=tipo==='lembrete'?'chk_wa_once:'+reg.produto+':'+sha(reg.telefone):'chk_wa_delivery:'+id;
 if(!await cmd(['SET',lock,'tentativa','NX','EX',tipo==='lembrete'?'345600':'7776000']))return 'já tentado';
 const nome=String(reg.nome||'').split(' ')[0]||'cliente';
 const checkout=env('WA_CHECKOUT_BASE').replace(/\/$/,'');
 if(tipo==='lembrete'&&!/^https:\/\//.test(checkout)){await cmd(['DEL',lock]);throw Error('WA_CHECKOUT_BASE ausente')}
 const produto=PRODUTOS[reg.produto];
 const nomeProduto=reg.produto==='fdl'?'Fábrica da Limpeza Premium':'Fórmula Auto Pro';
 const link=checkout+'/'+reg.produto+'#pedido='+reg.retomada;
 const extras=(reg.itens||[]).map(x=>x.nome).filter(Boolean).join(', ');
 const texto=tipo==='lembrete'?
  '*[Mensagem automática]*\n\nOlá, '+nome+'! Aqui é o suporte do João Silva, responsável técnico pelo seu acesso à '+nomeProduto+'. Seu Pix ainda está em aberto. O código tem validade de 2 horas a partir da emissão, com vencimento previsto para '+vence+' (horário de Brasília).\n\nSe quiser concluir sua compra, acesse:\n'+link+'\n\nO pagamento é processado pelo Mercado Pago em nome de Luiz Felipe, nosso sócio e responsável administrativo e financeiro.\n\nEste é o número de suporte do João. Qualquer dúvida, pode chamar por aqui!':
  '*[Mensagem automática]*\n\nOlá, '+nome+'! Seja bem-vindo(a) ao seu acesso '+nomeProduto+'! Seu pagamento foi confirmado e seu acesso está liberado.\nAcesse: '+produto.appUrl+'\nEntre com o e-mail da compra: '+reg.email+'\n'+(extras?'Seu pedido: '+extras+'\n':'')+((reg.flags||[]).includes('form')?'Para a Fórmula Exclusiva, fale conosco por aqui para solicitar suas fórmulas.\n':'')+'As instruções também são enviadas ao seu e-mail. Este é o número de suporte do João Silva. Salve e chame por aqui sempre que precisar de ajuda com as fórmulas!';
 try{
  const r=await fetch(base+'/message/sendText/'+encodeURIComponent(inst),{method:'POST',headers:{apikey:key,'Content-Type':'application/json'},body:JSON.stringify({number:reg.telefone,text:texto}),signal:AbortSignal.timeout(8000)});
  if(!r.ok){console.error('wa: envio falhou',tipo,r.status);await cmd(['SET',lock,'falha HTTP '+r.status,'EX',tipo==='lembrete'?'345600':'7776000']);return 'falha; revisar manualmente'}
  await cmd(['SET',lock,'enviado','EX',tipo==='lembrete'?'345600':'7776000']);return 'enviado';
 }catch(e){console.error('wa: resultado incerto',tipo);return 'incerto; não repetir automaticamente'}
}
