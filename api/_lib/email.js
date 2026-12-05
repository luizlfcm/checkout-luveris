// E-mails via Resend (mesmo visual/remetente dos fluxos do n8n).
// Só envia se RESEND_API_KEY estiver configurada. Falhas nunca derrubam a liberação.
import { createHash } from 'crypto';
import { referenciaPedido } from './referencia.js';
import { LOGO_LUVERIS_JPEG } from './brand-logo.js';
import { PRODUTOS, precoItem } from './produtos.js';

const WA = 'https://wa.me/5511955073898';
const CONTATO = 'contato@luverisgroup.com.br';
const BASE = 'https://pagamento.luverisgroup.com.br';
const LOGO = 'cid:luveris-logo';
// "MARIA DA SILVA" -> "Maria"
const primeiroNome = (n) => { const w = String(n || '').trim().split(/\s+/)[0] || ''; return w ? w.charAt(0).toUpperCase() + w.slice(1).toLowerCase() : ''; };
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function moldura(p, titulo, subtitulo, miolo, suporte = true, zapTexto = '') {
  const bloco = suporte ? `<div style="background:#1a1f26;border-radius:12px;padding:20px;text-align:center;margin-top:28px">
<p style="color:#f2f4f6;font-size:15px;margin:0 0 6px">💬 <b>Dúvidas técnicas? Fale direto com o especialista (João Silva)</b></p>
<p style="color:#8b95a1;font-size:13px;margin:0 0 14px">WhatsApp: (11) 95507-3898</p>
<a href="${WA}?text=${encodeURIComponent(zapTexto || `Olá João! Comprei o ${p.nome} e tenho uma dúvida.`)}" style="display:inline-block;background:#25D366;color:#fff;padding:12px 24px;border-radius:10px;text-decoration:none;font-weight:700;font-size:14px">Chamar no WhatsApp</a></div>` : '';
  return `<!DOCTYPE html><html><head><meta charset="UTF-8"></head>
<body style="margin:0;padding:0;background:#f0f0f0;font-family:Arial,sans-serif">
<table width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:20px 0">
<table width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%">
<tr><td style="background:${p.bg};padding:32px;text-align:center;border-radius:16px 16px 0 0;border-top:4px solid ${p.cor}">
<img src="${LOGO}" width="144" alt="Luveris Digital Ltda." style="display:block;margin:0 auto 16px;width:144px;height:auto;background:#fff;border-radius:10px"><h1 style="color:${p.cor};font-size:22px;margin:8px 0 4px">${esc(titulo)}</h1>
<p style="color:#aaa;font-size:13px;margin:0">${esc(subtitulo)}</p></td></tr>
<tr><td style="background:#111418;padding:32px">${miolo}${bloco}</td></tr>
<tr><td style="background:#080B0F;padding:24px 16px;text-align:center;border-radius:0 0 16px 16px">
<p style="color:#f2f4f6;font-size:15px;font-weight:700;margin:0 0 2px">Responsável técnico: João Silva</p>
<p style="color:#aab3bd;font-size:12px;margin:0 0 20px">Engenheiro Químico · responsável pelo conteúdo de ${esc(p.nome)}</p>
<p style="color:#f2f4f6;font-size:14px;font-weight:700;margin:0 0 8px">Luveris Digital</p>
<p style="color:#6b7683;font-size:10.5px;line-height:1.6;margin:0">Responsável administrativo e financeiro: Luiz Felipe Correa Miranda<br>53.168.292 LUIZ FELIPE CORREA MIRANDA · CNPJ 53.168.292/0001-32<br>
${suporte ? 'Garantia de 30 dias · ' : ''}Reembolso, pagamento e demais assuntos:<br>
<a href="mailto:${CONTATO}" style="color:#6b7683">${CONTATO}</a></p></td></tr>
</table></td></tr></table></body></html>`;
}

async function resend(p, to, subject, html, text, agendarEm = '', idem = '') {
  const key = process.env.RESEND_API_KEY;
  if (!key) return { enviado: false, motivo: 'resend não configurado' };
  const body = { from: process.env.EMAIL_FROM || p.emailFrom, to: [to], subject, html, text };
  if (html.includes('cid:luveris-logo')) body.attachments=[{filename:'luveris-digital.jpg',content:LOGO_LUVERIS_JPEG,content_id:'luveris-logo',content_type:'image/jpeg'}];
  body.reply_to = process.env.EMAIL_REPLY_TO || CONTATO;
  if (agendarEm) body.scheduled_at = agendarEm; // ISO 8601; o Resend aceita até 30 dias à frente
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', ...(idem?{'Idempotency-Key':idem}:{}) }, body: JSON.stringify(body),
  });
  if (!r.ok) { console.error('resend falhou', r.status, await r.text().catch(() => '')); return { enviado: false, motivo: `HTTP ${r.status}` }; }
  const j = await r.json().catch(() => ({}));
  return { enviado: true, id: j.id || '' };
}

export async function enviarEntrega(reg) {
  const p = PRODUTOS[reg.produto];
  if (!p) return { enviado: false, motivo: 'produto desconhecido' };
  const pac = reg.avulso === 'pacote'; // pacote com desconto: vários itens de uma vez
  const av = reg.avulso && !pac ? (p.avulsos || []).find((a) => a.id === reg.avulso) : null; // compra avulsa (link dentro do app)
  const extras = av || pac ? [] : p.bumps.filter((b) => (reg.bumps || []).includes(b.id));
  const itensPac = pac ? (p.avulsos || []).filter((a) => (reg.flags || []).includes(a.flag)) : [];
  const comprados = pac ? itensPac.map((a) => a.nome) : av ? [av.nome] : [p.nome, ...extras.map((b) => b.nome)];
  const comApp = av ? (av.whatsapp ? [] : [av.nome]) : [p.nome, ...extras.filter((b) => !b.whatsapp).map((b) => b.nome)];
  const comZap = pac ? itensPac.filter((a) => a.whatsapp) : av ? (av.whatsapp ? [av] : []) : extras.filter((b) => b.whatsapp);
  const soZap = pac ? (itensPac.length > 0 && itensPac.every((a) => a.whatsapp)) : !!(av && av.whatsapp); // entrega manual: sem botão do app

  const nomeCli = primeiroNome(reg.nome);
  const appUrl = (av && av.appUrl) || p.appUrl;
  let miolo = `<p style="color:#f2f4f6;font-size:16px">Olá${nomeCli ? ', ' + esc(nomeCli) : ''}!</p>
<p style="color:#8b95a1;font-size:14px;line-height:1.7">Seu pagamento foi confirmado.${reg.referencia ? ' Pedido: <b>'+esc(reg.referencia)+'</b>.' : ''} Você comprou:</p>
<ul style="color:#f2f4f6;font-size:15px;line-height:1.6">${comprados.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>
${soZap ? '' : `<p style="color:#8b95a1;font-size:14px;line-height:1.7">Para acessar, toque no botão abaixo e faça login com este e-mail:</p>
<div style="background:#1a1f26;border-radius:10px;padding:16px;margin:16px 0;text-align:center">
<p style="color:#aaa;font-size:12px;margin:0 0 6px">Seu e-mail de acesso</p>
<p style="color:#fff;font-size:18px;font-weight:700;margin:0">${esc(reg.email)}</p></div>
<p style="color:#8b95a1;font-size:13px">Este e-mail é sua chave de acesso. Guarde-o com cuidado.</p>
<div style="text-align:center;margin:28px 0"><a href="${esc(appUrl)}" style="display:inline-block;background:${p.cor};color:#fff;padding:14px 28px;border-radius:12px;text-decoration:none;font-weight:700;font-size:15px">Acessar agora</a></div>`}`;
  for (const b of comZap) {
    if(b.flag==='form'&&['fdl','ap'].includes(reg.produto)){const link=new URL(p.appUrl);link.searchParams.set('view','exclusiva');miolo+=`<div style="border-top:1px solid #1e2530;padding-top:20px"><p style="color:#fff"><b>Fórmula Exclusiva</b></p><p style="color:#aab3bd">Entre com o e-mail da compra e preencha o formulário de solicitação.</p><a style="color:${p.cor}" href="${esc(link.href)}">Preencher formulário</a></div>`;continue;}
    miolo += `<div style="border-top:1px solid #1e2530;padding-top:20px;margin-top:8px">
<p style="color:#f2f4f6;font-size:15px"><b>${esc(b.nome)}</b></p>
<p style="color:#8b95a1;font-size:14px;line-height:1.7">Seu pedido foi confirmado! Entre em contato pelo WhatsApp para enviar as informações e iniciamos o desenvolvimento.</p>
<div style="text-align:center;margin:20px 0"><a href="${WA}?text=${encodeURIComponent(b.whatsapp)}" style="display:inline-block;background:#25D366;color:#fff;padding:14px 28px;border-radius:12px;text-decoration:none;font-weight:700;font-size:15px">Enviar mensagem no WhatsApp</a></div></div>`;
  }
  // Convite para a Comunidade (só na compra do produto principal e só se COMUNIDADE_URL estiver configurada).
  const comUrl = String(process.env.COMUNIDADE_URL || '').trim().replace(/\/+$/, '');
  if (/^https:\/\//.test(comUrl) && (!reg.avulso || av?.principal)) {
    miolo += `<div style="border-top:1px solid #1e2530;padding-top:20px;margin-top:8px">
<p style="color:#f2f4f6;font-size:15px"><b>💬 Entre no Clube da Renda Extra</b></p>
<p style="color:#8b95a1;font-size:14px;line-height:1.7">Tire dúvidas, mostre seus resultados e troque receitas com outros alunos. Entre com este mesmo e-mail (${esc(reg.email)}).</p>
<div style="text-align:center;margin:18px 0"><a href="${esc(comUrl)}/?utm_source=email&utm_medium=entrega" style="display:inline-block;background:#1a1f26;color:#fff;border:1px solid ${p.cor};padding:13px 26px;border-radius:12px;text-decoration:none;font-weight:700;font-size:15px">Entrar no clube</a></div></div>`;
  }
  miolo += `<p style="color:#8b95a1;font-size:13px">🛡️ Você tem 30 dias de garantia.</p>`;
  if (!av && p.upsell) miolo += blocoUpsell(p, reg, Date.now() + (upgDe(p).janelaH || 72) * 3600 * 1000, 'upg_entrega');

  const text = `Olá${nomeCli ? ', ' + nomeCli : ''}! Seu pagamento foi confirmado (${comprados.join(', ')}).${reg.referencia?' Pedido: '+reg.referencia+'.':''}\n` +
    (soZap ? '' : `Acesse ${appUrl} e faça login com o e-mail: ${reg.email}\n`) +
    (!av && p.upsell ? textoUpsell(p, reg, Date.now() + (upgDe(p).janelaH || 72) * 3600 * 1000, 'upg_entrega') : '') +
    comZap.map((b) => b.flag==='form'&&['fdl','ap'].includes(reg.produto)?`\nFórmula Exclusiva: acesse ${p.appUrl}?view=exclusiva com o e-mail da compra e preencha o formulário.\n`:`\n${b.nome}: envie as informações pelo WhatsApp ${WA}\n`).join('') +
    `\n30 dias de garantia. Dúvidas técnicas: WhatsApp do especialista (João Silva) (11) 95507-3898. Reembolso e demais assuntos: ${CONTATO}.\nResponsável técnico: João Silva - Responsável administrativo e financeiro: Luiz Felipe Correa Miranda - CNPJ 53.168.292/0001-32`;
  const titulo = 'Acesso Liberado!';
  void comApp;
  return resend(p, reg.email, `${pac ? 'Pacote' : av ? av.nome : p.nome} - Acesso liberado!`, moldura(p, titulo, pac ? comprados.join(' + ') : av ? av.nome : p.nome, miolo), text);
}

export async function enviarReembolso(reg) {
  const p = PRODUTOS[reg.produto];
  if (!p) return { enviado: false, motivo: 'produto desconhecido' };
  const nomeCli = primeiroNome(reg.nome);
  const nomeCompra = reg.avulso === 'pacote' ? 'Pacote com desconto' : (reg.avulso && (p.avulsos || []).find((a) => a.id === reg.avulso)?.nome) || p.nome;
  const miolo = `<p style="color:#f2f4f6;font-size:16px">Olá${nomeCli ? ', ' + esc(nomeCli) : ''}!</p>
<p style="color:#8b95a1;font-size:14px;line-height:1.7">Seu reembolso de <strong>${esc(nomeCompra)}</strong> foi processado com sucesso. O acesso ao produto foi encerrado conforme solicitado.</p>
<div style="background:#1a1f26;border-radius:10px;padding:14px;border-left:3px solid ${p.cor};margin-top:20px">
<p style="color:#8b95a1;font-size:13px;margin:0">Se mudou de ideia ou tem alguma dúvida, responda este e-mail ou escreva para <a href="mailto:${CONTATO}" style="color:${p.cor}">${CONTATO}</a>.</p></div>`;
  const text = `Olá! Seu reembolso de ${nomeCompra} foi processado. Dúvidas? Responda este e-mail (${CONTATO}).`;
  return resend(p, reg.email, `Reembolso confirmado — ${nomeCompra}`, moldura(p, 'Reembolso Confirmado', nomeCompra, miolo, false), text);
}

// ---------- Recuperação de vendas (Pix pendente / cartão recusado) ----------
// Token do link "não quero mais lembretes" (impede que terceiros bloqueiem e-mails alheios).
export function tokenParar(email) {
  const seg = process.env.RECUPERACAO_SEGREDO || process.env.MP_WEBHOOK_SECRET || process.env.RESEND_API_KEY || '';
  return createHash('sha256').update(`${seg}|${String(email).toLowerCase()}`).digest('hex').slice(0, 24);
}
const urlParar = (email) => `${BASE}/api/parar?e=${encodeURIComponent(email)}&t=${tokenParar(email)}`;
const brl = (v) => Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });


// ---------- Upgrade Essencial -> Completa (bloco na entrega + e-mails do dia 1 e do dia 3) ----------
const brl2 = (v) => Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const quandoBR = (ms) => {
  const d = new Date(ms);
  const dia = d.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo', weekday: 'long', day: '2-digit', month: '2-digit' });
  const hora = d.toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' });
  return `${dia} às ${hora}`;
};
const linkUpg = (reg, campanha) => `${BASE}/${reg.produto}/upg?email=${encodeURIComponent(reg.email)}&utm_source=email&utm_medium=email&utm_campaign=${campanha}`;
const upgDe = (p) => (p.avulsos || []).find((a) => a.id === 'upg');
// Prévia do app completo (abre com o upgrade com crédito + contador; ver apps Completa). Link secundário, nunca no lugar do botão de compra.
const linkPrevia = (p, reg, campanha) => `${upgDe(p).appUrl || ''}?preview=1&from=ess&email=${encodeURIComponent(reg.email)}&utm_source=email&utm_medium=email&utm_campaign=previa_${campanha}`;

function blocoUpsell(p, reg, expiraEm, campanha, comTitulo = true) {
  const u = p.upsell, a = upgDe(p);
  const lis = u.bullets.map((b) => `<li style="margin:0 0 8px">${b}</li>`).join('');
  return `<div style="border:2px solid ${p.cor};border-radius:14px;padding:22px 18px;margin:28px 0 8px;background:#0f1318">
${comTitulo ? `<p style="color:${p.cor};font-size:11px;font-weight:800;letter-spacing:1.5px;text-transform:uppercase;margin:0 0 8px">${esc(u.kicker)}</p>
<p style="color:#fff;font-size:20px;font-weight:800;line-height:1.25;margin:0 0 10px">${esc(u.titulo)}</p>
<p style="color:#aab3bd;font-size:14px;line-height:1.7;margin:0 0 14px">${esc(u.lead)}</p>` : ''}
<ul style="color:#e6ebf0;font-size:14px;line-height:1.55;padding-left:20px;margin:0 0 16px">${lis}</ul>
<div style="background:#1a1f26;border-radius:10px;padding:14px;text-align:center;margin:0 0 14px">
<p style="color:#aab3bd;font-size:13px;margin:0 0 4px">${esc(u.nome)}: <s>${brl2(a.precoCheio)}</s> menos seu crédito de ${brl2(u.credito)}</p>
<p style="color:${p.cor};font-size:34px;font-weight:900;margin:0">${brl2(a.preco)}</p>
<p style="color:#8b95a1;font-size:12px;margin:4px 0 0">pagamento único · garantia de 30 dias</p></div>
<div style="text-align:center"><a href="${esc(linkUpg(reg, campanha))}" style="display:inline-block;background:${p.cor};color:#fff;padding:15px 28px;border-radius:12px;text-decoration:none;font-weight:800;font-size:15px">${esc(u.cta)} por ${brl2(a.preco)} →</a></div>
<p style="color:#8b95a1;font-size:12px;line-height:1.6;text-align:center;margin:12px 0 0">⏳ Seu crédito vale até <b style="color:#e6ebf0">${esc(quandoBR(expiraEm))}</b>. Depois disso, a ${esc(u.nome)} volta a ${brl2(a.precoCheio)}.</p>
<p style="text-align:center;margin:14px 0 0"><a href="${esc(linkPrevia(p, reg, campanha))}" style="color:#aab3bd;font-size:13px;text-decoration:underline">👀 Quer ver por dentro antes? Veja a prévia grátis da ${esc(u.nome)}</a></p></div>`;
}
const textoUpsell = (p, reg, expiraEm, campanha) => {
  const u = p.upsell, a = upgDe(p);
  return `\n${u.titulo}\n${u.nome} por ${brl2(a.preco)} (crédito do Essencial já descontado; preço cheio ${brl2(a.precoCheio)}). Vale até ${quandoBR(expiraEm)}.\n${linkUpg(reg, campanha)}\nQuer ver por dentro antes? Prévia grátis: ${linkPrevia(p, reg, campanha)}\n`;
};

// tipo: 'd1' (1 dia depois) ou 'd3' (6h antes de a janela fechar). Agendado no Resend; cancelado se a pessoa comprar/parar.
export async function enviarUpsell(reg, tipo, { agendarEm = '', expiraEm = 0 } = {}) {
  const p = PRODUTOS[reg.produto];
  if (!p?.upsell) return { enviado: false, motivo: 'sem upsell' };
  const a = upgDe(p), u = p.upsell;
  const nomeCli = primeiroNome(reg.nome);
  const ola = `<p style="color:#f2f4f6;font-size:16px">Olá${nomeCli ? ', ' + esc(nomeCli) : ''}!</p>`;
  const entrada = reg.produto === 'apess' ? 'Shampoo Automotivo Neutro (o de maior volume de venda da linha automotiva)' : 'Multiuso Tradicional (o produto mais vendido em qualquer linha de limpeza)';
  const parar = `<p style="color:#8b95a1;font-size:12px;line-height:1.6;margin-top:24px">Não quer mais receber mensagens sobre estas ofertas? <a href="${esc(urlParar(reg.email))}" style="color:#8b95a1">Clique aqui para parar</a>.</p>`;
  let assunto, titulo, miolo, texto;
  if (tipo === 'd1') {
    assunto = 'Já fez sua primeira receita? (e um convite)'; titulo = 'Como está indo?';
    miolo = `${ola}<p style="color:#8b95a1;font-size:14px;line-height:1.7">Ontem você entrou no ${esc(p.nome)}. Um conselho de quem formula há mais de 10 anos: <b style="color:#fff">comece pequeno</b>. Faça um lote de teste de 1 litro com a receita de entrada, <b style="color:#fff">${esc(entrada)}</b>, e siga a ordem do modo de preparo. Foi assim que a maioria dos produtores começou.</p>
<p style="color:#8b95a1;font-size:14px;line-height:1.7">E um lembrete: o seu crédito de ${brl2(u.credito)} para a ${esc(u.nome)} segue valendo.</p>${blocoUpsell(p, reg, expiraEm, 'upg_d1', false)}${parar}`;
    texto = `Olá${nomeCli ? ', ' + nomeCli : ''}! Como está indo? Comece com um lote de teste de 1 litro da receita de entrada: ${entrada}.${textoUpsell(p, reg, expiraEm, 'upg_d1')}Para parar de receber: ${urlParar(reg.email)}`;
  } else if (tipo === 'ex') {
    const f = (p.avulsos || []).find((x) => x.id === 'form');
    const linkEx = `${BASE}/${reg.produto}/form?email=${encodeURIComponent(reg.email)}&utm_source=email&utm_medium=email&utm_campaign=exclusiva_d5`;
    assunto = 'Uma fórmula feita só para o seu negócio'; titulo = 'Fórmula Exclusiva';
    miolo = `${ola}<p style="color:#8b95a1;font-size:14px;line-height:1.7">Já se passaram alguns dias desde que você entrou no ${esc(p.nome)}. Se alguma das receitas ficou perto do que você quer vender, mas não exatamente, <b style="color:#fff">existe um caminho mais rápido</b>.</p>
<p style="color:#8b95a1;font-size:14px;line-height:1.7">Na <b style="color:#fff">Fórmula Exclusiva</b>, o especialista (engenheiro químico) cria de <b style="color:#fff">3 a 5 fórmulas pensadas para o seu negócio</b>: o seu público, a sua região, o seu custo e o seu diferencial. Você conta o que precisa pelo WhatsApp e recebe tudo pronto em <b style="color:#fff">até 5 dias úteis</b>.</p>
<div style="background:#1a1f26;border-radius:10px;padding:14px;text-align:center;margin:18px 0"><p style="color:${p.cor};font-size:34px;font-weight:900;margin:0">${brl2(f.preco)}</p><p style="color:#8b95a1;font-size:12px;margin:4px 0 0">pagamento único · garantia de 30 dias</p></div>
<div style="text-align:center"><a href="${esc(linkEx)}" style="display:inline-block;background:${p.cor};color:#fff;padding:15px 28px;border-radius:12px;text-decoration:none;font-weight:800;font-size:15px">Quero minha Fórmula Exclusiva →</a></div>${parar}`;
    texto = `Olá${nomeCli ? ', ' + nomeCli : ''}! Na Fórmula Exclusiva o especialista cria de 3 a 5 fórmulas feitas para o seu negócio, entregues pelo WhatsApp em até 5 dias úteis, por ${brl2(f.preco)}: ${linkEx}\nPara parar de receber: ${urlParar(reg.email)}`;
  } else {
    assunto = `Seu crédito de ${brl2(u.credito)} termina hoje`; titulo = 'Última chamada do seu crédito';
    miolo = `${ola}<p style="color:#8b95a1;font-size:14px;line-height:1.7">Só um aviso rápido: <b style="color:#fff">seu crédito de ${brl2(u.credito)} termina hoje, às ${esc(new Date(expiraEm).toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' }))}</b>. Depois disso, a ${esc(u.nome)} volta ao preço cheio de ${brl2(a.precoCheio)}.</p>
<p style="color:#8b95a1;font-size:14px;line-height:1.7">Se você pretende vender de verdade, a linha completa é o que faz diferença: mais fórmulas, mais tipos de cliente e as ferramentas para precificar e rotular.</p>${blocoUpsell(p, reg, expiraEm, 'upg_d3', false)}${parar}`;
    texto = `Olá${nomeCli ? ', ' + nomeCli : ''}! Seu crédito de ${brl2(u.credito)} termina hoje. Depois, a ${u.nome} volta a ${brl2(a.precoCheio)}.${textoUpsell(p, reg, expiraEm, 'upg_d3')}Para parar de receber: ${urlParar(reg.email)}`;
  }
  return resend(p, reg.email, assunto, moldura(p, titulo, p.nome, miolo, true, tipo === 'ex' ? 'Olá João! Tenho uma dúvida sobre a Fórmula Exclusiva.' : `Olá João! Tenho uma dúvida sobre a ${u.nome}.`), texto, agendarEm);
}

// Cupom do pacote (pv3 = dia 3, pv4 = reta final): todos os itens que a pessoa ainda não tem, com pct% de desconto até expiraEm.
async function enviarCupomPacote(reg, p, tipo, { agendarEm = '', faltam = [], expiraEm = 0, pct = 30 } = {}) {
  if (!faltam.length || !expiraEm) return { enviado: false, motivo: 'nada a oferecer' };
  const nomeCli = primeiroNome(reg.nome);
  const ola = `<p style="color:#f2f4f6;font-size:16px">Olá${nomeCli ? ', ' + esc(nomeCli) : ''}!</p>`;
  const link = `${BASE}/${reg.produto}/pacote?email=${encodeURIComponent(reg.email)}&utm_source=email&utm_medium=email&utm_campaign=posvenda_pacote_${tipo}`;
  const parar = `<p style="color:#8b95a1;font-size:12px;line-height:1.6;margin-top:24px">Não quer mais receber mensagens sobre estas ofertas? <a href="${esc(urlParar(reg.email))}" style="color:#8b95a1">Clique aqui para parar</a>.</p>`;
  const cheio = faltam.reduce((t, i) => t + Math.round(i.preco * 100), 0);
  const com = Math.round(cheio * (100 - pct) / 100);
  const lis = faltam.map((i) => `<li style="margin:0 0 10px"><b style="color:#fff">${esc(i.nome)}</b>${i.desc ? `<br><span style="color:#aab3bd;font-size:13px">${esc(i.desc)}</span>` : ''}</li>`).join('');
  const ate = quandoBR(expiraEm);
  const ultimo = tipo === 'pv4';
  const assunto = ultimo ? `Últimas horas: ${pct}% de desconto no que falta no seu acesso` : `${pct}% de desconto no que falta no seu acesso`;
  const titulo = ultimo ? 'Seu desconto termina em breve' : `${pct}% de desconto para você`;
  const intro = ultimo
    ? `Um aviso rápido: o seu desconto de <b style="color:#fff">${pct}%</b> vale só até <b style="color:#fff">${esc(ate)}</b>. Depois disso, cada item volta ao preço normal.`
    : `Você já está dentro da ${esc(p.nome)}. Para completar o seu acesso, separei uma condição especial: <b style="color:#fff">${pct}% de desconto</b> em tudo o que você ainda não tem, liberado de uma vez no mesmo e-mail.`;
  const miolo = `${ola}<p style="color:#8b95a1;font-size:14px;line-height:1.7">${intro}</p>
<ul style="color:#e6ebf0;font-size:14px;line-height:1.55;padding-left:20px;margin:16px 0">${lis}</ul>
<div style="background:#1a1f26;border-radius:10px;padding:14px;text-align:center;margin:18px 0">
<p style="color:#aab3bd;font-size:13px;margin:0 0 4px">${faltam.length > 1 ? 'Os itens separados' : 'Preço normal'}: <s>${brl2(cheio / 100)}</s> · ${pct}% de desconto</p>
<p style="color:${p.cor};font-size:34px;font-weight:900;margin:0">${brl2(com / 100)}</p>
<p style="color:#8b95a1;font-size:12px;margin:4px 0 0">pagamento único · válido até ${esc(ate)} · garantia de 30 dias</p></div>
<div style="text-align:center"><a href="${esc(link)}" style="display:inline-block;background:${p.cor};color:#fff;padding:15px 28px;border-radius:12px;text-decoration:none;font-weight:800;font-size:15px">Quero o desconto de ${pct}% →</a></div>${parar}`;
  const texto = `Olá${nomeCli ? ', ' + nomeCli : ''}! ${pct}% de desconto no que falta no seu acesso (${faltam.map((i) => i.nome).join(' + ')}): de ${brl2(cheio / 100)} por ${brl2(com / 100)}, válido até ${ate}.\n${link}\nPara parar de receber: ${urlParar(reg.email)}`;
  return resend(p, reg.email, assunto, moldura(p, titulo, p.nome, miolo, true, `Olá João! Tenho uma dúvida sobre o pacote com desconto.`), texto, agendarEm);
}

// Texto do item "limp" no pós-venda de cada produto principal.
const IDEIA_LIMP = {
  fdl: { frase: 'quem fabrica produtos de limpeza costuma conseguir vender também, para o mesmo cliente, produtos de estética automotiva.', oque: 'fórmulas profissionais de estética automotiva, no mesmo padrão da Fábrica da Limpeza, prontas para produzir e vender.', cta: 'Quero o Ouro Automotivo' },
  ap: { frase: 'quem fabrica produtos automotivos costuma conseguir vender também, para o mesmo cliente, produtos de limpeza.', oque: 'fórmulas profissionais de limpeza doméstica e industrial, no mesmo padrão da Fórmula Auto Pro, prontas para produzir e vender.', cta: 'Quero as 50 Fórmulas de Limpeza' },
};
// Pós-venda do produto principal (sem upgrade): oferece um item que a pessoa ainda não tem. plano = { item, tipo }.
export async function enviarPosVenda(reg, plano, opts = {}) {
  const { agendarEm = '' } = opts;
  const p = PRODUTOS[reg.produto];
  if (!p) return { enviado: false, motivo: 'produto desconhecido' };
  if (plano.tipo === 'pv3' || plano.tipo === 'pv4') return enviarCupomPacote(reg, p, plano.tipo, opts);
  const it = (p.avulsos || []).find((a) => a.id === plano.item);
  if (!it) return { enviado: false, motivo: 'item desconhecido' };
  const bump = (p.bumps || []).find((b) => b.id === plano.item);
  const de = bump && bump.de > it.preco ? bump.de : 0;
  const nomeCli = primeiroNome(reg.nome);
  const ola = `<p style="color:#f2f4f6;font-size:16px">Olá${nomeCli ? ', ' + esc(nomeCli) : ''}!</p>`;
  const link = `${BASE}/${reg.produto}/${it.id}?email=${encodeURIComponent(reg.email)}&utm_source=email&utm_medium=email&utm_campaign=posvenda_${it.id}`;
  const parar = `<p style="color:#8b95a1;font-size:12px;line-height:1.6;margin-top:24px">Não quer mais receber mensagens sobre estas ofertas? <a href="${esc(urlParar(reg.email))}" style="color:#8b95a1">Clique aqui para parar</a>.</p>`;
  const preco = (cta) => `<div style="background:#1a1f26;border-radius:10px;padding:14px;text-align:center;margin:18px 0">
<p style="color:#aab3bd;font-size:13px;margin:0 0 4px">${esc(it.nome)}${de ? `: <s>${brl2(de)}</s>` : ''}</p>
<p style="color:${p.cor};font-size:34px;font-weight:900;margin:0">${brl2(it.preco)}</p>
<p style="color:#8b95a1;font-size:12px;margin:4px 0 0">pagamento único · garantia de 30 dias</p></div>
<div style="text-align:center"><a href="${esc(link)}" style="display:inline-block;background:${p.cor};color:#fff;padding:15px 28px;border-radius:12px;text-decoration:none;font-weight:800;font-size:15px">${esc(cta)} →</a></div>`;
  let assunto, titulo, miolo, texto;
  if (it.id === 'limp') {
    assunto = 'Já fez sua primeira receita? (e uma ideia para ampliar sua linha)'; titulo = 'Como está indo?';
    miolo = `${ola}<p style="color:#8b95a1;font-size:14px;line-height:1.7">Ontem você entrou na ${esc(p.nome)}. Um conselho de quem formula há mais de 10 anos: <b style="color:#fff">comece pequeno</b>. Faça um lote de teste de 1 litro de uma receita simples, anote o resultado e só depois aumente a produção.</p>
<p style="color:#8b95a1;font-size:14px;line-height:1.7">E uma ideia para quando você estiver produzindo: ${esc(IDEIA_LIMP[reg.produto] ? IDEIA_LIMP[reg.produto].frase : 'dá para ampliar a sua linha vendendo para o mesmo cliente.')} Conheça o pacote <b style="color:#fff">${esc(it.nome)}</b>: ${esc(IDEIA_LIMP[reg.produto] ? IDEIA_LIMP[reg.produto].oque : 'fórmulas profissionais, prontas para produzir e vender.')}</p>${preco(IDEIA_LIMP[reg.produto] ? IDEIA_LIMP[reg.produto].cta : 'Quero este item')}${parar}`;
    texto = `Olá${nomeCli ? ', ' + nomeCli : ''}! Como está indo? Comece com um lote de teste de 1 litro. Para ampliar sua linha: ${it.nome} por ${brl2(it.preco)}${de ? ` (de ${brl2(de)})` : ''}: ${link}\nPara parar de receber: ${urlParar(reg.email)}`;
  } else if (it.id === 'form') {
    assunto = 'Uma fórmula feita só para o seu negócio'; titulo = 'Fórmula Exclusiva';
    miolo = `${ola}<p style="color:#8b95a1;font-size:14px;line-height:1.7">Já se passaram alguns dias desde que você entrou na ${esc(p.nome)}. Se alguma das receitas ficou perto do que você quer vender, mas não exatamente, <b style="color:#fff">existe um caminho mais rápido</b>.</p>
<p style="color:#8b95a1;font-size:14px;line-height:1.7">Na <b style="color:#fff">Fórmula Exclusiva</b>, o especialista (engenheiro químico) cria de <b style="color:#fff">3 a 5 fórmulas pensadas para o seu negócio</b>: o seu público, a sua região e o seu orçamento. Você recebe tudo pelo WhatsApp, em até 5 dias úteis.</p>${preco('Quero minha Fórmula Exclusiva')}${parar}`;
    texto = `Olá${nomeCli ? ', ' + nomeCli : ''}! Na Fórmula Exclusiva o especialista cria de 3 a 5 fórmulas feitas para o seu negócio, entregues pelo WhatsApp em até 5 dias úteis, por ${brl2(it.preco)}${de ? ` (de ${brl2(de)})` : ''}: ${link}\nPara parar de receber: ${urlParar(reg.email)}`;
  } else {
    return { enviado: false, motivo: 'sem texto para o item' };
  }
  return resend(p, reg.email, assunto, moldura(p, titulo, p.nome, miolo, true, `Olá João! Tenho uma dúvida sobre ${it.nome}.`), texto, agendarEm);
}

// tipo: 'pix1' (Pix gerado e não pago), 'pix2' (dia seguinte), 'cartao' (pagamento recusado)
export async function enviarRecuperacao(reg, tipo, { pix = '', agendarEm = '', pct = 0, expiraEm = 0 } = {}) {
  const p = PRODUTOS[reg.produto];
  if (!p) return { enviado: false, motivo: 'produto desconhecido' };
  const nomeCli = primeiroNome(reg.nome);
  // Compra de item avulso (itens do app, upgrade): o e-mail fala do item e o link volta ao pagamento dele.
  const pac = reg.avulso === 'pacote';
  const av = reg.avulso && !pac ? (p.avulsos || []).find((a) => a.id === reg.avulso) : null;
  if (reg.avulso && !av && !pac) return { enviado: false, motivo: 'item desconhecido' };
  const nomeItem = pac ? 'Pacote com desconto' : av ? (av.titulo || av.nome) : p.nome;
  const link = `${BASE}/${reg.produto}${pac ? '/pacote' : av ? '/' + av.id : ''}?email=${encodeURIComponent(reg.email)}&utm_source=recuperacao&utm_medium=email&utm_campaign=${tipo}`;
  const retomaPix = ['fdl','ap'].includes(reg.produto) && ['', 'form'].includes(reg.avulso||'') && /^[a-f0-9-]{36}$/.test(String(reg.retomada||'')) ? BASE+'/'+reg.produto+(reg.avulso?'/'+reg.avulso:'')+'?utm_source=recuperacao&utm_medium=email&utm_campaign='+encodeURIComponent(tipo)+'#pedido='+reg.retomada : '';
  const olaP = `<p style="color:#f2f4f6;font-size:16px">Olá${nomeCli ? ', ' + esc(nomeCli) : ''}!</p>`;
  const botao = (rotulo, destino = link) => `<div style="text-align:center;margin:24px 0"><a href="${esc(destino)}" style="display:inline-block;background:${p.cor};color:#fff;padding:16px 30px;border-radius:12px;text-decoration:none;font-weight:700;font-size:16px">${rotulo}</a></div>`;
  const rodape = `<p style="color:#8b95a1;font-size:12px;line-height:1.6;margin-top:24px">Se você já pagou, é só desconsiderar este e-mail. Não quer mais receber lembretes? <a href="${esc(urlParar(reg.email))}" style="color:#8b95a1">Toque aqui para parar</a>.</p>`;
  let assunto, titulo, miolo, texto;
  if (tipo === 'pix1' && pix) {
    assunto = `Seu Pix está esperando — ${nomeItem}`; titulo = 'Seu Pix está esperando';
    miolo = `${olaP}<p style="color:#8b95a1;font-size:14px;line-height:1.7">Você gerou o Pix de <b style="color:#fff">${brl(reg.valor)}</b> para <b style="color:#fff">${esc(nomeItem)}</b>, mas ainda não vimos o pagamento. ${retomaPix?'Seu pagamento está a um passo de ser concluído. Abra o Pix do seu pedido e toque em Copiar Pix.':'Copie o código abaixo e cole no app do seu banco (Pix Copia e Cola).'} </p>
${retomaPix?botao('📋 Abrir Pix para copiar',retomaPix)+'<p style="color:#aab3bd;font-size:13px;text-align:center;line-height:1.6">1. Abra o botão acima. 2. Toque em Copiar Pix. 3. Cole no aplicativo do seu banco.</p><p style="color:#8b95a1;font-size:12px">Alternativa: código para copiar manualmente enquanto válido.</p>':''}
<div style="background:#1a1f26;border-radius:10px;padding:14px;margin:16px 0;word-break:break-all;color:#fff;font-size:13px;line-height:1.5;font-family:monospace">${esc(pix)}</div>
<p style="color:#8b95a1;font-size:13px;line-height:1.7">Se o Pix expirou e você ainda não pagou, ${retomaPix?'abra o botão acima para verificar seu pedido e gerar outro se necessário.':'gere outro no checkout.'}</p>${retomaPix?'':botao('Abrir o pagamento')}${rodape}`;
    texto = `Olá${nomeCli ? ', ' + nomeCli : ''}! Seu Pix de ${brl(reg.valor)} para ${nomeItem} ainda não foi pago. ${retomaPix?'Abra seu Pix para copiar: '+retomaPix+'\nToque em Copiar Pix e cole no app do banco.\n':''}Pix Copia e Cola:\n${pix}\nSe expirou e ainda não pagou, verifique em: ${retomaPix||link}\nSe já pagou, desconsidere. Para parar: ${urlParar(reg.email)}`;
  } else if (tipo === 'pix3' && pct > 0 && expiraEm && !av && !pac) {
    // Último e-mail da sequência: desconto com prazo real (o servidor só aplica entre o envio e o fim da validade).
    const cheio = Math.round(precoItem(p.preco) * 100), com = Math.round(cheio * (100 - pct) / 100);
    const ate = quandoBR(expiraEm);
    assunto = `Última oportunidade: ${pct}% de desconto no ${p.nome}`; titulo = 'Última oportunidade';
    miolo = `${olaP}<p style="color:#8b95a1;font-size:14px;line-height:1.7">Você começou a garantir o <b style="color:#fff">${esc(p.nome)}</b> e não concluiu. Este é o <b style="color:#fff">último aviso</b> que vou te mandar sobre isso.</p>
<p style="color:#8b95a1;font-size:14px;line-height:1.7">Para você não deixar passar, liberei <b style="color:#fff">${pct}% de desconto</b>, só para o seu e-mail. Ele vale até <b style="color:#fff">${esc(ate)}</b>. Depois desse prazo o link volta ao preço normal e eu não te escrevo mais.</p>
<div style="background:#1a1f26;border-radius:10px;padding:14px;text-align:center;margin:18px 0">
<p style="color:#aab3bd;font-size:13px;margin:0 0 4px">De <s>${brl2(cheio / 100)}</s> por apenas</p>
<p style="color:${p.cor};font-size:36px;font-weight:900;margin:0">${brl2(com / 100)}</p>
<p style="color:#8b95a1;font-size:12px;margin:4px 0 0">pagamento único · acesso imediato · garantia de 30 dias</p></div>
${botao(`Garantir com ${pct}% de desconto →`)}
<p style="color:#8b95a1;font-size:13px;line-height:1.7;text-align:center">⏳ Desconto válido até ${esc(ate)}</p>${rodape}`;
    texto = `Olá${nomeCli ? ', ' + nomeCli : ''}! ÚLTIMA OPORTUNIDADE: ${pct}% de desconto no ${p.nome}, de ${brl2(cheio / 100)} por ${brl2(com / 100)}, válido até ${ate}.\nGaranta aqui: ${link}\nSe já pagou, desconsidere. Para parar: ${urlParar(reg.email)}`;
  } else if (tipo === 'pix2' || tipo === 'pix1') {
    assunto = `Ainda dá tempo — ${nomeItem}`; titulo = 'Ainda dá tempo de garantir';
    miolo = `${olaP}<p style="color:#8b95a1;font-size:14px;line-height:1.7">Ontem você começou a comprar <b style="color:#fff">${esc(nomeItem)}</b>, mas o Pix não foi concluído. Ele expirou, mas você pode gerar um novo em segundos, e o acesso é liberado na hora, com 30 dias de garantia.</p>${botao('Gerar um novo Pix')}${rodape}`;
    texto = `Olá${nomeCli ? ', ' + nomeCli : ''}! O Pix de ${nomeItem} expirou, mas você pode gerar outro: ${link}\nSe já pagou, desconsidere. Para parar: ${urlParar(reg.email)}`;
  } else {
    assunto = `Seu pagamento não foi aprovado — ${nomeItem}`; titulo = 'Seu pagamento não foi aprovado';
    miolo = `${olaP}<p style="color:#8b95a1;font-size:14px;line-height:1.7">Não conseguimos aprovar o pagamento de <b style="color:#fff">${esc(nomeItem)}</b> no cartão. Isso pode acontecer por limite, por algum dado digitado errado ou por uma trava do banco. Você pode tentar de novo ou pagar por <b style="color:#fff">Pix</b>, que é aprovado na hora.</p>${botao('Tentar novamente')}${rodape}`;
    texto = `Olá${nomeCli ? ', ' + nomeCli : ''}! Não conseguimos aprovar o pagamento de ${nomeItem} no cartão. Tente de novo ou pague por Pix: ${link}\nSe já pagou, desconsidere. Para parar: ${urlParar(reg.email)}`;
  }
  return resend(p, reg.email, assunto, moldura(p, titulo, p.nome, miolo, true, `Olá João! Tentei comprar o ${nomeItem} e preciso de ajuda.`), texto, agendarEm);
}

// Aviso interno (para o dono) — ex.: novo pedido de Fórmula Exclusiva. Só envia se EXCLUSIVA_AVISO_EMAIL estiver definido.
export async function enviarAvisoAdmin(produtoId, subject, html, text) {
  const to = String(process.env.EXCLUSIVA_AVISO_EMAIL || '').trim();
  const p = PRODUTOS[produtoId];
  if (!to || !p) return { enviado: false, motivo: 'EXCLUSIVA_AVISO_EMAIL não definido' };
  return resend(p, to, subject, html, text);
}

export async function enviarPedidoRecebido(reg,id,link,vence){
 const p=PRODUTOS[reg.produto];if(!p)return {enviado:false};
 const referencia=reg.referencia||referenciaPedido(reg.produto,id);
 const nome=primeiroNome(reg.nome)||'cliente', valor=Number(reg.valor).toLocaleString('pt-BR',{style:'currency',currency:'BRL'}), itens=(reg.itens||[]).map(x=>x.nome).filter(Boolean);
 const resumo=itens.length?itens:[p.nome];
 const miolo=`<p style="color:#f2f4f6">Olá, ${esc(nome)}! Recebemos seu pedido. Falta apenas confirmar o pagamento.</p><p style="color:#f2f4f6">Pedido: <b>${esc(referencia)}</b><br>${resumo.map(esc).join('<br>')}<br>Total: <b>${esc(valor)}</b><br>Status: aguardando pagamento</p><div style="text-align:center;margin:24px"><a href="${esc(link)}" style="display:inline-block;background:${p.cor};color:#fff;padding:14px 24px;text-decoration:none;border-radius:10px;font-weight:bold">📋 Abrir Pix para copiar</a></div><p style="color:#aab3bd">Pix válido por 2 horas a partir da emissão, com vencimento previsto para ${esc(vence)} (Brasília). Abra o link, toque em <b>Copiar Pix</b> e cole no app do banco.</p><p style="color:#aab3bd">Pagamento processado pelo Mercado Pago. Confira o recebedor do Pix: Luiz Felipe Correa Miranda, responsável financeiro da Luveris.</p><p style="color:#f2f4f6">Após a aprovação, acesse o <a style="color:${p.cor}" href="${esc(p.appUrl)}">aplicativo</a> com o e-mail ${esc(reg.email)}. Seu conteúdo será liberado automaticamente.</p>`;
 const txt=`Olá, ${nome}! Pedido ${referencia}: ${resumo.join(', ')}. Total ${valor}. Aguardando pagamento. Abra o Pix em ${link}, toque em Copiar Pix e cole no app do banco. Pix válido por 2 horas; vencimento previsto ${vence} (Brasília). Recebedor: Luiz Felipe Correa Miranda, responsável financeiro da Luveris. Pagamento processado pelo Mercado Pago. Após aprovação acesse ${p.appUrl} com ${reg.email}. Suporte João Silva: ${WA}.`;
 return resend(p,reg.email,'Recebemos seu pedido — '+p.nome,moldura(p,'Pedido recebido!',p.nome,miolo),txt,'','pedido-'+id);
}
export async function enviarExclusivaSeparada(reg,id){
 const p=PRODUTOS[reg.produto];if(!p)return {enviado:false};
 const link=new URL(p.appUrl);link.searchParams.set('view','exclusiva');
 const nome=primeiroNome(reg.nome)||'cliente';
 const miolo=`<p style="color:#f2f4f6">Olá, ${esc(nome)}! Seu pagamento foi confirmado e você adquiriu a Fórmula Exclusiva. Pedido: <b>${esc(reg.referencia||referenciaPedido(reg.produto,id))}</b>.</p><p style="color:#aab3bd">Vamos desenvolver de 3 a 5 fórmulas personalizadas. Entre com o e-mail da compra e preencha o formulário. Prazo de até 5 dias úteis após o recebimento das informações necessárias.</p><p style="color:#f2f4f6">E-mail: ${esc(reg.email)}</p><div style="text-align:center;margin:24px"><a href="${esc(link.href)}" style="display:inline-block;background:${p.cor};color:#fff;padding:14px 24px;text-decoration:none;border-radius:10px;font-weight:bold">Preencher formulário</a></div>`;
 return resend(p,reg.email,'Fórmula Exclusiva — envie sua solicitação',moldura(p,'Sua Fórmula Exclusiva',p.nome,miolo),`Olá, ${nome}! Pedido ${reg.referencia||referenciaPedido(reg.produto,id)}. Preencha seu formulário em ${link.href} usando ${reg.email}. Prazo: até 5 dias úteis após recebermos as informações necessárias. Suporte: ${WA}.`,'','exclusiva-'+id);
}
