// POST /api/check: roda os checks de um endpoint no servidor (o navegador não consegue: CORS bloqueia a leitura
// de /healthy em outro domínio). Os arquivos estáticos saem do build.mjs.
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { runEndpoint } from '../checks.mjs';

// Só domínios públicos: o servidor faz requisições em nome de quem usa a página
const PRIVATE = [/^10\./, /^127\./, /^0\./, /^169\.254\./, /^192\.168\./, /^172\.(1[6-9]|2\d|3[01])\./, /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./,
  /^::1$/, /^::$/, /^f[cd]/i, /^fe[89ab]/i, /^::ffff:(10|127|192\.168|169\.254)\./i];
async function assertPublic(u) {
  if (u.protocol !== 'https:') throw new Error('Use uma URL https://');
  const host = u.hostname.replace(/^\[|\]$/g, '');
  const addrs = isIP(host) ? [{ address: host }] : await lookup(host, { all: true }).catch(() => { throw new Error(`Domínio não encontrado: ${host}`); });
  if (addrs.some((a) => PRIVATE.some((re) => re.test(a.address)))) throw new Error('Endereço interno não é permitido');
}

// Páginas de fora que podem chamar a API: o app do blog (tblog.ryanfurt.dev/tools/gtg-report/) e o localhost, para desenvolver
const ORIGINS = [/^https:\/\/tblog\.ryanfurt\.dev$/, /^http:\/\/localhost(:\d+)?$/];
const cors = (request) => {
  const origin = request.headers.get('origin') ?? '';
  return { vary: 'Origin', ...(ORIGINS.some((re) => re.test(origin)) && { 'access-control-allow-origin': origin }) };
};

// Preflight: o navegador pergunta antes de mandar JSON para outro domínio
export function OPTIONS(request) {
  return new Response(null, { status: 204, headers: {
    ...cors(request), 'access-control-allow-methods': 'POST', 'access-control-allow-headers': 'content-type', 'access-control-max-age': '86400',
  } });
}

export async function POST(request) {
  const json = (status, body) => Response.json(body, { status, headers: { 'cache-control': 'no-store', ...cors(request) } });
  try {
    const raw = await request.text();
    if (raw.length > 20_000) return json(400, { error: 'Requisição grande demais' });
    const { kind, base, pending, ga4Client, keepsPrefix, servesGtmId } = JSON.parse(raw);
    if (!['GTG', 'sGTM'].includes(kind)) return json(400, { error: 'Tipo inválido' });
    const typed = String(base ?? '').trim();
    // Sem protocolo, supõe https://
    const u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(typed) ? typed : `https://${typed.replace(/^\/+/, '')}`);
    await assertPublic(u);
    const clean = `${u.origin}${u.pathname.replace(/\/+$/, '')}`;
    return json(200, await runEndpoint({
      kind, base: clean, label: u.host, pending: !!pending,
      ga4Client: !!ga4Client, keepsPrefix: !!keepsPrefix, servesGtmId: servesGtmId ? String(servesGtmId).trim() : '',
    }));
  } catch (e) {
    return json(400, { error: e.message });
  }
}
