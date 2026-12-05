// Polling, secure resume and authenticated scheduled WhatsApp jobs.
import { processarPedido, statusSimples } from './_lib/pedido.js';
import { cmd } from './_lib/redis.js';
import { referenciaPedido } from './_lib/referencia.js';
import { mpFetch } from './_lib/mp.js';
import { autorizaWA, executarWhatsApp } from './_lib/whatsapp.js';
export default async function handler(req,res){
 res.setHeader('Cache-Control','no-store');
 if(req.method==='POST'){
  if(!autorizaWA(req))return res.status(401).json({error:'não autorizado'});
  try{const b=typeof req.body==='string'?JSON.parse(req.body):req.body||{};return res.status(200).json({resultado:await executarWhatsApp(String(b.id||''),String(b.tipo||''))})}catch(e){console.error('wa job falhou',e.message);return res.status(503).json({error:'falha temporária'})}
 }
 if(req.method!=='GET')return res.status(405).end();
 const token=String(req.query.retomar||'');
 if(token){
  if(!/^[a-f0-9-]{36}$/.test(token))return res.status(404).end();
  try{
   const id=await cmd(['GET','chk_resume:'+token]);if(!id)return res.status(404).end();
   const raw=await cmd(['GET','chk_order:'+id]);if(!raw)return res.status(404).end();
   const reg=JSON.parse(raw);if(reg.retomada!==token||!['fdl','ap'].includes(reg.produto)||reg.produto!==String(req.query.produto||'fdl')||!['','form'].includes(reg.avulso||'')||String(req.query.item||'')!==(reg.avulso||''))return res.status(404).end();
   const {ok,data}=await mpFetch('/v1/orders/'+encodeURIComponent(id));if(!ok)return res.status(503).end();
   const status=statusSimples(data);if(status==='falhou'||status==='reembolsado')return res.status(410).end();
   if(status==='aprovado')await processarPedido(id);
   const pay=data.transactions?.payments?.[0]||{};
   const issued=[pay.created_date,pay.date_created,data.created_date,reg.criadoEm].map(v=>Date.parse(v||'')).find(Number.isFinite);
   const expiry=[pay.date_of_expiration,pay.expiration_date].map(v=>Date.parse(v||'')).find(Number.isFinite) ?? (issued+120*60000);
   if(status==='pendente'&&Number.isFinite(expiry)&&expiry<=Date.now())return res.status(410).end();
   const pm=pay.payment_method||{};
   return res.status(200).json({id,status,referencia:reg.referencia||referenciaPedido(reg.produto,id),email:reg.email,nome:reg.nome,bumps:reg.bumps||[],valor:reg.valor,...(status==='pendente'&&pm.qr_code?{pix:{copiaECola:pm.qr_code,qrBase64:pm.qr_code_base64||''}}:{})})
  }catch(e){console.error('retomada falhou',e.message);return res.status(503).end()}
 }
 const id=String(req.query.id||'').replace(/[^A-Za-z0-9_-]/g,'');if(!id)return res.status(400).json({error:'id ausente'});
 try{const r=await processarPedido(id);return res.status(200).json({status:r.status})}catch(e){console.error('status',e);return res.status(200).json({status:'pendente'})}
}
