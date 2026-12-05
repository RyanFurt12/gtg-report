// Select e input de arquivo com o visual do sistema.
// O elemento nativo continua no DOM (escondido) e é a fonte da verdade: o app.js lê e escreve nele
// como sempre. Aqui só se desenha por cima e se repassa clique/teclado como 'change' no nativo.
(() => {
  const CHEVRON = '<svg viewBox="0 0 12 12" width="10" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M2.5 4.5 6 8l3.5-3.5"/></svg>';
  const CHECK = '<svg viewBox="0 0 12 12" width="11" fill="none" stroke="currentColor" stroke-width="1.8"><path d="m2.5 6.2 2.3 2.3 4.7-5"/></svg>';
  let open = null; // select aberto: { close }

  // Repassa atribuições feitas por código (sel.value = 'x', input.value = '') para o desenho
  const watch = (el, props, cb) => {
    for (const p of props) {
      const d = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el).constructor.prototype, p);
      Object.defineProperty(el, p, { configurable: true, get() { return d.get.call(this); }, set(v) { d.set.call(this, v); cb(); } });
    }
  };

  function enhanceSelect(sel) {
    sel.dataset.ui = '1';
    const box = document.createElement('div');
    box.className = 'cs';
    box.innerHTML = `<button type="button" class="cs-btn" aria-haspopup="listbox"><span class="cs-val"></span>${CHEVRON}</button>`;
    const btn = box.firstElementChild, val = btn.firstElementChild;
    if (sel.getAttribute('aria-label')) btn.setAttribute('aria-label', sel.getAttribute('aria-label'));
    sel.before(box);
    box.append(sel);
    sel.tabIndex = -1;

    const sync = () => { val.textContent = sel.selectedOptions[0]?.textContent ?? ''; };
    watch(sel, ['value', 'selectedIndex'], sync);
    sel.addEventListener('change', sync);
    new MutationObserver(sync).observe(sel, { childList: true, subtree: true, characterData: true });
    sync();

    btn.addEventListener('click', () => (open?.box === box ? open.close() : show()));
    btn.addEventListener('keydown', (e) => {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key) && open?.box !== box) { e.preventDefault(); show(); }
    });

    function show() {
      open?.close();
      const list = document.createElement('div');
      list.className = 'cs-list';
      list.setAttribute('role', 'listbox');
      const opts = [...sel.options];
      list.innerHTML = opts.map((o, i) => `<div class="cs-opt${o.selected ? ' sel' : ''}" role="option" data-i="${i}" aria-selected="${o.selected}">${CHECK}<span></span></div>`).join('');
      list.querySelectorAll('.cs-opt span').forEach((s, i) => { s.textContent = opts[i].textContent; });
      list.style.fontSize = getComputedStyle(btn).fontSize; // mesmo tamanho do campo
      document.body.append(list);
      box.classList.add('open');

      // Posição fixa (a coluna do formulário rola); abre para cima se não couber embaixo
      const r = btn.getBoundingClientRect(), maxH = 300;
      list.style.minWidth = `${r.width}px`;
      list.style.left = `${Math.min(r.left, innerWidth - Math.max(r.width, list.offsetWidth) - 8)}px`;
      const below = innerHeight - r.bottom - 8, h = Math.min(list.scrollHeight, maxH);
      if (below < h && r.top > below) list.style.bottom = `${innerHeight - r.top + 4}px`;
      else list.style.top = `${r.bottom + 4}px`;
      list.style.maxHeight = `${Math.max(120, Math.min(maxH, Math.max(below, r.top - 8)))}px`;

      let act = Math.max(0, sel.selectedIndex);
      const items = [...list.children];
      const mark = (i) => {
        items[act]?.classList.remove('act'); act = i;
        const it = items[act]; if (!it) return;
        it.classList.add('act');
        // rola só a lista (scrollIntoView rolaria a página e fecharia o menu)
        if (it.offsetTop < list.scrollTop) list.scrollTop = it.offsetTop - 4;
        else if (it.offsetTop + it.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = it.offsetTop + it.offsetHeight - list.clientHeight + 4;
      };
      mark(act);
      const pick = (i) => {
        close();
        btn.focus();
        if (i === sel.selectedIndex) return;
        sel.selectedIndex = i;
        sel.dispatchEvent(new Event('input', { bubbles: true }));
        sel.dispatchEvent(new Event('change', { bubbles: true }));
      };
      list.addEventListener('mousedown', (e) => e.preventDefault()); // não tira o foco do botão
      list.addEventListener('click', (e) => { const o = e.target.closest('.cs-opt'); if (o) pick(+o.dataset.i); });
      list.addEventListener('mousemove', (e) => { const o = e.target.closest('.cs-opt'); if (o && +o.dataset.i !== act) mark(+o.dataset.i); });

      let typed = '', typedAt = 0;
      const onKey = (e) => {
        if (e.key === 'ArrowDown') { e.preventDefault(); mark(Math.min(items.length - 1, act + 1)); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); mark(Math.max(0, act - 1)); }
        else if (e.key === 'Home') { e.preventDefault(); mark(0); }
        else if (e.key === 'End') { e.preventDefault(); mark(items.length - 1); }
        else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(act); }
        else if (e.key === 'Escape' || e.key === 'Tab') { close(); }
        else if (e.key.length === 1) { // digitar o começo do nome pula para a opção
          typed = (Date.now() - typedAt > 700 ? '' : typed) + e.key.toLowerCase(); typedAt = Date.now();
          const norm = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
          const i = opts.findIndex((o) => norm(o.textContent).startsWith(norm(typed)));
          if (i >= 0) mark(i);
        }
      };
      const onDown = (e) => { if (!box.contains(e.target) && !list.contains(e.target)) close(); };
      const onScroll = (e) => { if (!list.contains(e.target)) close(); };
      btn.addEventListener('keydown', onKey);
      document.addEventListener('mousedown', onDown);
      addEventListener('scroll', onScroll, true);
      addEventListener('resize', close);
      function close() {
        list.remove();
        box.classList.remove('open');
        btn.removeEventListener('keydown', onKey);
        document.removeEventListener('mousedown', onDown);
        removeEventListener('scroll', onScroll, true);
        removeEventListener('resize', close);
        open = null;
      }
      open = { box, close };
    }
  }

  function enhanceFile(input) {
    input.dataset.ui = '1';
    const box = document.createElement('div');
    box.className = 'cf';
    box.innerHTML = '<button type="button" class="cf-btn"><svg viewBox="0 0 16 16" width="12" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M8 11V2.5M4.5 6 8 2.5 11.5 6M2.5 10.5v3h11v-3"/></svg><span>Escolher arquivo</span></button><span class="cf-name"></span>';
    const btn = box.firstElementChild, name = box.lastElementChild;
    input.before(box);
    box.append(input);
    input.tabIndex = -1;
    const sync = () => {
      const f = input.files?.[0];
      name.textContent = f ? f.name : 'Nenhum arquivo';
      name.classList.toggle('empty', !f);
      box.hidden = input.hidden;
    };
    watch(input, ['value'], sync);
    input.addEventListener('change', sync);
    new MutationObserver(sync).observe(input, { attributes: true, attributeFilter: ['hidden'] });
    btn.addEventListener('click', () => input.click());
    sync();
  }

  const enhance = (root) => {
    root.querySelectorAll?.('select:not([data-ui])').forEach(enhanceSelect);
    root.querySelectorAll?.('input[type=file]:not([data-ui])').forEach(enhanceFile);
  };
  enhance(document);
  new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach((n) => n.nodeType === 1 && enhance(n.parentElement ?? n))))
    .observe(document.body, { childList: true, subtree: true });
})();
