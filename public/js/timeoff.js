// ===== LEAVE PAGE =====
// A leave request needs TWO approvals: the supervisor and HR. It is approved only when both have approved.
const O = { tab: 'calendar', month: null, year: null, search: '' };

// The two ticks: Supervisor and HR
const STEP_ICON = { approved: '✓', rejected: '✕', pending: '…' };
const stepBadge = (label, status, by) => html`<span class="step ${status}" title="${label}: ${status}${by ? ' by ' + by : ''}"><i>${STEP_ICON[status] || '…'}</i>${label}</span>`;
const leaveSteps = l => html`<div class="steps">${stepBadge('Supervisor', l.sup_status, l.sup_by_name)}${stepBadge('HR', l.hr_status, l.hr_by_name)}</div>`;
const leaveNotes = l => [l.sup_note && `Supervisor: ${l.sup_note}`, l.hr_note && `HR: ${l.hr_note}`].filter(Boolean).map(t => html`<small>${t}</small>`);

// Form to apply or add leave
async function leaveForm(date = today()) {
  await attempt(async () => {
    const o = await api('leave_options');
    const note = isAdmin() ? 'Leave added by admin is approved straight away.'
      : o.supervisor ? `Your request goes to your supervisor (${o.supervisor}) and to HR. It is approved only when both approve.`
      : 'You do not have a supervisor yet. Please ask admin to set one, because leave needs both supervisor and HR approval.';
    formModal(isAdmin() ? 'Add leave' : 'Apply for leave', [{ title: 'Leave details', note, fields: [
      ...(isAdmin() ? [{ name: 'user_id', label: 'Member', type: 'select', value: S.user.id, options: o.members.map(m => [m.id, m.full_name]), wide: true }] : []),
      { name: 'leave_type_id', label: 'Leave type', type: 'select', options: o.types.map(t => [t.id, t.name]), wide: true },
      { name: 'start_date', label: 'From', type: 'date', value: date, required: true },
      { name: 'end_date', label: 'To', type: 'date', value: date, required: true },
      { name: 'half_day', label: 'Half day only', type: 'checkbox' },
      { name: 'reason', label: 'Details or reason', type: 'textarea', hint: 'Only you, your supervisor, HR and admin can read this.' }] }],
      isAdmin() ? 'Add leave' : 'Send request', async v => {
        await api('leave_add', {}, v); toast(isAdmin() ? 'Leave added' : 'Request sent. It needs approval from your supervisor and HR.'); route();
      });
  });
}

// Admin: correct any leave record
async function leaveEditForm(r) {
  await attempt(async () => {
    const o = await api('leave_options');
    formModal('Edit leave', [{ title: r.name, fields: [
      { name: 'leave_type_id', label: 'Leave type', type: 'select', value: r.leave_type_id, options: o.types.map(t => [t.id, t.name]), wide: true },
      { name: 'start_date', label: 'From', type: 'date', value: r.start_date, required: true },
      { name: 'end_date', label: 'To', type: 'date', value: r.end_date, required: true },
      { name: 'half_day', label: 'Half day only', type: 'checkbox', value: +r.half_day },
      { name: 'reason', label: 'Details or reason', type: 'textarea', value: r.reason },
      { name: 'reset', label: 'Send back for approval (clears the supervisor and HR approvals)', type: 'checkbox', wide: true }] }],
      'Save changes', async v => { await api('leave_edit', {}, { ...v, id: r.id }); toast('Leave updated'); route(); });
  });
}

// Approve / reject buttons: only the steps this person is allowed to decide are shown
const decideButtons = l => !(l.can_sup || l.can_hr) ? '' : html`<div class="decide">
  ${[['supervisor', 'Supervisor', l.can_sup], ['hr', 'HR', l.can_hr]].filter(x => x[2]).map(([stage, label]) => html`<div class="btn-row"><span class="lbl">${label}</span>
    <button class="btn small" data-decide="approved" data-stage="${stage}" data-id="${l.id}">Approve</button>
    <button class="btn danger small" data-decide="rejected" data-stage="${stage}" data-id="${l.id}">Reject</button></div>`)}</div>`;
function bindDecide(root) {
  on(root, '[data-decide]', b => attempt(async () => {
    let note = '';
    if (b.dataset.decide === 'rejected') { note = prompt('Why is it rejected? (optional)'); if (note === null) return; }
    await api('leave_decide', {}, { id: +b.dataset.id, stage: b.dataset.stage, status: b.dataset.decide, note });
    toast(b.dataset.decide === 'approved' ? 'Approved' : 'Rejected'); route();
  }));
}

pages.timeoff = async root => {
  O.month ??= today().slice(0, 7) + '-01'; O.year ??= +today().slice(0, 4);
  const u = S.user, waiting = S.badges?.leave || 0;
  const list = [['calendar', 'Calendar']];
  if (u.can_apply_leave) list.push(['mine', 'My requests']);
  if (u.is_approver) list.push(['approvals', html`Approvals${waiting ? html` <span class="count pending">${waiting}</span>` : ''}`]);
  if (isAdmin() || u.is_hr) list.push(['overview', 'Overview'], ['balances', 'Leave balances']);
  if (!list.some(x => x[0] === O.tab)) O.tab = 'calendar';
  put(root, html`
    <div class="page-bar">${list.length > 1 ? tabs('off', list, O.tab) : html`<span></span>`}
      ${u.can_apply_leave ? html`<button class="btn" id="applyBtn">${isAdmin() ? 'Add leave' : 'Apply leave'}</button>` : ''}</div>
    <section class="card" id="offBody"></section>`);
  bindTabs(root, 'off', t => { O.tab = t; route(); });
  if ($('#applyBtn')) $('#applyBtn').onclick = () => leaveForm();
  await ({ calendar: drawCalendar, mine: drawMine, approvals: drawLeaveApprovals, overview: drawOverview, balances: drawBalances }[O.tab])($('#offBody'));
};

// ----- Calendar: names appear inside each date box -----
async function drawCalendar(box) {
  const [first, last] = monthRange(O.month), from = weekStart(first), to = addDays(weekStart(last), 6);
  const data = await api('calendar', { from, to });
  const days = []; for (let d = from; d <= to; d = addDays(d, 1)) days.push(d);
  const onDay = d => data.leaves.filter(l => l.start_date <= d && l.end_date >= d);
  const hol = d => data.holidays.find(h => h.date === d);
  put(box, html`<div class="card-head">${pager(fmt(first, { month: 'long', year: 'numeric' }))}${csvBtn('leaves', { from: first, to: last })}</div>
    <div class="legend"><span><i class="dot work"></i>Approved leave</span><span><i class="dot pend"></i>Waiting for approval</span><span><i class="dot ot"></i>Holiday</span></div>
    <div class="calendar">${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(d => html`<div class="dow">${d}</div>`)}
      ${days.map(d => { const list = onDay(d), h = hol(d);
        return html`<button type="button" class="day ${d.slice(0, 7) !== first.slice(0, 7) ? 'dim' : ''} ${d === today() ? 'now' : ''} ${h ? 'hol' : ''}" data-date="${d}" aria-label="${fmt(d)}, ${list.length} on leave${h ? ', ' + h.name : ''}">
          <span class="num">${+d.slice(8)}</span>${h ? html`<span class="chip holiday">${h.name}</span>` : ''}
          ${list.slice(0, 3).map(l => html`<span class="chip ${l.status}" title="${l.name}: ${l.type}">${l.name}</span>`)}${list.length > 3 ? html`<span class="more">+${list.length - 3} more</span>` : ''}</button>`; })}</div>`);
  on(box, '[data-nav]', b => { const n = +b.dataset.nav; O.month = n ? addMonths(O.month, n) : today().slice(0, 7) + '-01'; route(); });
  on(box, '.day', b => {
    const d = b.dataset.date, list = onDay(d), h = hol(d);
    const m = openModal(fmt(d, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }), html`
      ${h ? html`<p>${badge('Holiday', 'holiday')} ${h.name}</p>` : ''}
      ${table(['Name', 'Leave', 'Dates', 'Status'], list.map(l => html`<tr><td>${l.name}</td><td>${l.type}${l.half_day ? ' (half day)' : ''}${l.reason ? html`<small>${l.reason}</small>` : ''}</td><td>${span(l.start_date, l.end_date)}</td><td>${badge(l.status)}${l.status === 'pending' ? leaveSteps(l) : ''}</td></tr>`), 'No one is on leave.')}
      ${S.user.can_apply_leave ? html`<footer><button class="btn" id="dayApply">${isAdmin() ? 'Add leave' : 'Apply leave'}</button></footer>` : ''}`);
    if ($('#dayApply', m)) $('#dayApply', m).onclick = () => leaveForm(d);
  });
}

// ----- My requests: my own leave and where each approval is -----
async function drawMine(box) {
  const { requests } = await api('my_leave');
  put(box, html`<p class="note">Your leave needs approval from your supervisor and from HR. It stays "pending" until both have approved, and it is rejected if either one rejects.</p>
    ${table(['Leave', 'Dates', 'Days', 'Status', 'Approvals', ''], requests.map(r => html`<tr><td>${r.type}${r.half_day ? ' (half day)' : ''}${r.reason ? html`<small>${r.reason}</small>` : ''}</td>
      <td>${span(r.start_date, r.end_date)}</td><td>${Number(r.days)}</td><td>${badge(r.status)}</td><td>${leaveSteps(r)}${leaveNotes(r)}</td>
      <td>${r.status === 'pending' ? html`<button class="btn danger small" data-cancel="${r.id}">Cancel request</button>` : ''}</td></tr>`), 'You have not applied for leave yet.')}`);
  on(box, '[data-cancel]', b => confirmDo('Cancel this leave request?', 'leave_cancel', { id: +b.dataset.cancel }, 'Request cancelled'));
}

// ----- Approvals: supervisors see their team, HR and admin see everyone -----
async function drawLeaveApprovals(box) {
  const { requests } = await api('leave_approvals');
  const mine = requests.filter(r => r.can_sup || r.can_hr), others = requests.filter(r => !(r.can_sup || r.can_hr));
  const row = r => html`<tr><td>${r.name}<small>${r.position}</small></td><td>${r.type}${r.half_day ? ' (half day)' : ''}${r.reason ? html`<small>${r.reason}</small>` : ''}</td>
    <td>${span(r.start_date, r.end_date)}</td><td>${Number(r.days)}</td><td>${badge(r.status)}${leaveSteps(r)}${leaveNotes(r)}${r.status === 'pending' && !r.supervisor_name ? html`<small class="warn">No supervisor set for this person</small>` : ''}</td><td>${decideButtons(r)}</td></tr>`;
  const heads = ['Name', 'Leave', 'Dates', 'Days', 'Approvals', 'Decision'];
  put(box, html`<div class="stats">${[['Waiting for you', mine.length, 'pending'], ['Approved (90 days)', requests.filter(r => r.status === 'approved').length, 'approved'], ['Rejected (90 days)', requests.filter(r => r.status === 'rejected').length, 'rejected']]
      .map(([l, v, k]) => html`<div class="stat ${k}"><strong>${v}</strong><span>${l}</span></div>`)}</div>
    <h3>Waiting for your approval</h3>${table(heads, mine.map(row), 'Nothing is waiting for you.')}
    <h3>Other requests (waiting for someone else, or decided in the last 90 days)</h3>${table(heads, others.map(row), 'Nothing here yet.')}`);
  bindDecide(box);
}

const yearPager = () => pager(String(O.year));
function bindYear(box) { on(box, '.pager [data-nav]', b => { const n = +b.dataset.nav; O.year = n ? O.year + n : +today().slice(0, 4); route(); }); }

// ----- Overview (admin and HR) -----
async function drawOverview(box) {
  const { requests } = await api('leave_overview', { year: O.year });
  const t = today();
  const stats = [['Waiting approval', requests.filter(r => r.status === 'pending').length, 'pending'],
    ['On leave today', requests.filter(r => r.status === 'approved' && r.start_date <= t && r.end_date >= t).length, 'break'],
    ['Coming up', requests.filter(r => r.status === 'approved' && r.start_date > t).length, 'approved'],
    ['Approved days this year', requests.filter(r => r.status === 'approved').reduce((a, r) => a + Number(r.days), 0), 'in']];
  put(box, html`<div class="card-head">${yearPager()}${csvBtn('leaves', { from: `${O.year}-01-01`, to: `${O.year}-12-31` })}</div>
    <div class="stats">${stats.map(([l, v, k]) => html`<div class="stat ${k}"><strong>${v}</strong><span>${l}</span></div>`)}</div>
    <input type="search" id="reqSearch" placeholder="Search member" aria-label="Search member" value="${O.search}"><div id="reqTable"></div>`);
  const fill = () => {
    const rank = r => r.status === 'pending' ? 0 : 1;
    const list = requests.filter(r => r.name.toLowerCase().includes(O.search.toLowerCase())).sort((a, b) => rank(a) - rank(b) || b.start_date.localeCompare(a.start_date));
    put($('#reqTable'), table(['Name', 'Leave', 'Date', 'Days', 'Status', 'Action'], list.map(r => html`<tr><td>${r.name}</td><td>${r.type}${r.reason ? html`<small>${r.reason}</small>` : ''}</td><td>${span(r.start_date, r.end_date)}</td><td>${Number(r.days)}</td>
      <td>${badge(r.status)}${leaveSteps(r)}${leaveNotes(r)}</td>
      <td><div class="btn-row">${decideButtons(r)}${isAdmin() ? html`<button class="btn ghost small" data-edit="${r.id}">Edit</button><button class="btn ghost small" data-del="${r.id}">Delete</button>` : ''}</div></td></tr>`), 'No leave requests in this year.'));
    bindDecide($('#reqTable'));
    on($('#reqTable'), '[data-edit]', b => leaveEditForm(requests.find(r => r.id == b.dataset.edit)));
    on($('#reqTable'), '[data-del]', b => confirmDo('Delete this leave record?', 'leave_delete', { id: +b.dataset.del }));
  };
  $('#reqSearch').oninput = e => { O.search = e.target.value; fill(); };
  fill(); bindYear(box);
}

// ----- Leave balances (admin and HR can look, admin can change) -----
async function drawBalances(box) {
  const b = await api('balances', { year: O.year });
  const short = n => n.replace(/ \(.*\)/, '');
  put(box, html`<div class="card-head">${yearPager()}${csvBtn('balances', { year: O.year })}</div>
    <p class="note">Each box shows days left out of the yearly allowance.${isAdmin() ? " Select a box to change one member's allowance." : ''} Waiting requests are already reserved.</p>
    ${table(['Member', ...b.types.map(t => short(t.name))], b.members.map(m => html`<tr><td>${m.name}</td>${b.types.map(t => { const x = m.balances[t.id];
      return html`<td><button class="cell bal" data-u="${m.id}" data-t="${t.id}" data-n="${m.name}" data-tn="${t.name}" data-e="${x.entitled}">
        ${t.limited == 1 ? html`<strong>${x.left}</strong> / ${x.entitled}` : html`<strong>${x.used}</strong> used`}<small>used ${x.used}, waiting ${x.pending}</small></button></td>`; })}</tr>`))}`);
  on(box, '.bal', el => { if (!isAdmin()) return; formModal('Change leave allowance', [{ title: `${el.dataset.n}, ${el.dataset.tn}`, fields: [
    { name: 'days', label: 'Days per year', type: 'number', step: .5, value: el.dataset.e, required: true, hint: 'This applies to every year for this member.' }] }],
    'Save allowance', async v => { await api('entitlement_save', {}, { user_id: +el.dataset.u, leave_type_id: +el.dataset.t, days: +v.days }); toast('Allowance saved'); route(); }); });
  bindYear(box);
}
