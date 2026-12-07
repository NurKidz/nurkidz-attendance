// English / Bahasa Malaysia switch for the Attendance Portal.
// How it works: the English text on screen is the key. When Bahasa Malaysia is chosen, every piece of visible text
// that has a Malay version (see i18n_ms.js) is swapped in place, including text added later (pages, pop-ups, messages).
// Anything without a Malay version simply stays in English, so nothing can break. Choice is remembered on this device.
(function () {
  const KEY = 'nk_lang';
  let lang = 'en';
  try { lang = localStorage.getItem(KEY) === 'ms' ? 'ms' : 'en'; } catch (e) { /* storage blocked: stay English */ }
  const norm = s => s.replace(/\s+/g, ' ').trim();
  const D = () => window.NK_MS || {};
  const RULES = () => window.NK_MS_RULES || [];
  const MONTHS = { January: 'Januari', February: 'Februari', March: 'Mac', May: 'Mei', June: 'Jun', July: 'Julai', August: 'Ogos', October: 'Oktober', December: 'Disember',
    Jan: 'Jan', Feb: 'Feb', Mar: 'Mac', Apr: 'Apr', Jun: 'Jun', Jul: 'Jul', Aug: 'Ogo', Sep: 'Sep', Oct: 'Okt', Nov: 'Nov', Dec: 'Dis' };
  const DAYS = { Sunday: 'Ahad', Monday: 'Isnin', Tuesday: 'Selasa', Wednesday: 'Rabu', Thursday: 'Khamis', Friday: 'Jumaat', Saturday: 'Sabtu',
    Sun: 'Ahd', Mon: 'Isn', Tue: 'Sel', Wed: 'Rab', Thu: 'Kha', Fri: 'Jum', Sat: 'Sab' };
  const WORDS = new RegExp('\\b(' + Object.keys(MONTHS).concat(Object.keys(DAYS)).join('|') + ')\\b', 'g');
  // Translate one piece of text. Returns null when there is nothing to change.
  function tr(text) {
    if (typeof text !== 'string' || !text) return null;
    const core = norm(text); if (!core) return null;
    const lead = text.match(/^\s*/)[0], tail = text.match(/\s*$/)[0];
    let out = D()[core];
    if (out === undefined) {
      for (const [re, fn] of RULES()) { const m = core.match(re); if (m) { out = typeof fn === 'function' ? fn(...m.slice(1).map(x => tr(x) ?? x)) : fn; break; } }
    }
    if (out === undefined && core.length < 48 && /\d/.test(core) && WORDS.test(core)) { WORDS.lastIndex = 0; out = core.replace(WORDS, w => MONTHS[w] || DAYS[w] || w); }
    WORDS.lastIndex = 0;
    return out === undefined || out === core ? null : lead + out + tail;
  }
  const textRec = new WeakMap(), attrRec = new WeakMap(), ATTRS = ['placeholder', 'title', 'aria-label', 'alt'];
  const skip = n => { const p = n.parentNode; return !p || /^(SCRIPT|STYLE|TEXTAREA|NOSCRIPT)$/.test(p.nodeName) || (p.nodeName === 'OPTION' && false); };
  function doText(n) {
    if (skip(n)) return; let r = textRec.get(n);
    if (r && n.data === r.t) { if (lang === 'en') { n.data = r.o; textRec.delete(n); } return; }   // our own change
    const o = n.data;
    if (lang === 'ms') { const t = tr(o); if (t !== null) { textRec.set(n, { o, t }); n.data = t; } else if (r) textRec.delete(n); }
    else if (r) textRec.delete(n);
  }
  function doAttrs(el) {
    if (el.nodeType !== 1) return; let rec = attrRec.get(el);
    for (const a of ATTRS) {
      if (!el.hasAttribute(a)) continue; const v = el.getAttribute(a); const r = rec && rec[a];
      if (r && v === r.t) { if (lang === 'en') { el.setAttribute(a, r.o); delete rec[a]; } continue; }
      if (lang === 'ms') { const t = tr(v); if (t !== null) { rec = rec || {}; rec[a] = { o: v, t }; attrRec.set(el, rec); el.setAttribute(a, t); } }
      else if (r) delete rec[a];
    }
  }
  function walk(root) {
    if (root.nodeType === 3) { doText(root); return; }
    if (root.nodeType !== 1 && root.nodeType !== 11) return;
    if (root.nodeType === 1) doAttrs(root);
    const w = document.createTreeWalker(root, 5);   // text + element nodes
    let n; while ((n = w.nextNode())) { if (n.nodeType === 3) doText(n); else doAttrs(n); }
  }
  let mo = null;
  function start() {
    if (mo) return;
    mo = new MutationObserver(list => {
      for (const m of list) {
        if (m.type === 'characterData') doText(m.target);
        else if (m.type === 'attributes') doAttrs(m.target);
        else m.addedNodes.forEach(walk);
      }
    });
    mo.observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  }
  function apply() { document.documentElement.lang = lang === 'ms' ? 'ms' : 'en'; walk(document.body); if (lang === 'ms') start(); }
  // Browser pop-ups (confirm / alert) are plain text too.
  for (const f of ['confirm', 'alert']) { const o = window[f].bind(window); window[f] = m => o(lang === 'ms' ? (tr(String(m)) ?? m) : m); }
  const api = {
    get lang() { return lang; },
    t: s => (lang === 'ms' ? (tr(s) ?? s) : s),
    set(l) { lang = l === 'ms' ? 'ms' : 'en'; try { localStorage.setItem(KEY, lang); } catch (e) { /* ignore */ } start(); apply(); document.querySelectorAll('.langsw button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.lang === lang))); },
    // The little EN | BM button group (put it in any template)
    switchHtml: () => `<div class="langsw" role="group" aria-label="Language"><button type="button" data-lang="en" aria-pressed="${lang === 'en'}">EN</button><button type="button" data-lang="ms" aria-pressed="${lang === 'ms'}">BM</button></div>`,
    scan: () => { if (lang === 'ms') apply(); },
  };
  window.NKI18N = api;
  document.addEventListener('click', e => { const b = e.target.closest && e.target.closest('.langsw button'); if (b) api.set(b.dataset.lang); });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => { start(); apply(); }); else { start(); apply(); }
})();
