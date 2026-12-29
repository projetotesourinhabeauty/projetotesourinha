// Assinatura dos avisos do Mercado Pago (cabeçalho x-signature: "ts=...,v1=...").
// v1 é o HMAC-SHA256, em hexadecimal, do texto "id:<data.id>;request-id:<x-request-id>;ts:<ts>;"
// com a assinatura secreta do aplicativo. Partes ausentes no aviso ficam fora do texto.
// Sem dependências, para rodar também nos testes (supabase/tests/assinatura.test.mjs).

export function signedText(dataId: string, requestId: string | null, ts: string) {
  return `id:${dataId.toLowerCase()};${requestId ? `request-id:${requestId};` : ''}ts:${ts};`;
}

export async function hmacHex(secret: string, message: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(message)));
  return [...mac].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Compara sem parar na primeira diferença (não revela quantos caracteres acertou). */
function sameHex(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function validSignature(req: { headers: Headers; url: string }, secret: string): Promise<boolean> {
  const parts = new Map(
    (req.headers.get('x-signature') ?? '').split(',').map((p) => {
      const i = p.indexOf('=');
      return [p.slice(0, i).trim(), p.slice(i + 1).trim()] as const;
    }),
  );
  const ts = parts.get('ts');
  const v1 = parts.get('v1')?.toLowerCase();
  const dataId = new URL(req.url).searchParams.get('data.id');
  // Sem o id na URL, a assinatura não diria de qual pagamento é o aviso.
  if (!ts || !v1 || !dataId) return false;
  return sameHex(await hmacHex(secret, signedText(dataId, req.headers.get('x-request-id'), ts)), v1);
}
