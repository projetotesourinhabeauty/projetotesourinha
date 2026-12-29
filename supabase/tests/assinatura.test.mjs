// Testa a assinatura dos avisos do Mercado Pago com um cálculo independente (node:crypto).
import { createHmac } from 'node:crypto';
import { validSignature } from '../functions/_shared/assinatura.ts';

const SECRET = 'a'.repeat(64);
const base = 'https://x.supabase.co/functions/v1/mp-webhook?booking=1&type=payment';
const sign = (text, secret = SECRET) => createHmac('sha256', secret).update(text).digest('hex');
const req = (url, headers) => ({ url, headers: new Headers(headers) });
const good = sign('id:123;request-id:req-1;ts:1704908010;');
const h = (v1) => ({ 'x-signature': `ts=1704908010,v1=${v1}`, 'x-request-id': 'req-1' });

const cases = [
  ['assinatura certa é aceita', req(`${base}&data.id=123`, h(good)), true],
  ['id com letras é assinado em minúsculas', req(`${base}&data.id=AbC`, h(sign('id:abc;request-id:req-1;ts:1704908010;'))), true],
  ['espaço depois da vírgula não atrapalha', req(`${base}&data.id=123`, { 'x-signature': `ts=1704908010, v1=${good}`, 'x-request-id': 'req-1' }), true],
  ['sem x-request-id, a parte fica fora do texto', req(`${base}&data.id=123`, { 'x-signature': `ts=1704908010,v1=${sign('id:123;ts:1704908010;')}` }), true],
  ['outro pagamento com a mesma assinatura é recusado', req(`${base}&data.id=124`, h(good)), false],
  ['chave errada é recusada', req(`${base}&data.id=123`, h(sign('id:123;request-id:req-1;ts:1704908010;', 'b'.repeat(64)))), false],
  ['horário trocado é recusado', req(`${base}&data.id=123`, { 'x-signature': `ts=1,v1=${good}`, 'x-request-id': 'req-1' }), false],
  ['sem id na URL é recusado', req(base, h(sign('request-id:req-1;ts:1704908010;'))), false],
  ['sem assinatura é recusado', req(`${base}&data.id=123`, {}), false],
  ['assinatura vazia é recusada', req(`${base}&data.id=123`, { 'x-signature': 'ts=,v1=' }), false],
];
let failed = 0;
for (const [name, r, want] of cases) {
  const ok = (await validSignature(r, SECRET)) === want;
  if (!ok) failed++;
  console.log(`${ok ? 'PASSOU' : 'FALHOU'}  ${name}`);
}
console.log(`${cases.length - failed}/${cases.length} verificações passaram`);
process.exit(failed ? 2 : 0);
