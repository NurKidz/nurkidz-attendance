// ===== TIMESHEETS AND APPROVALS PAGE =====
const T = { tab: 'sheet', week: null, search: '' };

pages.timesheets = async root => {
  T.week ??= weekStart(today());
  const w = await api('timesheet', { week: T.week });
  put(root, html`
    <section class="card">
      <div class="card-head">${tabs('ts', [['sheet', 'Timesheets'], ['approve', 'Approvals']], T.tab)}
        ${csvBtn(T.tab === 'sheet' ? 'timesheet' : 'approvals', { week: T.week })}</div>
      ${pager(span(w.start, w.end))}
      <div id="tsBody"></div>
    </section>`);
  bindTabs(root, 'ts', t => { T.tab = t; route(); });
  on(root, '.pager [data-nav]', b => { const n = +b.dataset.nav; T.week = n ? addDays(T.week, n * 7) : weekStart(today()); route(); });
  T.tab === 'sheet' ? drawSheet(w) : drawApprovals(w, w.pending_leave);
};

// Weekly table: S M T W T F S
function drawSheet(w) {
  const dates = [...Array(7)].map((_, i) => addDays(w.start, i));
  put($('#tsBody'), html`
    <input type="search" id="tsSearch" placeholder="Search member" aria-label="Search member" value="${T.search}">
    <div class="scroll"><table class="sheet"><thead><tr><th>Member</th>${dates.map((d, i) => html`<th class="${w.holidays[d] ? 'hol' : ''} ${d === today() ? 'now' : ''}" title="${fmt(d, { weekday: 'long', day: 'numeric', month: 'short' })}">
      <abbr>${'SMTWTFS'[i]}</abbr><small>${+d.slice(8)}</small></th>`)}<th>Total</th></tr></thead><tbody id="sheetRows"></tbody></table></div>
    ${dates.filter(d => w.holidays[d]).map(d => html`<p class="note">${badge('Holiday', 'holiday')} ${fmt(d)}: ${w.holidays[d]}</p>`)}
    <p class="note">Select a box to see clock records${isAdmin() ? ' or correct them' : ''}. <strong>!</strong> means a clock out is missing.</p>`);
  const fill = () => {
    const list = w.members.filter(m => m.name.toLowerCase().includes(T.search.toLowerCase()));
    put($('#sheetRows'), list.length ? list.map(m => html`<tr><th scope="row"><div class="who">${avatar(m.name, m.id)}<span>${m.name}<small>${m.position}</small></span></div></th>
      ${m.days.map(d => html`<td class="${w.holidays[d.date] ? 'hol' : ''}"><button class="cell ${d.total ? 'has' : ''}" data-user="${m.id}" data-name="${m.name}" data-date="${d.date}" aria-label="${m.name}, ${fmt(d.date)}">
        ${d.total || d.missing ? hm(d.total) : d.leave ? '' : '-'}${d.missing ? html` <b>!</b>` : ''}${d.leave ? html`<span class="leave-tag" title="${d.leave}">Leave</span>` : ''}</button></td>`)}
      <td><strong>${hm(m.total)}</strong></td></tr>`) : html`<tr><td colspan="9">No member found.</td></tr>`);
    on($('#sheetRows'), '.cell', b => attempt(() => dayDetail(+b.dataset.user, b.dataset.name, b.dataset.date)));
  };
  $('#tsSearch').oninput = e => { T.search = e.target.value; fill(); };
  fill();
}

// Pop-up with the clock records of one day
const TYPE_NAMES = { in: 'Clock in', break_start: 'Break start', break_end: 'Break end', out: 'Clock out' };
async function dayDetail(userId, name, date) {
  const { entries } = await api('day_entries', { user_id: userId, date });
  const cfg = await api('settings');
  const m = openModal(`${name}, ${fmt(date)}`, html`
    ${table(['Time', 'Record', 'Activity and project', ...(isAdmin() ? [''] : [])], entries.map(e => html`<tr><td>${clockOf(e.at)}</td><td>${TYPE_NAMES[e.type]}${e.added_by ? html`<small>Added by admin</small>` : ''}</td>
      <td>${[e.activity, e.project].filter(Boolean).join(', ') || '-'}</td>${isAdmin() ? html`<td><div class="btn-row"><button class="btn ghost small" data-edit="${e.id}">Edit</button><button class="btn danger small" data-del="${e.id}">Delete</button></div></td>` : ''}</tr>`), 'No clock records on this day.')}
    ${isAdmin() && date <= today() ? html`<footer><button class="btn" id="addEntry">Add record</button></footer>` : ''}`);
  on(m, '[data-del]', b => attempt(async () => {
    if (!confirm('Delete this clock record?')) return;
    await api('entry_delete', {}, { id: +b.dataset.del }); await dayDetail(userId, name, date); route();
  }));
  on(m, '[data-edit]', b => {
    const e = entries.find(x => x.id == b.dataset.edit);
    formModal('Edit clock record', [{ title: `${name}, ${fmt(date)}`, fields: [
      { name: 'type', label: 'Record', type: 'select', value: e.type, options: Object.entries(TYPE_NAMES) },
      { name: 'date', label: 'Date', type: 'date', value: e.at.slice(0, 10), required: true },
      { name: 'time', label: 'Time', type: 'time', value: e.at.slice(11, 16), required: true },
      { name: 'activity_id', label: 'Activity (for clock in)', type: 'select', value: e.activity_id ?? '', options: [['', 'Not selected'], ...cfg.activities.map(a => [a.id, a.name])] },
      { name: 'project_id', label: 'Project (for clock in)', type: 'select', value: e.project_id ?? '', options: [['', 'Not selected'], ...cfg.projects.map(a => [a.id, a.name])] }] }],
      'Save changes', async v => { await api('entry_edit', {}, { ...v, id: e.id }); toast('Record updated'); route(); });
  });
  if ($('#addEntry', m)) $('#addEntry', m).onclick = () => formModal('Add clock record', [{ title: `${name}, ${fmt(date)}`, fields: [
      { name: 'type', label: 'Record', type: 'select', options: Object.entries(TYPE_NAMES) },
      { name: 'time', label: 'Time', type: 'time', required: true },
      { name: 'activity_id', label: 'Activity (for clock in)', type: 'select', options: [['', 'Not selected'], ...cfg.activities.map(a => [a.id, a.name])] },
      { name: 'project_id', label: 'Project (for clock in)', type: 'select', options: [['', 'Not selected'], ...cfg.projects.map(a => [a.id, a.name])] }] }],
    'Add record', async v => { await api('entry_add', {}, { ...v, user_id: userId, date }); toast('Record added'); route(); });
}

// Approvals: weekly hours by project, plus leave waiting for approval
function drawApprovals(w, pending) {
  const state = m => m.approval?.status || 'pending';
  const worked = w.members.filter(m => m.total > 0 || m.approval);
  const n = s => worked.filter(m => state(m) === s).length;
  put($('#tsBody'), html`
    <div class="stats">${[['Waiting', n('pending'), 'pending'], ['Approved', n('approved'), 'approved'], ['Rejected', n('rejected'), 'rejected'], ['Leave requests waiting', pending.length, 'break']].map(([l, v, k]) => html`<div class="stat ${k}"><strong>${v}</strong><span>${l}</span></div>`)}</div>
    <h3>Weekly timesheets</h3>
    <div class="approvals">${worked.length ? worked.map(m => html`<article>
      <header>${avatar(m.name, m.id)}<div><strong>${m.name}</strong><span>${hm(m.total)} worked, ${hm(m.overtime)} overtime</span></div>${badge(state(m))}</header>
      <ul>${Object.entries(m.projects).map(([p, s]) => html`<li><span>${p}</span><strong>${hm(s)}</strong></li>`)}</ul>
      ${m.missing ? html`<p class="warn">A clock out is missing. Please correct it before approving.</p>` : ''}
      ${m.approval ? html`<p class="note">By ${m.approval.by_name || 'admin'}${m.approval.note ? ': ' + m.approval.note : ''}</p>` : ''}
      ${isAdmin() ? html`<div class="btn-row">${state(m) !== 'approved' ? html`<button class="btn small" data-ap="approved" data-id="${m.id}">Approve</button>` : ''}
        ${state(m) !== 'rejected' ? html`<button class="btn danger small" data-ap="rejected" data-id="${m.id}">Reject</button>` : ''}
        ${m.approval ? html`<button class="btn ghost small" data-ap="pending" data-id="${m.id}">Reset</button>` : ''}</div>` : ''}</article>`) : empty('No hours tracked in this week.')}</div>
    <h3>Leave requests waiting for approval</h3>
    ${table(['Date', 'Name', 'Leave', 'Days', 'Approvals', 'Decision'], pending.map(l => html`<tr><td>${span(l.start_date, l.end_date)}</td><td>${l.name}</td><td>${l.type}${l.reason ? html`<small>${l.reason}</small>` : ''}</td><td>${Number(l.days)}</td><td>${leaveSteps(l)}</td><td>${decideButtons(l) || html`<small>Not your approval</small>`}</td></tr>`), 'No leave request is waiting.')}`);
  on($('#tsBody'), '[data-ap]', b => attempt(async () => {
    let note = '';
    if (b.dataset.ap === 'rejected') { note = prompt('Why is it rejected? (optional)'); if (note === null) return; }
    await api('approve', {}, { user_id: +b.dataset.id, week: w.start, status: b.dataset.ap, note }); toast('Saved'); route();
  }));
  bindDecide($('#tsBody'));
}
