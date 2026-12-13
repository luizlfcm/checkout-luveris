// Cria o pedido no Mercado Pago (Pix ou cartão) e registra o que foi comprado.
import { randomUUID } from 'crypto';
import { referenciaPedido } from './_lib/referencia.js';
import { cmd } from './_lib/redis.js';
import { waAtivo, normalizaTelefone, agendarWhatsApp } from './_lib/whatsapp.js';
import { calcular } from './_lib/produtos.js';
import { mpFetch, cpfValido, mensagemRecusa } from './_lib/mp.js';
import { salvarRegistro, processarPedido, statusSimples, statusDetalhado, registrarStatus } from './_lib/pedido.js';
import { agendarRecuperacao } from './_lib/recuperacao.js';
import { precoUpgrade } from './_lib/upgrade.js';
import { calcularPacote } from './_lib/pacote.js';
import { cupomRecAtivo } from './_lib/cupomrec.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método não permitido' });
  if (!process.env.MP_ACCESS_TOKEN || !process.env.KV_REST_API_URL) {
    return res.status(500).json({ error: 'Checkout não configurado.' });
  }
  const b = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});

  const ehPacote = String(b.avulso || '') === 'pacote';
  let calc = ehPacote ? true : calcular(String(b.produto || ''), Array.isArray(b.bumps) ? b.bumps : [], b.saida === true, String(b.avulso || ''));
  if (!calc) return res.status(400).json({ error: 'Produto inválido.' });

  const email = String(b.email || '').trim().toLowerCase();
  if (!EMAIL_RE.test(email) || email.length > 120) return res.status(400).json({ error: 'Confira o e-mail digitado.' });
  // Prevent a Preview purchase from triggering any real customer email or access.
  if (process.env.VERCEL_ENV === 'preview') {
    const allowed = String(process.env.WA_TEST_EMAIL || '').trim().toLowerCase();
    if (!allowed || email !== allowed) return res.status(403).json({ error: 'Ambiente de homologação: utilize o e-mail autorizado para teste.' });
    if (!['fdl','ap'].includes(String(b.produto || ''))) return res.status(403).json({ error: 'Produto não habilitado para homologação.' });
  }
  // Pacote com desconto: o servidor decide o que falta e o preço para este e-mail (só quem já é cliente do produto principal).
  if (ehPacote) {
    calc = await calcularPacote(String(b.produto || ''), email);
    if (!calc) return res.status(400).json({ error: 'Este pacote não está disponível para este e-mail (use o e-mail da sua compra, ou você já tem todos os itens).' });
  }
  // Cupom do último e-mail de recuperação do Pix: desconto só no produto principal, só dentro do prazo (o servidor decide, nunca o navegador).
  if (!ehPacote && !b.avulso) {
    const cp = await cupomRecAtivo(String(b.produto), email);
    if (cp) calc = calcular(String(b.produto), Array.isArray(b.bumps) ? b.bumps : [], false, '', null, cp.pct);
  }
  // Upgrade com janela: o preço depende de quando o e-mail comprou o Essencial (decidido aqui, nunca pelo navegador).
  if (calc.avulso?.janelaH) {
    const pu = await precoUpgrade(String(b.produto), email);
    calc = calcular(String(b.produto), [], false, String(b.avulso), pu.preco);
  }
  // Nome: o digitado no passo 1; se vazio, o do cartão. Limpo e com iniciais maiúsculas.
  const nomeBruto = String(b.nome || (b.card && b.card.nome) || '').replace(/[^\p{L}\s'.-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
  const nome = nomeBruto.toLowerCase().replace(/(^|\s)(\p{L})/gu, (m, a, c) => a + c.toUpperCase());

  const waOpt = ['fdl','ap'].includes(String(b.produto)) && (!b.avulso||b.avulso==='form') && waAtivo(String(b.produto)) && b.waConsent===true;
  const telefone = waOpt ? normalizaTelefone(b.whatsapp) : '';
  if (waOpt && !telefone) return res.status(400).json({error:'Confira o WhatsApp com DDD.'});
  const metodo = b.metodo === 'card' ? 'card' : 'pix';
  let parcelas = 1;
  const orderBody = {
    type: 'online',
    processing_mode: 'automatic',
    total_amount: calc.valor,
    external_reference: `${b.produto}_${Date.now()}`,
    description: calc.itens.map((i) => i.nome).join(' + ').slice(0, 140),
    payer: { email, ...(nome ? { first_name: nome.split(' ')[0], ...(nome.includes(' ') ? { last_name: nome.split(' ').slice(1).join(' ') } : {}) } : {}) },
    transactions: { payments: [] },
  };

  if (metodo === 'pix') {
    // Só para testes: com MP_MODO_TESTE=1 o Mercado Pago aprova o Pix sozinho (first_name APRO).
    if (process.env.MP_MODO_TESTE === '1') orderBody.payer.first_name = 'APRO';
    orderBody.transactions.payments.push({
      amount: calc.valor,
      payment_method: { id: 'pix', type: 'bank_transfer' },
      expiration_time: 'PT2H',
    });
  } else {
    const c = b.card || {};
    if (!c.token || !c.payment_method_id) return res.status(400).json({ error: 'Dados do cartão incompletos.' });
    const MAXP = Math.max(1, Math.min(12, parseInt(process.env.MAX_PARCELAS || '3', 10) || 3));
    parcelas = Math.max(1, Math.min(MAXP, parseInt(c.installments, 10) || 1));
    const cpf = String(c.cpf || '').replace(/\D/g, '');
    if (!cpfValido(cpf)) return res.status(400).json({ error: 'CPF inválido. Confira os números.' });
    orderBody.payer.identification = { type: 'CPF', number: cpf };
    orderBody.transactions.payments.push({
      amount: calc.valor,
      payment_method: { id: String(c.payment_method_id), type: 'credit_card', token: String(c.token), installments: parcelas },
    });
  }

  const { ok, status: http, data } = await mpFetch('/v1/orders', { method: 'POST', body: orderBody, idem: randomUUID() });
  if (!data?.id) {
    console.error('MP create order falhou', http, JSON.stringify(data));
    const detalhe = JSON.stringify(data?.errors || data?.message || '');
    return res.status(400).json({ error: metodo === 'card' ? mensagemRecusa(detalhe) : 'Não foi possível gerar o Pix. Tente novamente.' });
  }

  const fwd = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  // Origem do clique (UTM / fbclid): só texto curto e limpo.
  const adsAllowed=(b.metaAdsAllowed??b.metaConsentimento)===true;
  const atrib = {};
  for (const k of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'utm_id', 'src', 'sck', 'fbclid', 'ref']) {
    if(k==='fbclid'&&!adsAllowed)continue;
    const v = String(b.atrib?.[k] ?? '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 200);
    if (v) atrib[k] = v;
  }
  // iOS / navegador do Instagram nem sempre grava o cookie _fbc: reconstrói a partir do fbclid.
  const fbcFinal = adsAllowed ? (b.fbc || (atrib.fbclid ? `fb.1.${Date.now()}.${atrib.fbclid}` : '')) : '';
  const reg = {
    referencia: referenciaPedido(b.produto,data.id),
    atrib, telefone, waConsent: !!telefone,
    produto: String(b.produto), avulso: calc.avulso ? calc.avulso.id : '', email, nome, flags: calc.flags, bumps: calc.bumps, itens: calc.itens, valor: calc.valor, metodo, parcelas, desconto: calc.saida ? 'saida10' : calc.cupomPct ? `cupom_rec${calc.cupomPct}` : '',
    metaAdsAllowed: adsAllowed, metaConsentimento: b.metaConsentimento===true && adsAllowed, fbp: adsAllowed?(b.fbp||''):'', fbc: fbcFinal, ip: fwd, ua: String(req.headers['user-agent'] || '').slice(0, 250),
    url: String(req.headers.referer || '').slice(0, 250),
    criadoEm: new Date().toISOString(),
  };
  const retomada = metodo==='pix' && ['fdl','ap'].includes(reg.produto) && (!reg.avulso||reg.avulso==='form') ? randomUUID() : '';
  if(retomada) reg.retomada=retomada;
  await salvarRegistro(data.id, reg);
  if(retomada) await cmd(['SET','chk_resume:'+retomada,data.id,'EX','86400']);

  const pay = data.transactions?.payments?.[0] || {};
  const st = statusSimples(data);
  await registrarStatus(data.id, reg, statusDetalhado(data), pay.status_detail); // aba "Checkout" do dashboard

  if (metodo === 'card') {
    if (st === 'aprovado') {
      try { await processarPedido(data.id); } catch (e) { console.error('liberar cartão', e); }
      return res.status(200).json({ ok: true, id: data.id, referencia: reg.referencia, status: 'aprovado', valor: Number(reg.valor), metaAdsAllowed:(reg.metaAdsAllowed??reg.metaConsentimento)===true, metaConsentimento:reg.metaConsentimento===true });
    }
    if (st === 'falhou' || ['rejected', 'failed'].includes(String(pay.status).toLowerCase())) {
      await agendarRecuperacao(reg, 'cartao'); // vale para todos os produtos e links avulsos (RECUPERACAO=0 desliga)
      return res.status(402).json({ error: mensagemRecusa(pay.status_detail) });
    }
    return res.status(200).json({ ok: true, id: data.id, referencia: reg.referencia, status: 'pendente' }); // em análise: o polling acompanha
  }

  const pm = pay.payment_method || {};
  if(retomada&&st==='pendente'&&pm.qr_code) await Promise.all([agendarRecuperacao(reg,'pix',pm.qr_code),agendarWhatsApp(data.id,'pedido_email',0,reg.produto),...(reg.waConsent?[agendarWhatsApp(data.id,'pedido',0,reg.produto),agendarWhatsApp(data.id,'lembrete',900,reg.produto)]:[])]);
  else await agendarRecuperacao(reg,'pix',pm.qr_code||''); // vale para todos os produtos e links avulsos (RECUPERACAO=0 desliga)
  return res.status(200).json({
    ok: true, id: data.id, referencia: reg.referencia, status: 'pendente', valor: calc.valor, retomada,
    pix: { copiaECola: pm.qr_code || '', qrBase64: pm.qr_code_base64 || '', link: pm.ticket_url || '' },
  });
}
