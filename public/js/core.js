// ===== SHARED HELPERS =====
const S = { user: null, csrf: '', offset: 0 };   // offset = server time minus phone time
const pages = {};                                 // every page registers here
let timers = [];

const $ = (q, el = document) => el.querySelector(q);
const $$ = (q, el = document) => [...el.querySelectorAll(q)];

// html`` escapes every value, so typed text can never run as code
class Safe { constructor(s) { this.s = s; } toString() { return this.s; } }
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const part = v => v instanceof Safe ? v.s : Array.isArray(v) ? v.map(part).join('') : (v === false || v == null) ? '' : esc(v);
const html = (s, ...v) => new Safe(s.reduce((a, x, i) => a + x + (i < v.length ? part(v[i]) : ''), ''));
const put = (el, content) => { if (el) el.innerHTML = part(content); };

const isAdmin = () => S.user?.role === 'admin';

// ----- Icons (simple line pictures, drawn in the page so no extra files are needed) -----
const ICONS = {
  dashboard: '<rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/>',
  timesheets: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  timeoff: '<rect x="3" y="4" width="18" height="18" rx="2.5"/><path d="M16 2v4M8 2v4M3 10h18"/>',
  exitpass: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="M16 17l5-5-5-5M21 12H9"/>',
  portal: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
  payroll: '<rect x="2" y="6" width="20" height="12" rx="2.5"/><circle cx="12" cy="12" r="2.6"/><path d="M6 12h.01M18 12h.01"/>',
  people: '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
  schedules: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2 2M9 2h6"/>',
  holidays: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  locations: '<path d="M21 10c0 7-9 13-9 13S3 17 3 10a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/>',
  work: '<rect x="2" y="7" width="20" height="14" rx="2.5"/><path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/>',
  organization: '<rect x="4" y="2" width="16" height="20" rx="2"/><path d="M9 22v-4h6v4M8 6h.01M12 6h.01M16 6h.01M8 10h.01M12 10h.01M16 10h.01M8 14h.01M12 14h.01M16 14h.01"/>',
  system: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
  notifications: '<rect x="2" y="4" width="20" height="16" rx="2.5"/><path d="m22 7-10 6L2 7"/>',
  bell: '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 0 1-3.4 0"/>',
  print: '<path d="M6 9V2h12v7"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8" rx="1"/>',
  pages: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><path d="M17.5 14v7M14 17.5h7"/>',
  file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="M16 17l5-5-5-5M21 12H9"/>',
  key: '<circle cx="7.5" cy="15.5" r="4.5"/><path d="m10.7 12.3 9.3-9.3M17 6l3 3M14 9l2 2"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  send: '<path d="m22 2-7 20-4-9-9-4zM22 2 11 13"/>',
  alert: '<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0zM12 9v4M12 17h.01"/>',
};
const ico = (name, size = 20) => new Safe(`<svg class="ico" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`);

// ----- Talk to the server -----
// Reads that are asked for at the same moment (a page opening asks for 3 to 14 things) travel together in ONE request: one server start and
// one database connection instead of many. Anything that writes, downloads a file or is not in the list below is sent on its own as before.
const BATCH_OK = new Set(['home', 'settings', 'leave_feed', 'exit_list', 'graphs', 'people', 'portal_links', 'leave_options', 'my_leave', 'leave_approvals', 'leave_overview', 'timesheet', 'payslip_list', 'day_entries', 'notify_get', 'pages_admin', 'page_data']);
let batchQueue = [], batchTimer = null, cfgCache = null;
function flushBatch() {
  const list = batchQueue; batchQueue = []; batchTimer = null;
  if (list.length === 1) { const j = list[0]; rawApi(j.action, j.params).then(j.resolve, j.reject); return; }
  rawApi('batch', { calls: JSON.stringify(list.map(j => [j.action, j.params])) }).then(
    d => list.forEach((j, i) => { const r = d.results && d.results[i]; r && r.ok ? j.resolve(r.data) : j.reject(new Error((r && r.error) || 'Something went wrong')); }),
    e => list.forEach(j => j.reject(e)));
}
async function api(action, params = {}, body = null) {
  if (body) { cfgCache = null; return rawApi(action, params, body); }   // anything saved may change the settings: read them fresh next time
  if (action === 'settings' && cfgCache && Date.now() - cfgCache.at < 120000) return structuredClone(cfgCache.data);   // settings rarely change: reuse for 2 minutes
  if (!BATCH_OK.has(action)) return rawApi(action, params);
  const data = await new Promise((resolve, reject) => { batchQueue.push({ action, params, resolve, reject }); batchTimer ??= setTimeout(flushBatch, 20); });
  if (action === 'settings') cfgCache = { at: Date.now(), data: structuredClone(data) };
  return data;
}
async function rawApi(action, params = {}, body = null) {
  const url = 'api.php?' + new URLSearchParams({ action, ...params });
  const opts = () => body ? { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': S.csrf }, body: JSON.stringify(body), signal: AbortSignal.timeout(25000) } : { signal: AbortSignal.timeout(25000) };
  let res, data;
  // Reading data is safe to repeat, so one failed attempt (network hiccup or a slow server) is retried quietly before the person sees an error.
  for (let attempt = 0; attempt < (body ? 1 : 2); attempt++) {
    try { res = await fetch(url, opts()); data = await res.json(); if (!body && [502, 503, 504].includes(res.status) && attempt === 0) { await new Promise(r => setTimeout(r, 800)); continue; } break; }
    catch { res = null; if (attempt === 0 && !body) await new Promise(r => setTimeout(r, 800)); }
  }
  if (!res) throw new Error('Cannot reach the server. Check your internet connection.');
  if (!res.ok) {
    if (res.status === 401 && S.user) { S.user = null; start(); }
    throw new Error((data && data.error) || 'Something went wrong');
  }
  return data;
}

function toast(msg, bad = false) {
  const t = $('#toast'); t.textContent = msg; t.className = 'show' + (bad ? ' bad' : '');
  clearTimeout(t.h); t.h = setTimeout(() => t.className = '', 4000);
}
// Run an action and show any error message
async function attempt(fn) { try { return await fn(); } catch (e) { toast(e.message, true); } }

// ----- Date and time (always Malaysia, GMT+8) -----
const MY = 'Asia/Kuala_Lumpur';
const serverNow = () => new Date(Date.now() + S.offset);
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: MY }).format(serverNow());
const asDate = d => new Date(d + 'T00:00:00Z');
const iso = d => d.toISOString().slice(0, 10);
const addDays = (d, n) => { const x = asDate(d); x.setUTCDate(x.getUTCDate() + n); return iso(x); };
const addMonths = (d, n) => { const x = asDate(d.slice(0, 7) + '-01'); x.setUTCMonth(x.getUTCMonth() + n); return iso(x); };
const weekStart = d => addDays(d, -asDate(d).getUTCDay());
const monthRange = d => [d.slice(0, 7) + '-01', addDays(addMonths(d, 1), -1)];
const fmt = (d, o = { day: 'numeric', month: 'short', year: 'numeric' }) => new Intl.DateTimeFormat(NKI18N.lang === 'ms' ? 'ms-MY' : 'en-GB', { timeZone: 'UTC', ...o }).format(asDate(d));
const clockOf = s => s ? s.slice(11, 16) : '';
const hm = sec => { const m = Math.floor(sec / 60); return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`; };
const span = (a, b) => a === b ? fmt(a) : `${fmt(a, { day: 'numeric', month: 'short' })} to ${fmt(b)}`;
const initials = n => n.split(/\s+/).slice(0, 2).map(w => w[0] || '').join('').toUpperCase();
const money = n => 'RM ' + Number(n).toLocaleString('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// ----- Reusable pieces -----
// Avatar with a small status dot. Pass the person's id to show online status (green = online).
const avatar = (name, uid) => html`<span class="avatar" ${uid ? new Safe(`data-uid="${+uid}"`) : ''} aria-hidden="true">${initials(name)}${uid ? html`<i class="pdot"></i>` : ''}</span>`;
// "Active now" or "Last active 5 min ago". The text is filled in by paintPresence().
const seenText = uid => html`<small class="seen" data-seen="${uid}"></small>`;

// ----- Online status -----
S.presence = {}; S.presenceOk = false;
function presenceOf(uid) {
  const p = S.presence[uid]; if (!p) return { online: false, text: S.presenceOk ? 'Not active yet' : '' };
  const [seen, out] = p, now = (Date.now() + S.offset) / 1000;
  if (seen === null) return { online: false, text: 'Not active yet' };
  if (!out && now - seen < S.onlineSeconds) return { online: true, text: 'Active now' };
  const mins = Math.floor((now - seen) / 60), ms = seen * 1000;
  const day = t => new Intl.DateTimeFormat('en-CA', { timeZone: MY }).format(t);
  const clock = new Intl.DateTimeFormat('en-GB', { timeZone: MY, hour: '2-digit', minute: '2-digit' }).format(ms);
  if (mins < 60) return { online: false, text: `Last active ${Math.max(mins, 1)} min ago` };
  if (day(ms) === day(now * 1000)) return { online: false, text: `Last active today, ${clock}` };
  if (day(ms) === day(now * 1000 - 86400000)) return { online: false, text: `Last active yesterday, ${clock}` };
  return { online: false, text: `Last active ${fmt(day(ms), { day: 'numeric', month: 'short' })}, ${clock}` };
}
// Updates every dot and text on the screen (changes nothing if nothing changed)
function paintPresence() {
  $$('[data-uid]').forEach(el => {
    const p = presenceOf(el.dataset.uid);
    el.classList.toggle('online', p.online); el.title = p.text;
  });
  $$('[data-seen]').forEach(el => {
    const p = presenceOf(el.dataset.seen);
    if (el.textContent !== p.text) el.textContent = p.text;
    el.classList.toggle('online', p.online);
  });
}
async function refreshPresence() {
  try {
    const r = await api('presence');
    S.presence = r.users; S.onlineSeconds = r.online_seconds; S.presenceOk = true;
    S.offset = r.now * 1000 - Date.now();   // keep the clock right while we are here
    paintPresence();
  } catch { /* try again at the next ping */ }
}
let presenceTimer = null;
let presenceBound = false;
function startPresence() {
  clearInterval(presenceTimer);
  // Only ping while the page is on screen; a hidden tab stops counting as online
  presenceTimer = setInterval(() => { if (document.visibilityState === 'visible' && S.user) refreshPresence(); else paintPresence(); }, 45000);
  if (presenceBound) return;   // listeners are added only once, even after log out and log in again
  presenceBound = true;
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && S.user) refreshPresence(); });
  // Draw dots on anything the pages draw later
  let queued = false;
  new MutationObserver(() => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; paintPresence(); }); } })
    .observe(document.body, { childList: true, subtree: true });
  setInterval(paintPresence, 20000);
}
const badge = (text, kind = text) => html`<span class="badge ${kind}">${text}</span>`;
const empty = text => html`<p class="empty">${text}</p>`;
const tabs = (name, list, active) => html`<div class="tabs" role="tablist" data-tabs="${name}">${list.map(([k, label]) =>
  html`<button type="button" role="tab" aria-selected="${k === active}" class="${k === active ? 'on' : ''}" data-tab="${k}">${label}</button>`)}</div>`;
// Export buttons appear for admin only (the server checks again)
const csvBtn = (type, params = {}) => !isAdmin() ? '' :
  html`<a class="btn ghost small" href="api.php?${new URLSearchParams({ action: 'export', type, ...params }).toString()}" download>Export CSV</a>`;
const table = (heads, bodyRows, emptyText = 'Nothing here yet.') => !bodyRows.length ? empty(emptyText) :
  html`<div class="scroll"><table><thead><tr>${heads.map(h => html`<th>${h}</th>`)}</tr></thead><tbody>${bodyRows}</tbody></table></div>`;
const mapFrame = (q, title) => html`<iframe class="map" loading="lazy" title="Map of ${title}" referrerpolicy="no-referrer-when-downgrade" src="https://www.google.com/maps?q=${encodeURIComponent(q)}&z=16&output=embed"></iframe>`;

function bindTabs(root, name, fn) { $$(`[data-tabs="${name}"] [data-tab]`, root).forEach(b => b.onclick = () => fn(b.dataset.tab)); }
function on(root, selector, fn) { $$(selector, root).forEach(el => el.onclick = e => fn(el, e)); }

// ----- Pop-up window and forms -----
function field(f) {
  const v = f.value ?? '';
  let input;
  if (f.type === 'select') input = html`<select name="${f.name}" ${f.required ? new Safe('required') : ''}>${f.options.map(([k, l]) => html`<option value="${k}" ${String(k) === String(v) ? new Safe('selected') : ''}>${l}</option>`)}</select>`;
  else if (f.type === 'textarea') input = html`<textarea name="${f.name}" rows="3" maxlength="${f.max || 500}" ${f.required ? new Safe('required') : ''}>${v}</textarea>`;
  else if (f.type === 'file') input = html`<input name="${f.name}" type="file" accept="image/*">`;
  else if (f.type === 'checks') {   // a group of tick boxes: options are [id, label, groupName]; sends a list of ids
    const sel = (f.value || []).map(String), groups = [...new Set(f.options.map(o => o[2] || ''))];
    return html`<fieldset class="wide checks-set"><legend>${f.label}</legend>${f.hint ? html`<small>${f.hint}</small>` : ''}${groups.map(g => html`<div class="checks-group">${g ? html`<b>${g}</b>` : ''}<div class="dayboxes">${f.options.filter(o => (o[2] || '') === g).map(o =>
      html`<label class="check"><input type="checkbox" data-multi="${f.name}" value="${o[0]}" ${sel.includes(String(o[0])) ? new Safe('checked') : ''}> ${o[1]}</label>`)}</div></div>`)}</fieldset>`;
  }
  else if (f.type === 'checkbox') return html`<label class="check ${f.wide ? 'wide' : ''}"><input type="checkbox" name="${f.name}" ${v && v !== '0' ? new Safe('checked') : ''}> ${f.label}</label>`;
  else if (f.type === 'days') {
    const sel = String(v).split(',');
    return html`<fieldset class="wide"><legend>${f.label}</legend><div class="dayboxes">${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d, i) =>
      html`<label class="check"><input type="checkbox" data-day="${f.name}" value="${i}" ${sel.includes(String(i)) ? new Safe('checked') : ''}> ${d}</label>`)}</div></fieldset>`;
  } else input = html`<input name="${f.name}" type="${f.type || 'text'}" value="${v}" ${f.required ? new Safe('required') : ''} ${f.step ? new Safe(`step="${Number(f.step) || 'any'}"`) : ''} autocomplete="${f.auto || 'off'}">`;
  return html`<label class="${f.wide || f.type === 'textarea' ? 'wide' : ''}"><span>${f.label}${f.required ? ' *' : ''}</span>${input}${f.hint ? html`<small>${f.hint}</small>` : ''}</label>`;
}
function readForm(form) {
  const out = {};
  $$('input[name],select[name],textarea[name]', form).forEach(el => out[el.name] = el.type === 'checkbox' ? (el.checked ? '1' : '') : el.value);
  $$('[data-day]', form).forEach(el => { out[el.dataset.day] ??= []; if (el.checked) out[el.dataset.day].push(el.value); });
  for (const k in out) if (Array.isArray(out[k])) out[k] = out[k].join(',');
  $$('[data-multi]', form).forEach(el => { out[el.dataset.multi] ??= []; if (el.checked) out[el.dataset.multi].push(+el.value); });   // lists stay lists
  return out;
}
function openModal(title, content, cls = '') {
  const m = $('#modal'); m.className = cls;
  put(m, html`<header><h2>${title}</h2><button type="button" class="icon-btn" data-close aria-label="Close">✕</button></header>${content}`);
  on(m, '[data-close]', () => m.close());
  if (!m.open) m.showModal();
  return m;
}
function formModal(title, groups, saveLabel, onSave) {
  const m = openModal(title, html`<form>${groups.map(g => html`<h3>${g.title}</h3>${g.note ? html`<p class="notice">${g.note}</p>` : ''}<div class="grid2">${g.fields.map(field)}</div>`)}
    <p class="error" role="alert"></p><footer><button type="button" class="btn ghost" data-close>Cancel</button><button class="btn">${saveLabel}</button></footer></form>`);
  on(m, '[data-close]', () => m.close());
  $('form', m).onsubmit = async e => {
    e.preventDefault(); const btn = $('footer .btn:not(.ghost)', m); btn.disabled = true;
    try { await onSave(readForm(e.target)); m.close(); } catch (err) { $('.error', m).textContent = err.message; }
    btn.disabled = false;
  };
}
// Ask before deleting, then reload the page
async function confirmDo(question, action, body, done = 'Deleted') {
  if (!confirm(question)) return;
  await attempt(async () => { await api(action, {}, body); toast(done); route(); });
}

// If images/logo_nurkidz.jpg is not uploaded yet, show the old icon instead of a broken picture
addEventListener('error', e => {
  const t = e.target;
  if (t && t.tagName === 'IMG' && t.dataset.logo !== undefined && !t.dataset.fallback) { t.dataset.fallback = '1'; t.src = 'icons/icon-192.png'; }
}, true);

// Make a photo small (max 1600 px) before sending it, so phone photos upload quickly
function shrinkImage(file, max = 1600) {
  return new Promise((ok, no) => {
    const bad = () => no(new Error('This picture cannot be read. Please choose a JPG or PNG image.'));
    const img = new Image(), reader = new FileReader();
    reader.onerror = bad; img.onerror = bad;
    reader.onload = () => { img.src = reader.result; };
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.width, img.height)), c = document.createElement('canvas');
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
      ok(c.toDataURL('image/jpeg', .82));
    };
    reader.readAsDataURL(file);
  });
}
