// Upstash Redis REST (mesmo banco dos apps).
const URL_ = () => process.env.KV_REST_API_URL;
const TOKEN = () => process.env.KV_REST_API_TOKEN;

// In Preview every Redis key is isolated, including permissions and queue locks.
// Reject unreviewed commands rather than risk reaching a production key.
function comandosPreview(args) {
  if (!Array.isArray(args) || !args.length) throw new Error('Comando Redis inválido');
  const copy = args.slice();
  const op = String(copy[0]).toUpperCase();
  const prefix = 'teste_luveris:';
  const key = k => {
    if (typeof k !== 'string' || !k) throw new Error('Chave Redis inválida');
    return prefix + k;
  };
  const simples = ['GET','SET','LRANGE','LPUSH','INCR','EXPIRE','ZINCRBY','ZCARD','ZREVRANGE','ZREMRANGEBYRANK'];
  if (simples.includes(op)) copy[1] = key(copy[1]);
  else if (op === 'DEL') {
    if (copy.length < 2) throw new Error('DEL sem chaves');
    for (let i=1;i<copy.length;i++) copy[i]=key(copy[i]);
  } else if (op === 'EVAL') {
    if (copy[1] !== LUA || String(copy[2]) !== '1') throw new Error('Lua não autorizado no Preview');
    copy[3]=key(copy[3]);
  } else throw new Error('Comando Redis não permitido no Preview: '+op);
  return copy;
}

export async function cmd(args) {
  if (process.env.VERCEL_ENV === 'preview') args = comandosPreview(args);
  const r = await fetch(URL_(), {
    method: 'POST',
    headers: { Authorization: `Bearer ${TOKEN()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(args),
  });
  const d = await r.json();
  if (d.error) throw new Error(d.error);
  return d.result;
}

// Merge atômico: um produto não apaga o outro (n8n, webhook Hotmart e este checkout convivem).
const LUA = `
local v = redis.call('GET', KEYS[1])
local c
if v then
  c = cjson.decode(v)
else
  c = { token = ARGV[3], nome = ARGV[2], email = ARGV[4], base = false, limp = false, leg = false, form = false, perf = false, criadoEm = ARGV[6] }
end
if not c.token then c.token = ARGV[3] end
if not c.criadoEm then c.criadoEm = ARGV[6] end
if ARGV[2] ~= '' and (c.nome == nil or c.nome == '' or c.nome == 'Cliente') then c.nome = ARGV[2] end
c.email = ARGV[4]
c[ARGV[1]] = (ARGV[5] == '1')
c.atualizadoEm = ARGV[6]
redis.call('SET', KEYS[1], cjson.encode(c))
return 1
`;

function agora() {
  return new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' });
}
function gerarToken(prefix) {
  const alfabeto = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let t = prefix;
  for (let i = 0; i < 12; i++) t += alfabeto[Math.floor(Math.random() * alfabeto.length)];
  return t;
}

export async function setFlag(produto, email, nome, flag, ligar) {
  return cmd(['EVAL', LUA, '1', `${produto.redisPrefix}${email}`,
    flag, nome || '', gerarToken(produto.tokenPrefix), email, ligar ? '1' : '0', agora()]);
}
