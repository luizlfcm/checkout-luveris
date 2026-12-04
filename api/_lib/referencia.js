import { createHash } from 'crypto';
// Display reference only. The original Mercado Pago order ID remains canonical.
export function referenciaPedido(produto,id){const prefix=String(produto||'PED').toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,6)||'PED';return prefix+'-'+createHash('sha256').update(String(id)).digest('hex').slice(0,10).toUpperCase()}
