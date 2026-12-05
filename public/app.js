// GTG Symple Report: tudo em memória. Recarregar a página apaga o que foi preenchido.
// O relatório é o template/report.html, preenchido aqui com o resultado dos checks e os textos do formulário.
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
// [palavra] = círculo à mão, **texto** = negrito
const md = (s) => esc(s).replace(/\[([^\]]+)\]/g, '<mark>$1</mark>').replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
const ARROW = '<svg viewBox="0 0 16 16" fill="none" stroke="#eae8e4" stroke-width="1.4"><path d="M2 8h12M9 3l5 5-5 5"/></svg>';
const INK = '#191715';

const state = { template: '', monks: '', logo: null, logoPainel: null, results: null };

// ---------- Cliente ----------
const hex = (v) => {
  let h = String(v).trim().replace(/^#?/, '#').toLowerCase();
  if (/^#[0-9a-f]{3}$/.test(h)) h = '#' + [...h.slice(1)].map((c) => c + c).join('');
  return /^#[0-9a-f]{6}$/.test(h) ? h : null;
};
const lum = (h) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
const cor = () => hex($('#cor').value) ?? '#004d8e';
// Branco sempre que legível (3:1, texto grande), como nos relatórios feitos à mão; escuro só em cor clara (ex.: amarelo Smart Fit)
const corOn = () => ($('#cor-on').value !== 'auto' ? $('#cor-on').value : contrast(cor(), '#ffffff') >= 3 ? '#ffffff' : INK);

// Proporção (largura/altura) de cada logo, para o tamanho óptico abaixo. SVG: lida do viewBox ou de width/height
// (SVG sem width/height não tem tamanho natural confiável); imagem: tamanho natural, medido uma vez.
const ratios = new Map();
function logoRatio(src) {
  if (ratios.has(src)) return ratios.get(src);
  ratios.set(src, null);
  const svg = src.match(/^data:image\/svg\+xml;base64,(.*)$/);
  if (svg) {
    try {
      const head = new TextDecoder().decode(Uint8Array.from(atob(svg[1]), (c) => c.charCodeAt(0))).match(/<svg\b[^>]*>/i)?.[0] ?? '';
      const vb = head.match(/viewBox\s*=\s*["']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)/i);
      const w = parseFloat(head.match(/\swidth\s*=\s*["']([\d.]+)/i)?.[1]), h = parseFloat(head.match(/\sheight\s*=\s*["']([\d.]+)/i)?.[1]);
      const r = vb ? vb[1] / vb[2] : w && h ? w / h : null;
      if (r) { ratios.set(src, r); return r; }
    } catch { /* cai na medição pela imagem */ }
  }
  const im = new Image();
  im.onload = () => { if (im.naturalWidth && im.naturalHeight) { ratios.set(src, im.naturalWidth / im.naturalHeight); scheduleRender(); } };
  im.src = src;
  return null;
}
// Tamanho óptico: o template fixa a altura (7 mm no topo, 8 mm no painel), então logo muito largo (Flexform, 7:1) fica enorme
// e logo quase quadrado (Beach Park, selo do Biotônico) fica miúdo. Aqui a altura acompanha a proporção para a área ficar
// parecida (referência 3,5:1 = altura do template), dentro de 60% a 135% da altura original para não mexer no layout,
// e com teto de largura (topo: ~logo Monks, 27 mm; painel: 44 mm) para wordmark longo (Track&Field, 8:1) não dominar.
const logoHeight = (src, base, maxW) => {
  const r = logoRatio(src);
  if (!r) return '';
  const k = Math.min(1.35, Math.max(0.6, Math.sqrt(3.5 / r)));
  return `height:${Math.min(base * k, maxW / r).toFixed(2)}mm;`;
};

const logoImg = (src, painel) => {
  if (!src) return `<span class="client-logo" style="display:inline-flex;align-items:center;font-family:var(--display);font-stretch:112%;font-weight:700;font-size:13pt;${painel ? 'color:var(--client-on)' : 'color:var(--ink)'}">${esc($('#nome').value || 'Cliente')}</span>`;
  const mono = painel && $('#logo-painel-modo').value === 'mono';
  const filter = mono ? (corOn() === '#ffffff' ? 'filter:brightness(0) invert(1);' : 'filter:brightness(0);') : '';
  return `<img class="client-logo" src="${src}" alt="" style="max-width:70mm;object-fit:contain;${logoHeight(src, painel ? 8 : 7, painel ? 44 : 34)}${filter}">`;
};
const painelSrc = () => ($('#logo-painel-modo').value === 'file' ? state.logoPainel : state.logo);

function refreshLogoPreview() {
  for (const [id, src] of [['#prev-claro', state.logo], ['#prev-cor', painelSrc()]]) {
    $(id).hidden = !src;
    if (src) $(id).src = src;
  }
  $('#prev-cor-bg').style.background = cor();
  const mono = $('#logo-painel-modo').value === 'mono';
  $('#prev-cor').style.filter = mono ? (corOn() === '#ffffff' ? 'brightness(0) invert(1)' : 'brightness(0)') : '';
}

const readFile = (input, key) => input.addEventListener('change', () => {
  const f = input.files[0];
  if (!f) return;
  if (f.size > 1.5 * 1024 * 1024) { alertLogo(input, `Arquivo de ${(f.size / 1048576).toFixed(1)} MB: use um logo de até 1,5 MB (SVG costuma ter poucos KB).`); return; }
  alertLogo(input, '');
  const r = new FileReader();
  r.onload = () => { state[key] = r.result; refreshLogoPreview(); scheduleRender(); };
  r.readAsDataURL(f);
});
function alertLogo(input, msg) {
  const host = input.closest('.cf') ?? input; // o input nativo fica dentro do componente de ui.js
  let el = host.nextElementSibling?.classList.contains('err') ? host.nextElementSibling : null;
  if (!el) { el = document.createElement('div'); el.className = 'err'; host.after(el); }
  el.textContent = msg;
  if (msg) input.value = '';
}
readFile($('#logo'), 'logo');
readFile($('#logo-painel'), 'logoPainel');

$('#cor-picker').addEventListener('input', (e) => { $('#cor').value = e.target.value; refreshLogoPreview(); scheduleRender(); });
$('#cor').addEventListener('input', () => { const h = hex($('#cor').value); if (h) $('#cor-picker').value = h; refreshLogoPreview(); scheduleRender(); });
$('#cor-on').addEventListener('change', () => { refreshLogoPreview(); scheduleRender(); });
$('#logo-painel-modo').addEventListener('change', () => { $('#logo-painel').hidden = $('#logo-painel-modo').value !== 'file'; refreshLogoPreview(); scheduleRender(); });
for (const id of ['#nome', '#autor', '#veredito', '#resumo']) $(id).addEventListener('input', scheduleRender);

// ---------- Clientes cadastrados (public/logos/<cliente>/cliente.json) ----------
const toDataUrl = async (url) => {
  const blob = await (await fetch(url)).blob();
  return new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(blob); });
};
state.presets = [];
// Sem memória: depois que existe relatório, recarregar ou fechar a aba pede confirmação
addEventListener('beforeunload', (e) => { if (state.results) e.preventDefault(); });
fetch('/logos/index.json').then((r) => r.json()).then((list) => {
  state.presets = list;
  $('#preset').insertAdjacentHTML('beforeend', list.map((c) => `<option value="${esc(c.id)}">${esc(c.nome)}</option>`).join(''));
}).catch(() => {});

$('#preset').addEventListener('change', async () => {
  const c = state.presets.find((p) => p.id === $('#preset').value);
  // Os arquivos escolhidos à mão deixam de valer: o cliente cadastrado traz os dele
  $('#logo').value = '';
  $('#logo-painel').value = '';
  if (!c) {
    state.logo = state.logoPainel = null;
    $('#logo-painel-modo').value = 'mono';
  } else {
    $('#nome').value = c.nome;
    if (hex(c.cor)) { $('#cor').value = hex(c.cor); $('#cor-picker').value = hex(c.cor); }
    $('#cor-on').value = ['#ffffff', '#191715'].includes(String(c.corSobre).toLowerCase()) ? c.corSobre.toLowerCase() : 'auto';
    const [claro, sobre] = await Promise.all([c.logoClaro && toDataUrl(c.logoClaro), c.logoSobreCor && toDataUrl(c.logoSobreCor)]);
    state.logo = claro ?? null;
    state.logoPainel = sobre ?? null;
    $('#logo-painel-modo').value = sobre ? 'file' : 'mono';
  }
  $('#logo-painel').hidden = $('#logo-painel-modo').value !== 'file';
  refreshLogoPreview();
  scheduleRender();
});

// ---------- Endpoints ----------
// Teto com margem sobre o que cabe na página 1 (medido em 04/12/2026 com falhas na matriz): só GTG cabem 24, a 1,7 mm do
// "Feito por"; GTG e sGTM juntos viram duas tabelas e cabem 19 (com 20, passa ~3 mm). Dois a menos em cada, de margem.
const MAX_EPS = 22, MAX_EPS_SGTM = 18;
const LIMIT_MSG = `Limite de ${MAX_EPS} endpoints por relatório (${MAX_EPS_SGTM} com sGTM): é o que cabe na página. Para mais, faça dois relatórios.`;
const epCount = () => document.querySelectorAll('.ep').length;
const hasSgtm = () => [...document.querySelectorAll('.ep .kind')].some((k) => k.value === 'sGTM');
function syncEpBtns() {
  const n = epCount();
  const max = hasSgtm() ? MAX_EPS_SGTM : MAX_EPS;
  $('[data-add="GTG"]').disabled = n >= max;
  $('[data-add="sGTM"]').disabled = n >= MAX_EPS_SGTM;
  $('#ep-limit').textContent = n >= max || (n >= MAX_EPS_SGTM && !hasSgtm()) ? LIMIT_MSG : '';
}
function addEndpoint(kind = 'GTG', base = '') {
  const el = document.createElement('div');
  el.className = 'ep';
  el.innerHTML = `<div class="row">
      <select class="kind" aria-label="Tipo"><option>GTG</option><option>sGTM</option></select>
      <input type="text" inputmode="url" autocapitalize="off" spellcheck="false" class="base" aria-label="URL base" placeholder="www.site.com.br/abc123" value="${esc(base)}">
      <button class="x" title="Remover">×</button></div>
    <div class="opts"></div>`;
  el.querySelector('.kind').value = kind;
  const opts = () => {
    const k = el.querySelector('.kind').value;
    el.querySelector('.opts').innerHTML = (k === 'sGTM'
      ? `<label title="Roda ga4-get e ga4-post exigindo o client do GA4"><input type="checkbox" class="ga4Client" checked> client GA4</label>
         <label title="A CDN repassa o caminho com o prefixo e o container o reconhece pela Server container URL"><input type="checkbox" class="keepsPrefix"> prefixo mantido</label>
         <label><input type="text" class="servesGtmId" placeholder="gtm.js: GTM-XXXX (opcional)"></label>`
      : '') + `<label title="Endpoint ainda não liberado para teste: aparece em amarelo, não como falha"><input type="checkbox" class="pending"> pendente</label>`;
  };
  el.querySelector('.kind').addEventListener('change', (e) => {
    // Virar sGTM acima do teto de sGTM: volta para GTG
    if (e.target.value === 'sGTM' && epCount() > MAX_EPS_SGTM) {
      e.target.value = 'GTG';
      e.target.dispatchEvent(new Event('change'));
      $('#ep-limit').textContent = `Com sGTM o limite é ${MAX_EPS_SGTM} endpoints. Remova linhas antes de trocar o tipo.`;
      return;
    }
    opts();
    syncEpBtns();
  });
  el.querySelector('.x').addEventListener('click', () => { el.remove(); syncEpBtns(); });
  opts();
  $('#eps').append(el);
  el.querySelector('.base').focus();
  syncEpBtns();
}
document.querySelectorAll('[data-add]').forEach((b) => b.addEventListener('click', () => addEndpoint(b.dataset.add)));
addEndpoint();

// Sem protocolo, supõe https:// ("www.site.com.br/abc" → "https://www.site.com.br/abc")
const withHttps = (v) => (!v || /^[a-z][a-z0-9+.-]*:\/\//i.test(v) ? v : `https://${v.replace(/^\/+/, '')}`);
const readEndpoints = () => [...document.querySelectorAll('.ep')].map((el) => ({
  kind: el.querySelector('.kind').value,
  base: withHttps(el.querySelector('.base').value.trim()),
  pending: el.querySelector('.pending').checked,
  ga4Client: el.querySelector('.ga4Client')?.checked ?? false,
  keepsPrefix: el.querySelector('.keepsPrefix')?.checked ?? false,
  servesGtmId: el.querySelector('.servesGtmId')?.value.trim() ?? '',
})).filter((e) => e.base);

// ---------- Rodar ----------
const where = (g) => { const u = new URL(g.base); return u.host + (u.pathname === '/' ? '' : u.pathname); };

function renderDiag(rows) {
  $('#diag').innerHTML = rows.map(({ ep, group, error }) => `<div class="g"><b>${esc(ep.kind)} · ${esc(ep.base)}</b>${
    error ? `<div class="err" style="margin-top:2px">${esc(error)}</div>`
      : !group ? '<ul><li><i class="dot running"></i>rodando...</li></ul>'
      : `<ul>${group.checks.map((c) => `<li><i class="dot ${c.status}"></i>${esc(c.name)}${
          c.status === 'failed' ? ` <span style="color:var(--stone)">${esc([c.detail, c.error].filter(Boolean).join(' · '))}</span>` : ''}</li>`).join('')}</ul>`
  }</div>`).join('');
}

$('#run').addEventListener('click', async () => {
  const eps = readEndpoints();
  $('#run-err').textContent = '';
  if (!eps.length) { $('#run-err').textContent = 'Informe ao menos um endpoint.'; return; }
  if (eps.length > (eps.some((e) => e.kind === 'sGTM') ? MAX_EPS_SGTM : MAX_EPS)) { $('#run-err').textContent = LIMIT_MSG; return; }
  $('#run').disabled = true;
  state.results = null;
  $('#export').hidden = true;
  $('#frame-wrap').hidden = true;
  $('#empty').hidden = false;
  $('#empty').innerHTML = '<div><h3>Rodando os checks</h3><p>O relatório aparece quando todos os endpoints terminarem.</p></div>';
  const started = Date.now();
  const rows = eps.map((ep) => ({ ep, group: null, error: null }));
  renderDiag(rows);
  // Até 4 endpoints ao mesmo tempo
  let next = 0;
  const worker = async () => {
    while (next < rows.length) {
      const row = rows[next++];
      try {
        const r = await fetch('/api/check', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(row.ep) });
        const body = await r.json();
        if (!r.ok) row.error = body.error ?? `Erro ${r.status}`; else row.group = body;
      } catch (e) { row.error = e.message; }
      renderDiag(rows);
    }
  };
  await Promise.all(Array.from({ length: Math.min(4, rows.length) }, worker));
  $('#run').disabled = false;

  const groups = rows.filter((r) => r.group).map((r) => r.group);
  if (rows.some((r) => r.error)) $('#run-err').textContent = 'Endpoints com erro ficam fora do relatório. Corrija a URL e rode de novo.';
  if (!groups.length) {
    $('#texts').hidden = true;
    $('#empty').innerHTML = '<div><h3>Nenhum endpoint respondeu</h3><p>Confira as URLs à esquerda e rode de novo.</p></div>';
    return;
  }
  const all = groups.flatMap((g) => g.checks);
  const count = (s) => all.filter((c) => c.status === s).length;
  state.results = {
    client: $('#nome').value,
    runAt: new Date().toISOString(),
    durationMs: Date.now() - started,
    totals: { checks: all.length, passed: count('passed'), failed: count('failed'), skipped: 0, pending: count('pending') },
    groups,
  };
  if (state.textsEdited) {
    $('#texts-note').textContent = 'Seus textos foram mantidos. Confira se ainda batem com o novo resultado, ou use "Refazer textos automáticos".';
  } else {
    fillTexts();
  }
  $('#texts').hidden = false;
  $('#export').hidden = false;
  render();
});

// ---------- Textos automáticos ----------
const AREA = {
  GTG: { health: 'health', geo: 'geo', script: 'script', 'ga4-get': 'ga4', 'ga4-post': 'ga4', cache: 'cache' },
  sGTM: { health: 'shealth', 'robots (prefixo removido)': 'route', 'roteamento (prefixo mantido)': 'route', 'ga4-get': 'sga4', 'ga4-post': 'sga4', 'gtm.js servido pelo sGTM': 'gtmjs', cache: 'scache' },
};
const AREA_NAME = { health: 'disponibilidade', shealth: 'disponibilidade do sGTM', geo: 'geolocalização', script: 'carregamento da tag', ga4: 'eventos do GA4', route: 'roteamento do sGTM', sga4: 'eventos do GA4 no sGTM', gtmjs: 'gtm.js pelo sGTM', cache: 'cache', scache: 'cache do sGTM' };
const STEP = {
  health: (o) => ['Publicar a regra no caminho', `O gateway ainda não responde em **${o}**. Vale conferir se a regra da CDN está publicada para esse domínio e caminho.`],
  shealth: (o) => ['Colocar o sGTM no ar no caminho', `O container server side não responde em **${o}**. Vale conferir se a regra da CDN aponta para o servidor e se ele está no ar.`],
  geo: (o) => ['Repassar a localização do visitante', `Em **${o}**, a borda ainda não envia ao Google o país e a região do visitante. Vale incluir esses dados na regra do gateway.`],
  script: (o) => ['Conferir o carregamento da tag', `Em **${o}**, a tag do Google não voltou completa pelo domínio do site. Vale conferir se o caminho repassa a requisição inteira ao Google, sem cache nem reescrita.`],
  ga4: (o) => ['Liberar os eventos do GA4', `Em **${o}**, os eventos do GA4 não passaram pelo gateway. A regra deve aceitar envios por GET e POST nesse caminho.`],
  route: (o) => ['Revisar o roteamento do sGTM', `Em **${o}**, o caminho não chega ao container. Vale comparar a regra de prefixo na CDN com a URL do container server side.`],
  sga4: (o) => ['Conferir o client do GA4 no sGTM', `Em **${o}**, o sGTM não processou os eventos do GA4. Vale conferir se o client do GA4 está ativo no container server side.`],
  cache: (o) => ['Tirar o caminho do cache', `Em **${o}**, a CDN guarda respostas do gateway. A regra desse caminho deve repassar tudo ao Google sem guardar cópia, respeitando o tempo de cache que o Google envia.`],
  scache: (o) => ['Tirar o sGTM do cache', `Em **${o}**, a CDN guarda respostas do servidor, e eventos podem não chegar a ele. A regra deve repassar tudo sem guardar cópia e, depois, limpar o que ficou guardado.`],
  gtmjs: (o) => ['Servir o container pelo sGTM', `Em **${o}**, o container web não carregou a partir do sGTM. Vale conferir o client do gtm.js no container server side.`],
};
const join = (arr, max = 3) => {
  const a = arr.length > max ? [...arr.slice(0, max), `mais ${arr.length - max}`] : arr;
  return a.length <= 1 ? (a[0] ?? '') : `${a.slice(0, -1).join(', ')} e ${a.at(-1)}`;
};
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

function autoTexts(res) {
  const t = res.totals;
  const ran = t.checks - t.pending;
  const hosts = [...new Set(res.groups.map((g) => new URL(g.base).host))];
  const pendingGroups = res.groups.filter((g) => g.checks.every((c) => c.status === 'pending'));

  // Checks barrados pelo site (403/429, quase sempre proteção contra bots): ficam como falha no relatório, mas os textos
  // explicam o provável motivo em vez de pedir ajuste na CDN
  const blockedGroups = res.groups.filter((g) => g.checks.some((c) => c.blocked));
  const blockedCodes = [...new Set(blockedGroups.flatMap((g) => g.checks.filter((c) => c.blocked).map((c) => c.blocked)))].join(' e ');

  // Área com falha -> endpoints afetados. Se a disponibilidade falha, o resto do endpoint não conta (é consequência).
  const fails = new Map();
  for (const g of res.groups) {
    const failed = g.checks.filter((c) => c.status === 'failed' && !c.blocked);
    if (!failed.length) continue;
    const healthDown = failed.some((c) => c.name === 'health');
    for (const c of healthDown ? failed.filter((x) => x.name === 'health') : failed) {
      const a = AREA[g.kind][c.name];
      if (!fails.has(a)) fails.set(a, new Set());
      fails.get(a).add(where(g));
    }
  }
  const failedWhere = [...new Set([...fails.values()].flatMap((s) => [...s]))];

  let veredito;
  if (!ran) veredito = 'Endpoints [pendentes] de liberação para teste.';
  else if (!t.failed) veredito = t.pending ? 'Endpoints liberados [aprovados] em todos os checks.' : 'Todos os checks [aprovados].';
  else if (!t.passed && blockedGroups.length === res.groups.length && !fails.size) veredito = 'Testes [barrados] pela proteção do site.';
  else if (!t.passed) veredito = 'Nenhum endpoint [responde] ainda como esperado.';
  else if (!fails.size) veredito = `${t.passed} de ${ran} checks aprovados; o resto foi [barrado] pela proteção do site.`;
  else veredito = `${t.passed} de ${ran} checks aprovados, com [ajustes] a fazer.`;

  let resumo = `Testamos ${plural(res.groups.length, 'endpoint', 'endpoints')} em ${plural(hosts.length, 'domínio', 'domínios')}: ${join(hosts)}.`;
  if (ran) resumo += !t.failed ? ` ${ran === 1 ? 'O check executado passou' : `Os ${ran} checks executados passaram`}.`
    : ` ${t.passed} dos ${ran} checks passaram.${fails.size ? ` As falhas são de ${join([...fails.keys()].map((a) => AREA_NAME[a]), 4)}, em ${join(failedWhere)}.` : ''}`;
  if (blockedGroups.length) resumo += ` Em ${join(blockedGroups.map(where))}, o site recusou as requisições do teste (${blockedCodes}), o que indica uma proteção contra bots: essas falhas podem ser do bloqueio, não do gateway.`;
  if (pendingGroups.length) resumo += ` ${pendingGroups.length === 1 ? '1 endpoint fica pendente' : `${pendingGroups.length} endpoints ficam pendentes`}, aguardando liberação para teste.`;

  const order = ['health', 'shealth', 'route', 'geo', 'script', 'ga4', 'sga4', 'scache', 'cache', 'gtmjs'];
  const passos = order.filter((a) => fails.has(a)).map((a) => STEP[a](join([...fails.get(a)], 2)));
  if (blockedGroups.length) {
    const o = join(blockedGroups.map(where), 2);
    passos.unshift(['Validar pelo navegador', `Em **${o}**, o site recusou as requisições do teste, provavelmente por proteção contra bots. Validar pelo navegador confirma se o gateway funciona para quem visita o site.`]);
  }
  if (pendingGroups.length) {
    const o = join(pendingGroups.map(where), 2);
    passos.push(['Liberar os endpoints pendentes', `Assim que **${o}** ${pendingGroups.length === 1 ? 'estiver liberado' : 'estiverem liberados'}, rodamos os mesmos checks.`]);
  }
  // "Revalidar depois dos ajustes" só com falha de verdade: bloqueio do site não pede ajuste ao cliente
  if (fails.size) passos.splice(3, Infinity, ['Revalidar depois dos ajustes', 'Rodamos os mesmos checks e conferimos que todos os endpoints passam.']);
  else {
    if (t.passed) passos.push(['Apontar o site para o gateway', 'Se o site ainda carrega a tag direto do Google, o próximo passo é trocar o endereço pelo novo caminho. Depois disso, nenhum container deve carregar direto do Google.']);
    passos.push(['Revalidar periodicamente', 'Rodar os mesmos checks depois de mudanças na CDN ou no site confirma que o gateway continua no ar.']);
  }
  return { veredito, resumo, passos: passos.slice(0, 4) };
}

function fillTexts() {
  state.textsEdited = false;
  $('#texts-note').textContent = '';
  const { veredito, resumo, passos } = autoTexts(state.results);
  $('#veredito').value = veredito;
  $('#resumo').value = resumo;
  $('#steps').innerHTML = '';
  passos.forEach(([titulo, texto]) => addStep(titulo, texto));
}

function addStep(titulo = '', texto = '') {
  const el = document.createElement('div');
  el.className = 'step-item';
  el.innerHTML = `<div class="row"><input type="text" class="st" placeholder="Ação curta" value="${esc(titulo)}"><button class="x" title="Remover">×</button></div>
    <textarea class="sx" rows="2" placeholder="Por que e o que fazer, 1 a 2 frases">${esc(texto)}</textarea>`;
  el.querySelector('.x').addEventListener('click', () => { el.remove(); state.textsEdited = true; syncStepBtn(); scheduleRender(); });
  el.addEventListener('input', () => { state.textsEdited = true; scheduleRender(); });
  $('#steps').append(el);
  syncStepBtn();
}
const syncStepBtn = () => { $('#add-step').disabled = document.querySelectorAll('.step-item').length >= 4; };
$('#add-step').addEventListener('click', () => { addStep(); state.textsEdited = true; scheduleRender(); });
for (const id of ['#veredito', '#resumo']) $(id).addEventListener('input', () => { state.textsEdited = true; });
$('#regen').addEventListener('click', () => { fillTexts(); render(); });

// ---------- Relatório ----------
function buildReport() {
  const nome = $('#nome').value.trim() || 'Cliente';
  const autor = $('#autor').value.trim();
  const melhorias = [...document.querySelectorAll('.step-item')]
    .map((el) => ({ titulo: el.querySelector('.st').value.trim(), texto: el.querySelector('.sx').value.trim() }))
    .filter((m) => m.titulo || m.texto);
  const results = { ...state.results, client: nome };
  const values = {
    CLIENTE_NOME: esc(nome),
    CLIENTE_COR_PRIMARIA: cor(),
    CLIENTE_COR_SOBRE_PRIMARIA: corOn(),
    MONKS_LOGO_SVG: state.monks.replace(/<svg\b[^>]*>/, (tag) => tag.replace(/\s(width|height)="[^"]*"/g, '').replace('<svg', '<svg class="monks"')),
    CLIENTE_LOGO: logoImg(state.logo, false),
    CLIENTE_LOGO_SOBRE_COR: logoImg(painelSrc(), true),
    RESUMO: md($('#resumo').value),
    VEREDITO: md($('#veredito').value),
    MELHORIAS: melhorias.map((m) => `<li><i class="arrow">${ARROW}</i><div><b>${md(m.titulo)}</b><span>${md(m.texto)}</span></div></li>`).join(''),
    RESULTS_JSON: JSON.stringify(results).replaceAll('</', '<\\/'),
    EXTRA_JSON: 'null',
    AUTOR: autor ? `Feito por ${esc(autor)}` : '',
  };
  return state.template
    .replace(/\s*<!-- \{\{[A-Z_]+\}\}:[\s\S]*?-->/g, '')
    .replace(/\{\{([A-Z_]+)\}\}/g, (m, k) => values[k] ?? m);
}

let timer;
function scheduleRender() { clearTimeout(timer); timer = setTimeout(render, 250); }

function render() {
  if (!state.results || !state.template) return;
  $('#empty').hidden = true;
  $('#frame-wrap').hidden = false;
  $('#frame').srcdoc = buildReport();
}

$('#frame').addEventListener('load', () => {
  const doc = $('#frame').contentDocument;
  const fit = () => {
    $('#frame').style.height = `${doc.documentElement.scrollHeight}px`;
    scale();
    // Mesma regra do template (floorOf): nada desce até o "Feito por"
    const over = [...doc.querySelectorAll('.page')].some((pg) => {
      const a = pg.querySelector('.author'), mm = 96 / 25.4;
      const limit = (a?.offsetHeight ? a.getBoundingClientRect().top - 1.5 * mm : pg.getBoundingClientRect().bottom - 9.3 * mm) + 1;
      return [...pg.querySelectorAll('.card, .panel')].some((c) => c.getBoundingClientRect().bottom > limit || c.scrollWidth > c.clientWidth + 1);
    });
    $('#fit-warn').textContent = over ? 'O relatório não coube nas 2 páginas, nem compactado. Divida os endpoints em dois relatórios (por domínio, por exemplo) ou encurte os textos.' : '';
  };
  fit();
  doc.fonts?.ready.then(fit);
});
function scale() {
  const wrap = $('#frame-wrap');
  const s = Math.min(1, $('#preview').clientWidth / 1170);
  wrap.style.transform = `scale(${s})`;
  wrap.style.height = `${$('#frame').offsetHeight}px`;
  wrap.style.marginBottom = `${$('#frame').offsetHeight * (s - 1)}px`;
}
new ResizeObserver(scale).observe($('#preview'));

$('#pdf').addEventListener('click', () => {
  const w = $('#frame').contentWindow;
  w.focus();
  w.print();
});

// ---------- Início ----------
Promise.all([fetch('/template.html').then((r) => r.text()), fetch('/monks-logo.svg').then((r) => r.text())]).then(([tpl, logo]) => {
  state.template = tpl;
  state.monks = logo.trim();
  $('#monks-logo').innerHTML = state.monks;
  refreshLogoPreview();
});
