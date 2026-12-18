// ===== DASHBOARD PAGE =====
const D = { exitTab: 'pending', leaveTab: 'day', leaveDate: null, teamTab: 'in', search: '', period: 'week', graphDate: null, home: null };

pages.dashboard = async root => {
  D.leaveDate ??= today(); D.graphDate ??= today();
  const [home, cfg] = await Promise.all([api('home'), api('settings')]);
  D.home = home; D.loaded = Date.now();
  const hr = +new Intl.DateTimeFormat('en-GB', { timeZone: MY, hour: 'numeric', hour12: false }).format(serverNow());
  put(root, html`
    <div class="welcome"><div><p class="eyebrow">${fmt(today(), { weekday: 'long', day: 'numeric', month: 'long' })}</p><h2>${hr < 12 ? 'Good morning' : hr < 18 ? 'Good afternoon' : 'Good evening'}, ${S.user.full_name.split(' ')[0]}</h2></div>
      <div class="actions">${S.user.can_apply_leave ? html`<a class="btn ghost" href="#timeoff" id="qLeave">${ico('timeoff', 17)} Apply leave</a>` : ''}<a class="btn ghost" href="#payroll">${ico('file', 17)} My payslip</a></div></div>
    <div id="alerts"></div>
    <div class="dash">
      <div class="main-col">
        <section class="card hero" id="clockCard"></section>
        <section class="card" id="leaveCard"></section>
      </div>
      <aside class="card team" id="teamCard"></aside>
    </div>
    <section class="card" id="exitCard"></section>
    <div id="graphs"></div>
    <section class="card">
      <div class="card-head"><h2>${cfg.organization.name} locations</h2><a href="#locations">Manage locations</a></div>
      <div class="maps">${cfg.branches.map(b => html`<figure>${mapFrame(b.map_query, b.name)}<figcaption><strong>${b.name}</strong><span>${b.address}</span></figcaption></figure>`)}</div>
    </section>`);
  setBadges(home.badges); drawAlerts(); drawClock(); drawTeam();
  await Promise.all([drawLeaves(), drawExit(), drawGraphs()]);
  if (root.isConnected) timers.push(setInterval(tick, 1000));   // the clock only; the page no longer reloads its data by itself
};

// Banner: things waiting for this person to approve
function drawAlerts() {
  const b = S.badges || {}, box = $('#alerts'); if (!box) return;
  const parts = [];
  if (b.leave) parts.push(html`<a href="#timeoff" data-go="approvals">${b.leave} leave request${b.leave > 1 ? 's' : ''}</a>`);
  if (b.exit) parts.push(html`<a href="#exitpass" data-go="exit">${b.exit} exit permission${b.exit > 1 ? 's' : ''}</a>`);
  put(box, parts.length ? html`<p class="notice">Waiting for your approval: ${parts.map((p, i) => html`${i ? ' and ' : ''}${p}`)}.</p>` : '');
  on(box, '[data-go]', a => { if (a.dataset.go === 'approvals') O.tab = 'approvals'; else X.tab = 'pending'; });
}

// Update team list and status (only when called, e.g. after coming back to the page after a while; no automatic timer)
async function refreshHome() {
  if (document.hidden) return;
  try {
    const h = await api('home'); const changed = h.state !== D.home.state; D.home = h; D.loaded = Date.now();
    setBadges(h.badges); drawAlerts();
    if (changed) drawClock(); else drawRibbon();
    drawTeamList();
  } catch { /* try again next time */ }
}

// ----- Clock in / break / clock out -----
function drawClock() {
  const h = D.home, card = $('#clockCard'); if (!card) return;
  const label = { out: 'You are clocked out', in: `Working since ${clockOf(h.since)}`, break: `On break since ${clockOf(h.since)}` }[h.state];
  const opts = (name, text, list) => html`<label><span>${text}</span><select id="${name}"><option value="">Not selected</option>${list.map(x => html`<option value="${x.id}">${x.name}</option>`)}</select></label>`;
  put(card, html`
    <div class="clockface">
      <p class="date" id="liveDate"></p>
      <p class="time"><span id="liveTime">--:--:--</span></p>
      <p class="zone">Malaysia time, GMT+8${h.holiday ? html` ${badge('Holiday: ' + h.holiday, 'holiday')}` : ''}</p>
    </div>
    <div class="clock-actions">
      <p class="status ${h.state}"><i></i>${label}</p>
      ${h.state === 'out' ? html`<div class="pickers">${opts('actPick', 'Activity', h.activities)}${opts('projPick', 'Project', h.projects)}</div>
        <button class="punch in" data-clock="in">Clock in</button>` : ''}
      ${h.state === 'in' ? html`<div class="btn-row"><button class="punch break" data-clock="break_start">Start break</button><button class="punch out" data-clock="out">Clock out</button></div>` : ''}
      ${h.state === 'break' ? html`<div class="btn-row"><button class="punch in" data-clock="break_end">End break</button><button class="punch out" data-clock="out">Clock out</button></div>` : ''}
    </div>
    ${h.geo && h.geo.required ? html`<p class="geo-note">Clocking works only at: ${h.geo.sites.join(' or ')}. Allow Location when your phone asks.</p>` : ''}
    <div class="today" id="ribbon"></div>`);
  on(card, '[data-clock]', async btn => {
    btn.disabled = true; const label = btn.textContent;
    await attempt(async () => {
      const where = D.home.geo && D.home.geo.required ? await getWhere(btn) : {};   // location is asked only when the company turned the check on
      D.home = await api('clock', {}, { type: btn.dataset.clock, activity_id: $('#actPick')?.value, project_id: $('#projPick')?.value, ...where });
      D.loaded = Date.now(); drawClock(); drawTeamList(); drawGraphs();
      toast({ in: 'Clocked in', break_start: 'Break started', break_end: 'Break ended', out: 'Clocked out' }[btn.dataset.clock]);
    });
    btn.disabled = false; btn.textContent = label;
  });
  tick(); drawRibbon();
}

// Ask the phone / computer where it is. Takes the best of a few readings (up to ~12 seconds) so indoor clocking is fair.
function getWhere(btn) {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error('This browser cannot share its location. Please use Chrome or Safari on your phone.'));
    if (!window.isSecureContext) return reject(new Error('Location only works on the secure (https) website address.'));
    btn.textContent = 'Checking location...';
    let best = null, done = false, id;
    const finish = () => { if (done) return; done = true; navigator.geolocation.clearWatch(id); clearTimeout(timer);
      best ? resolve({ lat: best.latitude, lng: best.longitude, accuracy: best.accuracy }) : reject(new Error('We could not get your location. Switch on GPS, allow Location for this website, then try again.')); };
    const timer = setTimeout(finish, 12000);
    id = navigator.geolocation.watchPosition(p => { if (!best || p.coords.accuracy < best.accuracy) best = p.coords; if (best.accuracy <= 40) finish(); },
      e => { if (done) return; if (best) return finish(); done = true; navigator.geolocation.clearWatch(id); clearTimeout(timer);
        reject(new Error(e.code === 1 ? 'Location is blocked. Tap the lock icon next to the website address, set Location to Allow, then try again.' : 'We could not get your location. Switch on GPS and try again.')); },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 12000 });
  });
}

// Live clock
function tick() {
  const el = $('#liveTime'); if (!el) return;
  const now = serverNow();
  el.textContent = new Intl.DateTimeFormat('en-GB', { timeZone: MY, hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).format(now);
  $('#liveDate').textContent = new Intl.DateTimeFormat(NKI18N.lang === 'ms' ? 'ms-MY' : 'en-GB', { timeZone: MY, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(now);
  const extra = Math.floor((Date.now() - D.loaded) / 1000), h = D.home;
  if ($('#sumWork')) { $('#sumWork').textContent = hm(h.today.worked + (h.state === 'in' ? extra : 0)); $('#sumBreak').textContent = hm(h.today.break + (h.state === 'break' ? extra : 0)); }
}

// 24-hour bar showing today's work and breaks
function drawRibbon() {
  const h = D.home;
  const mins = at => Number(at.slice(11, 13)) * 60 + Number(at.slice(14, 16));
  const nowM = mins(new Date(serverNow().getTime() + 8 * 3600e3).toISOString().replace('T', ' '));
  const segs = []; let from = h.state !== 'out' && h.since.slice(0, 10) < today() ? 0 : null;
  let kind = h.state === 'break' ? 'break' : 'work';
  for (const e of h.events) {
    if (from !== null) segs.push([from, mins(e.at), kind]);
    from = e.type === 'out' ? null : mins(e.at); kind = e.type === 'break_start' ? 'break' : 'work';
  }
  if (from !== null && h.state !== 'out') segs.push([from, nowM, kind]);
  put($('#ribbon'), html`
    <div class="ribbon" role="img" aria-label="Today's timeline">${segs.map(([a, b, k]) => html`<i class="${k}" style="left:${a / 14.4}%;width:${Math.max(.3, (b - a) / 14.4)}%"></i>`)}<b style="left:${nowM / 14.4}%"></b></div>
    <div class="ribbon-scale"><span>00:00</span><span>06:00</span><span>12:00</span><span>18:00</span><span>24:00</span></div>
    <dl class="sums"><div><dt><i class="dot work"></i>Worked today</dt><dd id="sumWork">${hm(h.today.worked)}</dd></div><div><dt><i class="dot break"></i>Break today</dt><dd id="sumBreak">${hm(h.today.break)}</dd></div></dl>`);
}

// ----- Right column: In / Out / Break -----
function drawTeam() {
  put($('#teamCard'), html`
    <div class="card-head"><h2>Who's in</h2>${csvBtn('status')}</div>
    <div id="teamTabs"></div>
    <input type="search" id="teamSearch" placeholder="Search member" aria-label="Search member" value="${D.search}">
    <ul class="people" id="teamList"></ul>`);
  $('#teamSearch').oninput = e => { D.search = e.target.value; drawTeamList(); };
  drawTeamList();
}
function drawTeamList() {
  if (!$('#teamList')) return;
  const team = D.home.team, count = s => team.filter(t => t.state === s).length;
  put($('#teamTabs'), tabs('team', ['in', 'out', 'break'].map(k => [k, html`<span class="count ${k}">${count(k)}</span> ${{ in: 'In', out: 'Out', break: 'Break' }[k]}`]), D.teamTab));
  bindTabs($('#teamCard'), 'team', t => { D.teamTab = t; drawTeamList(); });
  const q = D.search.trim().toLowerCase();
  // While searching, look through everyone; otherwise show the chosen tab
  const list = team.filter(t => q ? t.name.toLowerCase().includes(q) : t.state === D.teamTab);
  put($('#teamList'), list.length ? list.map(t => html`<li>${avatar(t.name, t.id)}<div><strong>${t.name}</strong><span>${[t.position, t.branch].filter(Boolean).join(', ') || 'Member'}</span>${seenText(t.id)}</div>
    <div class="right">${badge({ in: 'In', out: 'Out', break: 'Break' }[t.state], t.state)}${t.state !== 'out' ? html`<span>${clockOf(t.since)}</span>` : ''}</div></li>`)
    : html`<li class="empty">${q ? 'No member found.' : 'No one in this list now.'}</li>`);
}

// ----- Day / Week / Month leave tabs -----
function periodRange(mode, d) {
  if (mode === 'day') return [d, d];
  if (mode === 'week') return [weekStart(d), addDays(weekStart(d), 6)];
  return monthRange(d);
}
const step = (mode, d, n) => mode === 'month' ? addMonths(d, n) : addDays(d, n * (mode === 'week' ? 7 : 1));
const periodTitle = (mode, d) => mode === 'month' ? fmt(d, { month: 'long', year: 'numeric' }) : mode === 'day' ? fmt(d, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }) : span(...periodRange(mode, d));
const pager = (title) => html`<div class="pager"><button class="icon-btn" data-nav="-1" aria-label="Previous">‹</button><strong>${title}</strong><button class="icon-btn" data-nav="1" aria-label="Next">›</button><button class="btn ghost small" data-nav="0">Today</button></div>`;

async function drawLeaves() {
  const card = $('#leaveCard'); if (!card) return;
  const mode = D.leaveTab, [from, to] = periodRange(mode, D.leaveDate);
  const data = await api('leave_feed', { from, to });
  if (!card.isConnected || mode !== D.leaveTab || from !== periodRange(D.leaveTab, D.leaveDate)[0]) return;
  const items = [
    ...data.holidays.map(h => ({ date: h.date, row: html`<tr class="is-holiday"><td>${fmt(h.date)}</td><td>Everyone</td><td>${badge('Holiday', 'holiday')} ${h.name}</td><td>1 day</td></tr>` })),
    ...data.leaves.map(l => ({ date: l.start_date, row: html`<tr><td>${span(l.start_date, l.end_date)}</td><td>${l.name}</td>
      <td><strong>${l.type}</strong> ${badge(l.status)}${l.status === 'pending' ? leaveSteps(l) : ''}${l.reason ? html`<small>${l.reason}</small>` : ''}</td><td>${Number(l.days)} day${l.days > 1 ? 's' : ''}${l.half_day ? ' (half)' : ''}</td></tr>` }))
  ].sort((a, b) => a.date.localeCompare(b.date));
  put(card, html`
    <div class="card-head">${tabs('leave', [['day', 'Day'], ['week', 'Week'], ['month', 'Month']], mode)}
      <div class="actions">${S.user.can_apply_leave ? html`<button class="btn small" id="applyBtn">${isAdmin() ? 'Add leave' : 'Apply leave'}</button>` : ''}${csvBtn('leaves', { from, to })}</div></div>
    ${pager(periodTitle(mode, D.leaveDate))}
    ${table(['Date', 'Name', 'Leave details', 'Duration'], items.map(i => i.row), 'No leave or holiday in this period.')}`);
  bindTabs(card, 'leave', t => { D.leaveTab = t; attempt(drawLeaves); });
  on(card, '[data-nav]', b => { const n = +b.dataset.nav; D.leaveDate = n ? step(D.leaveTab, D.leaveDate, n) : today(); attempt(drawLeaves); });
  if ($('#applyBtn')) $('#applyBtn').onclick = () => leaveForm(D.leaveDate);
}

// ----- Graphs: tracked hours, activities, projects -----
async function drawGraphs() {
  const box = $('#graphs'); if (!box) return;
  const mode = D.period, [from, to] = periodRange(mode, D.graphDate);
  const g = await api('graphs', { from, to });
  if (!box.isConnected || mode !== D.period) return;
  const sum = k => g.daily.reduce((a, d) => a + d[k], 0);
  const max = Math.max(3600, ...g.daily.map(d => d.worked + d.break + d.overtime));
  const topHours = Math.ceil(max / 3600 / 4) * 4, top = topHours * 3600;
  const hbars = list => !list.length ? empty('No tracked hours in this period.') : html`<ul class="hbars">${list.map(x => html`<li><div><span>${x.name}</span><strong>${hm(x.seconds)}</strong></div><div class="track"><i style="width:${list[0].seconds ? x.seconds / list[0].seconds * 100 : 0}%"></i></div></li>`)}</ul>`;
  put(box, html`
    <section class="card">
      <div class="card-head"><div><h2>Tracked hours</h2><p class="sub">Whole team</p></div>
        <div class="actions">${tabs('period', [['week', 'Week'], ['month', 'Month']], mode)}${csvBtn('tracked', { from, to })}</div></div>
      ${pager(periodTitle(mode, D.graphDate))}
      <div class="legend"><span><i class="dot work"></i>Worked <strong>${hm(sum('worked'))}</strong></span><span><i class="dot break"></i>Breaks <strong>${hm(sum('break'))}</strong></span><span><i class="dot ot"></i>Overtime <strong>${hm(sum('overtime'))}</strong></span></div>
      <div class="chart">
        <div class="yaxis">${[4, 3, 2, 1, 0].map(i => html`<span>${topHours / 4 * i}h</span>`)}</div>
        <div class="bars ${mode}">${g.daily.map(d => {
          const tip = `${fmt(d.date)}${d.holiday ? ' (' + d.holiday + ')' : ''}: worked ${hm(d.worked)}, break ${hm(d.break)}, overtime ${hm(d.overtime)}`;
          return html`<button type="button" class="bar ${d.holiday ? 'hol' : ''}" title="${tip}" aria-label="${tip}" data-tip="${tip}">
            <span class="stack">${['overtime', 'break', 'worked'].map(k => d[k] ? html`<i class="${k}" style="height:${d[k] / top * 100}%"></i>` : '')}</span>
            <small>${mode === 'week' ? fmt(d.date, { weekday: 'short' }) : +d.date.slice(8)}</small></button>`; })}</div>
      </div>
      <p class="tip" id="barTip">Select a bar to see the details. Overtime means hours above the work schedule.</p>
    </section>
    <div class="two">
      <section class="card"><div class="card-head"><h2>Activities</h2>${csvBtn('activities', { from, to })}</div>${hbars(g.activities)}</section>
      <section class="card"><div class="card-head"><h2>Projects</h2>${csvBtn('projects', { from, to })}</div>${hbars(g.projects)}</section>
    </div>`);
  bindTabs(box, 'period', t => { D.period = t; attempt(drawGraphs); });
  on(box, '[data-nav]', b => { const n = +b.dataset.nav; D.graphDate = n ? step(D.period, D.graphDate, n) : today(); attempt(drawGraphs); });
  on(box, '[data-tip]', b => $('#barTip').textContent = b.dataset.tip);
}

// Coming back to the page after a while (phone unlocked, tab reopened): refresh once. Nothing runs on a timer.
document.addEventListener('visibilitychange', () => { if (!document.hidden && D.loaded && Date.now() - D.loaded > 120000 && $('#clockCard')) refreshHome(); });
