// ===== LOGIN, MENU AND PAGE SWITCHING =====
const MENU = [
  ['Main', [['dashboard', 'Dashboard'], ['timesheets', 'Timesheets and approvals'], ['timeoff', 'Leave'], ['exitpass', 'Exit permission'], ['portal', 'Portal'], ['payroll', 'Payroll and payslips']]],
  ['Settings', [['people', 'People'], ['schedules', 'Work schedules'], ['holidays', 'Leave and holidays'], ['locations', 'Locations'], ['work', 'Activities and projects'], ['organization', 'Organization'], ['pages', 'Manage pages'], ['notifications', 'Email notifications'], ['system', 'System settings']]],
];
S.customPages = [];
// The menu: fixed pages plus the pages that admin added (they appear under "Main" with their own picture)
const menuGroups = () => MENU.map(([g, items]) => [g, g === 'Main' ? [...items, ...S.customPages.map(p => ['page-' + p.id, p.title, p.icon])] : items]);
const ADMIN_ONLY_PAGES = ['system', 'notifications', 'pages'];
const BADGE_PAGES = ['timeoff', 'exitpass'];   // menu items that show a "waiting for you" number
const titleOf = key => menuGroups().flatMap(g => g[1]).find(x => x[0] === key)?.[1] || 'Page';
// Put your logo file at website/public/images/logo_nurkidz.jpg
const logo = html`<img class="logo" src="images/logo_nurkidz.jpg" alt="Nurkidz logo" data-logo="1">`;
S.app = { name: 'Nurkidz Attendance', exit_form_url: '' };
S.badges = {};

// Numbers beside "Leave" and "Exit permission", and on the bell: things waiting for this person to approve
function setBadges(b) {
  S.badges = b || {};
  const n = { timeoff: S.badges.leave || 0, exitpass: S.badges.exit || 0 };
  $$('[data-badge]').forEach(el => { const c = n[el.dataset.badge] || 0; el.textContent = c > 0 ? c : ''; });
  const total = n.timeoff + n.exitpass, bell = $('#bell');
  if (bell) { $('.bell-dot', bell).textContent = total > 99 ? '99+' : total; bell.classList.toggle('has', total > 0); bell.setAttribute('aria-label', total ? `${total} waiting for your approval` : 'Nothing waiting for your approval'); }
}
const refreshBadges = () => api('session').then(s => { if (s.user) setBadges(s.badges); }).catch(() => {});

async function start() {
  clearPage();
  try {
    const s = await api('session');
    S.csrf = s.csrf; S.offset = s.server_time * 1000 - Date.now(); S.user = s.user;
    S.app = s.app || S.app; S.badges = s.badges || {}; S.customPages = s.custom_pages || []; document.title = S.app.name;
    if (s.needs_setup) return authScreen('setup');
    if (!s.user) return authScreen('login');
    if (s.user.must_change_password) return authScreen('password');
    shell(); await refreshPresence(); startPresence(); route();
  } catch (e) {
    put($('#root'), html`<div class="auth single"><div class="auth-card"><h1>Cannot open</h1><p>${e.message}</p><button class="btn" id="retry">Try again</button></div></div>`);
    $('#retry').onclick = start;
  }
}
function clearPage() { timers.forEach(clearInterval); timers = []; if ($('#modal').open) $('#modal').close(); }

// ----- Login, first-time setup and change password -----
function authScreen(mode) {
  const pw = (name, label, auto) => ({ name, label, type: 'password', required: true, auto, wide: true });
  const screens = {
    login: ['Welcome back', 'Log in with the username and password from your admin.', 'Log in', 'login',
      [{ name: 'username', label: 'Username', required: true, auto: 'username', wide: true }, pw('password', 'Password', 'current-password')]],
    setup: ['Create the first admin', 'Enter the SETUP_CODE you saved in Vercel.', 'Create admin account', 'setup',
      [{ name: 'setup_code', label: 'Setup code', required: true, wide: true }, { name: 'full_name', label: 'Your full name', required: true, wide: true }, { name: 'username', label: 'Username', required: true, auto: 'username', wide: true }, { ...pw('password', 'Password', 'new-password'), hint: 'At least 8 characters with letters and numbers.' }]],
    password: ['Set your own password', 'Change the temporary password before you continue.', 'Save password', 'change_password',
      [pw('current_password', 'Temporary password', 'current-password'), { ...pw('new_password', 'New password', 'new-password'), hint: 'At least 8 characters with letters and numbers.' }, pw('again', 'Type the new password again', 'new-password')]],
  };
  const [title, text, button, action, fields] = screens[mode];
  const perks = [['clock', 'Clock in and out', 'Track hours, breaks and overtime from any phone or computer.'],
                 ['send', 'Approvals by email', 'Leave and exit permission requests reach the right people instantly.'],
                 ['payroll', 'Payslips in one click', 'Print or save a clear monthly payslip for every team member.']];
  put($('#root'), html`<div class="auth">
    <aside class="auth-hero"><div class="auth-hero-in"><div class="auth-brand">${logo}<strong>${S.app.name}</strong></div>
      <h2>Everything your team needs, in one place.</h2><p>Attendance, leave, exit permission and payroll for Nurkidz, simple to use and easy to follow.</p>
      <ul>${perks.map(([i, t, d]) => html`<li><span>${ico(i, 20)}</span><div><strong>${t}</strong><small>${d}</small></div></li>`)}</ul></div></aside>
    <div class="auth-panel"><div class="auth-lang">${new Safe(NKI18N.switchHtml())}</div><div class="auth-card">${logo}<p class="brand">${S.app.name}</p><h1>${title}</h1><p class="auth-text">${text}</p>
    <form>${fields.map(field)}<p class="error" role="alert"></p><button class="btn block">${button}</button>
    ${mode === 'password' ? html`<button type="button" class="btn ghost block" id="out">Log out</button>` : ''}</form></div></div></div>`);
  $('#root form').onsubmit = async e => {
    e.preventDefault(); const v = readForm(e.target), btn = $('.btn.block', e.target); btn.disabled = true;
    try {
      if (v.again !== undefined && v.again !== v.new_password) throw new Error('The two new passwords are not the same');
      await api(action, {}, v); await start();
    } catch (err) { $('.error', e.target).textContent = err.message; btn.disabled = false; }
  };
  if ($('#out')) $('#out').onclick = logout;
}
async function logout() { await attempt(() => api('logout', {}, {})); S.user = null; location.hash = ''; start(); }

// ----- Layout: left menu, top bar -----
function shell() {
  const hour = +new Intl.DateTimeFormat('en-GB', { timeZone: MY, hour: 'numeric', hour12: false }).format(serverNow());
  put($('#root'), html`
    <header class="topbar"><button class="icon-btn" id="burger" aria-label="Open menu" aria-expanded="false" aria-controls="side"><span class="burger"></span></button>
      <span class="top-logo">${logo}</span>
      <div class="top-title"><h1 id="pageTitle"></h1><p id="pageDate">${fmt(today(), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</p></div>
      ${new Safe(NKI18N.switchHtml())}<button type="button" class="bell" id="bell" aria-label="Nothing waiting for your approval">${ico('bell', 21)}<span class="bell-dot"></span></button>
      <div class="me"><div><strong>${S.user.full_name}</strong>${badge(S.user.role, 'role-' + S.user.role)}</div>${avatar(S.user.full_name, S.user.id)}</div></header>
    <nav id="side" aria-label="Main menu">
      <div class="side-head">${logo}<strong>${S.app.name}</strong></div>
      <div class="side-scroll">${menuGroups().map(([g, items]) => html`<p>${g}</p>${items.filter(([k]) => isAdmin() || !ADMIN_ONLY_PAGES.includes(k)).map(([k, l, ic]) => html`<a href="#${k}" data-page="${k}">${ico(ic || k, 19)}<span class="lbl">${l}</span>${BADGE_PAGES.includes(k) ? html`<span class="count" data-badge="${k}"></span>` : ''}</a>`)}`)}</div>
      <div class="side-me"><div class="side-user">${avatar(S.user.full_name, S.user.id)}<div><strong>${S.user.full_name}</strong><small>${S.user.role === 'admin' ? 'Administrator' : S.user.is_hr ? 'HR' : S.user.is_supervisor ? 'Supervisor' : S.user.role === 'staff' ? 'Staff' : 'User'}</small></div></div>
        <div class="side-actions"><button type="button" id="myPass">${ico('key', 17)}<span>Password</span></button><button type="button" id="logout">${ico('logout', 17)}<span>Log out</span></button></div></div></nav>
    <div id="shade"></div>
    <main id="page"></main>`);
  const menu = open => { document.body.classList.toggle('menu-open', open); $('#burger').setAttribute('aria-expanded', open); };
  $('#burger').onclick = () => {
    if (matchMedia('(min-width: 1100px)').matches) document.body.classList.toggle('menu-hidden');
    else menu(!document.body.classList.contains('menu-open'));
  };
  setBadges(S.badges);
  $('#bell').onclick = () => {
    const b = S.badges || {};
    if (b.leave) location.hash = '#timeoff/approvals'; else if (b.exit) location.hash = '#exitpass/pending'; else toast('You are all caught up. Nothing is waiting for your approval.');
  };
  $('#shade').onclick = () => menu(false);
  $$('#side a').forEach(a => a.addEventListener('click', () => menu(false)));
  document.onkeydown = e => { if (e.key === 'Escape') menu(false); };
  $('#logout').onclick = () => { menu(false); logout(); };
  $('#myPass').onclick = () => { menu(false); formModal('My password', [{ title: 'Change password', fields: [
    { name: 'current_password', label: 'Current password', type: 'password', required: true, wide: true },
    { name: 'new_password', label: 'New password', type: 'password', required: true, wide: true, hint: 'At least 8 characters with letters and numbers.' }] }], 'Save password',
    async v => { const s = await api('change_password', {}, v); S.csrf = s.csrf; toast('Password changed'); }); };
}

let drawing = 0, lastPage = '';
async function route() {
  if (!S.user || !$('#page')) return;
  // Links in emails look like #timeoff/approvals or #exitpass/pending: open that tab, then tidy the address
  const [hashKey, hashTab] = location.hash.slice(1).split('/');
  const isCustom = /^page-\d+$/.test(hashKey) && S.customPages.some(p => 'page-' + p.id === hashKey);
  const key = (pages[hashKey] || isCustom) && (isAdmin() || !ADMIN_ONLY_PAGES.includes(hashKey)) ? hashKey : 'dashboard';
  if (hashTab) {
    if (key === 'timeoff') O.tab = hashTab;
    if (key === 'exitpass' && ['pending', 'approved', 'rejected', 'all'].includes(hashTab)) X.tab = hashTab;
    history.replaceState(null, '', '#' + key);
  }
  const turn = ++drawing, keepScroll = key === lastPage ? scrollY : 0; lastPage = key;
  timers.forEach(clearInterval); timers = [];
  $('#pageTitle').textContent = titleOf(key);
  $$('#side a').forEach(a => a.classList.toggle('on', a.dataset.page === key));
  // Start with a clean page (keeps the height so the screen does not jump)
  const old = $('#page'), fresh = document.createElement('main');
  fresh.id = 'page';
  if (keepScroll) fresh.style.minHeight = old.offsetHeight + 'px';
  old.replaceWith(fresh);
  try { await (isCustom ? drawCustomPage(fresh, +key.slice(5)) : pages[key](fresh)); }
  catch (e) { if (turn === drawing) put(fresh, html`<section class="card"><h2>This page could not load</h2><p>${e.message}</p></section>`); }
  if (turn !== drawing) return;
  scrollTo(0, keepScroll);
  fresh.style.minHeight = '';
  refreshBadges();
}
addEventListener('hashchange', () => { if ($('#modal').open) $('#modal').close(); route(); });

// Lets phones "Add to Home Screen" (needs HTTPS)
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
start();
