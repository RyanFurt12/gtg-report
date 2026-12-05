// Checks de GTG e sGTM com o fetch do Node, sem navegador.
// Sites com bot protection que barram requisição fora do navegador (ex.: Magalu) dão falha falsa.

const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const GA4_COLLECT = 'g/collect?v=2&tid=G-123123123&en=page_view&richsstsse';
const SGTM_COLLECT_OK = 'data: {"response":{"status_code":200,"body":""}}';
const MIN_SCRIPT_BYTES = 102_400;
const ATTEMPTS = 3;
// Teto de 30 s por check (as 3 tentativas cabem dentro dele)
const CHECK_BUDGET_MS = Number(process.env.GTG_CHECK_BUDGET_MS ?? 30_000);
const TIMEOUT_MS = Math.min(20_000, CHECK_BUDGET_MS);
// Lê no máximo isso de cada resposta (o maior container real fica perto de 1 MB)
const MAX_BODY = 8 * 1024 * 1024;

const okBody = (p) => (p.status === 200 && p.text.trim() === 'ok' ? null : 'esperado 200 com corpo "ok"');
const script = (p) =>
  p.status !== 200 ? 'esperado 200'
    : !p.type.includes('javascript') ? `content-type ${p.type || 'vazio'}, esperado javascript`
    : p.bytes < MIN_SCRIPT_BYTES ? `script com ${p.bytes} bytes, esperado ao menos 100 KB` : null;
const s204 = (p) => (p.status === 204 ? null : 'esperado 204');
const sgtmOk = (p) => (p.status === 200 && p.text.includes(SGTM_COLLECT_OK) ? null : 'esperado 200 com o client do GA4 assumindo o hit');

/** Lista de checks de um endpoint (o template depende dos nomes e da ordem). */
export function plan(kind, opts = {}) {
  if (kind === 'GTG') {
    return [
      { name: 'health', method: 'GET', path: '/healthy', assert: okBody },
      { name: 'geo', method: 'GET', path: '/?validate_geo=healthy', assert: okBody },
      { name: 'script', method: 'GET', path: '/', assert: script },
      { name: 'ga4-get', method: 'GET', path: '/ag/g/c?v=2', assert: s204 },
      { name: 'ga4-post', method: 'POST', path: '/ag/g/c?v=2', assert: s204 },
      { name: 'cache', run: (base, ms) => cacheCheck(base, { same: '/', collect: '/ag/g/c?v=2', browserTtl: true }, ms) },
    ];
  }
  const list = [{ name: 'health', method: 'GET', path: '/healthy', assert: okBody }];
  list.push(opts.keepsPrefix
    ? { name: 'roteamento (prefixo mantido)', method: 'POST', path: `/${GA4_COLLECT}`, assert: sgtmOk }
    : { name: 'robots (prefixo removido)', method: 'GET', path: '/robots.txt',
        assert: (p) => (p.status === 200 && p.text.includes('Allow: /*.js$') ? null : 'esperado 200 com o robots do sGTM') });
  if (opts.ga4Client) {
    list.push({ name: 'ga4-get', method: 'GET', path: `/${GA4_COLLECT}`, assert: sgtmOk });
    list.push({ name: 'ga4-post', method: 'POST', path: `/${GA4_COLLECT}`, assert: sgtmOk });
  }
  if (opts.servesGtmId) {
    list.push({ name: 'gtm.js servido pelo sGTM', method: 'GET', path: `/gtm.js?id=${encodeURIComponent(opts.servesGtmId)}`, assert: script });
  }
  list.push({ name: 'cache', run: (base, ms) => cacheCheck(base, { same: opts.ga4Client ? `/${GA4_COLLECT}` : '/healthy', collect: `/${GA4_COLLECT}` }, ms) });
  return list;
}

// ---------- Cache ----------
// O Google pede o caminho do gateway sem cache na CDN. Casos que motivaram:
// Ademicon (Cloudflare, cf-cache-status EXPIRED + max-age=14400 por cima da origem) e KaBuM (Akamai cacheando o sGTM
// ignorando a query: hits GET nunca chegavam ao servidor e o ga4-get passava em falso).
// Sinais lidos por header (os nomes e valores são os documentados por cada CDN; não medidos em todas):
const CACHE_STATUS = ['x-cache', 'x-cache-status', 'x-proxy-cache', 'cdn-cache-status', 'x-cache-lookup'];
// Tempo de cache do navegador que o próprio Google manda no loader (private, max-age=900)
const GOOGLE_MAX_AGE = 900;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// 403/429 de requisição sem navegador: quase sempre bot protection do site (ex.: Magalu e Natura barram o IP da Vercel),
// não defeito do gateway. Continua falha, mas com o motivo (o check leva `blocked`, e os textos do relatório avisam).
const BLOCKED = new Set([403, 429]);
const blockedMsg = (s) => `o site barrou a requisição (${s}): provavelmente proteção contra bots, que recusa acesso fora do navegador`;

function hitSignals(h) {
  const out = [];
  const cf = h.get('cf-cache-status');
  if (cf && /^(HIT|EXPIRED|REVALIDATED|UPDATING|STALE)$/i.test(cf)) out.push(`cf-cache-status: ${cf}`);
  for (const k of CACHE_STATUS) {
    const v = h.get(k);
    // CloudFront "Hit from cloudfront"/"RefreshHit", Fastly "MISS, HIT", Akamai (com Pragma) "TCP_MEM_HIT"
    if (v && /hit/i.test(v)) out.push(`${k}: ${v}`);
  }
  if (/^yes$/i.test(h.get('x-check-cacheable') ?? '')) out.push('x-check-cacheable: YES');
  const age = Number(h.get('age'));
  if (age > 0) out.push(`age: ${age}`);
  return out;
}

async function cacheCheck(base, { same, collect, browserTtl }, ms) {
  const get = (path) => probe(`${base}${path}`, 'GET', true, ms);
  const signals = new Set();
  // 1) Mesma URL duas vezes: se a CDN guarda, a segunda vem do cache
  const a1 = await get(same);
  await sleep(600);
  const a2 = await get(same);
  // Sem resposta válida não há o que avaliar: aprovar aqui pintaria de verde um endpoint que nem funciona
  if (BLOCKED.has(a2.status)) return { error: blockedMsg(a2.status), detail: null, blocked: a2.status };
  if (![200, 204].includes(a2.status)) return { error: `o caminho respondeu ${a2.status || 'redirect'}, cache não avaliado`, detail: null };
  // 2) Mesmo endpoint com query diferente: resposta idêntica da origem = cache que ignora a query (caso KaBuM)
  const tag = Date.now().toString(36);
  const sep = collect.includes('?') ? '&' : '?';
  const b1 = await get(`${collect}${sep}_gtgcb=${tag}a`);
  const b2 = await get(`${collect}${sep}_gtgcb=${tag}b`);
  for (const p of [a1, a2, b1, b2]) hitSignals(p.headers).forEach((x) => signals.add(x));
  const t1 = b1.headers.get('x-cloud-trace-context'), t2 = b2.headers.get('x-cloud-trace-context');
  if (t1 && t1 === t2) signals.add('mesma resposta da origem para query diferente');
  // 3) Cache do navegador maior que o do Google (ex.: Browser Cache TTL da zona por cima da origem)
  if (browserTtl && a2.status === 200) {
    const cc = a2.headers.get('cache-control') ?? '';
    const maxAge = Number(cc.match(/max-age=(\d+)/)?.[1] ?? 0);
    if (/\b(public|s-maxage)\b/.test(cc) || maxAge > GOOGLE_MAX_AGE) signals.add(`cache-control: ${cc}`);
  }
  return signals.size ? { error: 'a CDN guarda respostas desse caminho', detail: [...signals].join(' · ') } : { error: null, detail: null };
}

async function probe(url, method, cacheDebug = false, ms = TIMEOUT_MS) {
  const r = await fetch(url, {
    method,
    redirect: 'manual',
    cache: 'no-store',
    headers: { 'user-agent': UA, ...(cacheDebug ? { pragma: 'akamai-x-cache-on, akamai-x-check-cacheable' } : {}) },
    signal: AbortSignal.timeout(ms),
  });
  const parts = [];
  let size = 0;
  for await (const chunk of r.body ?? []) {
    parts.push(chunk);
    size += chunk.length;
    if (size > MAX_BODY) break; // o for-await cancela o resto do corpo
  }
  const buf = Buffer.concat(parts);
  return { status: r.status, type: r.headers.get('content-type') ?? '', text: buf.toString('utf8'), bytes: buf.length, headers: r.headers };
}

const kb = (b) => (b >= 1024 ? `${Math.round(b / 1024)}KB` : `${b}B`);

// Erros de rede em português (aparecem na tela, não no relatório)
const NET = {
  ENOTFOUND: 'domínio não encontrado', EAI_AGAIN: 'falha de DNS', ECONNREFUSED: 'conexão recusada', ECONNRESET: 'conexão encerrada pela origem',
  UND_ERR_SOCKET: 'conexão encerrada pela origem', UND_ERR_CONNECT_TIMEOUT: 'sem conexão com a origem',
  CERT_HAS_EXPIRED: 'certificado vencido', ERR_TLS_CERT_ALTNAME_INVALID: 'certificado não cobre o domínio',
  UNABLE_TO_VERIFY_LEAF_SIGNATURE: 'certificado não confiável', DEPTH_ZERO_SELF_SIGNED_CERT: 'certificado autoassinado',
  SELF_SIGNED_CERT_IN_CHAIN: 'certificado autoassinado',
};
const netError = (e) => {
  if (e.name === 'TimeoutError' || e.name === 'AbortError') return { msg: 'sem resposta a tempo', network: true };
  const code = e.cause?.code ?? e.code;
  return { msg: NET[code] ?? code ?? e.message, network: !!code };
};

/** Roda um endpoint e devolve um grupo no formato que o template lê. */
export async function runEndpoint({ kind, base, label, pending, ...opts }) {
  const checks = plan(kind, opts);
  const row = (c, status, extra = {}) => ({ name: c.name, status, durationMs: 0, detail: null, error: null, skipReason: null, ...extra });
  if (pending) return { kind, label, base, checks: checks.map((c) => row(c, 'pending')) };
  const out = [];
  let offline = null, blockedAll = null;
  for (const c of checks) {
    // Sem conexão no health (DNS, TLS, timeout): os outros checks dariam o mesmo erro, devagar. Marca de uma vez.
    if (offline) { out.push(row(c, 'failed', { error: `não avaliado: ${offline}` })); continue; }
    // Health barrado (403/429): os outros também seriam. Não insiste no site.
    if (blockedAll) { out.push(row(c, 'failed', { error: `não avaliado: ${blockedMsg(blockedAll)}`, blocked: blockedAll })); continue; }
    const started = Date.now();
    let detail = null, error = null, attempts = 0, network = false, blocked = null;
    // Falha só depois de 3 tentativas (a metodologia do relatório diz isso), dentro do teto do check
    while (attempts < ATTEMPTS) {
      const left = CHECK_BUDGET_MS - (Date.now() - started);
      if (left < 500) break;
      attempts++;
      const ms = Math.min(TIMEOUT_MS, left);
      try {
        if (c.run) {
          ({ error, detail, blocked = null } = await c.run(base, ms));
        } else {
          const p = await probe(`${base}${c.path}`, c.method, false, ms);
          detail = `${p.status} · ${kb(p.bytes)}`;
          error = c.assert(p);
          if (error && BLOCKED.has(p.status)) { error = blockedMsg(p.status); blocked = p.status; }
        }
        network = false;
      } catch (e) {
        detail = null;
        ({ msg: error, network } = netError(e));
      }
      if (!error || blocked) break; // barrado não melhora tentando de novo
    }
    if (error && network && c.name === 'health') offline = error;
    if (blocked && c.name === 'health') blockedAll = blocked;
    out.push(row(c, error ? 'failed' : 'passed', { durationMs: Date.now() - started, detail, error, attempts, ...(error && blocked && { blocked }) }));
  }
  return { kind, label, base, checks: out };
}
