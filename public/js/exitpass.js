// ===== EXIT PERMISSION =====
// 1. Staff fill in the request form (separate website).   2. The supervisor approves and signs it.
// 3. The supervisor (or HR or admin) records it here.     4. Admin gets a notification and gives the final approval.
const X = { tab: 'pending' };
const EXIT_TABS = [['pending', 'Waiting for admin'], ['approved', 'Approved'], ['rejected', 'Rejected'], ['all', 'All']];
const exitLabel = s => ({ pending: 'Waiting for admin', approved: 'Approved', rejected: 'Rejected' }[s] || s);
const exitFilter = (items, k) => k === 'all' ? items : items.filter(i => i.status === k);
const exitTabs = (name, items, active, list = EXIT_TABS) => tabs(name, list.map(([k, l]) => [k, html`${l} <span class="count ${k}">${exitFilter(items, k).length}</span>`]), active);

const EXIT_HEADS = ['Date', 'Name', 'Time', 'Purpose', 'Supervisor', 'Status', 'Action'];
function exitRows(items, compact = false) {
  return items.map(e => html`<tr>
    <td>${fmt(e.exit_date)}</td>
    <td>${e.name}<small>${e.position}</small></td>
    <td>${e.start_time} to ${e.end_time}</td>
    <td>${e.purpose}${+e.has_doctor_note ? html`<small>With doctor's stamp and signature</small>` : ''}</td>
    <td>${e.supervisor_name || '-'}<small>Recorded by ${e.recorded_by_name || '-'}</small></td>
    <td>${badge(exitLabel(e.status), e.status)}${e.status !== 'pending' && e.admin_by_name ? html`<small>By ${e.admin_by_name}</small>` : ''}${e.admin_note ? html`<small>${e.admin_note}</small>` : ''}</td>
    <td><div class="btn-row">
      ${isAdmin() && e.status === 'pending' ? html`<button class="btn small" data-xdecide="approved" data-id="${e.id}">Approve</button><button class="btn danger small" data-xdecide="rejected" data-id="${e.id}">Reject</button>` : ''}
      ${e.has_image ? html`<button class="btn ghost small" data-xview="${e.id}">View form</button>` : ''}
      ${isAdmin() && !compact ? html`<button class="btn ghost small" data-xedit="${e.id}">Edit</button><button class="btn danger small" data-xdel="${e.id}">Delete</button>` : ''}
    </div></td></tr>`);
}

// Buttons inside the lists (page and dashboard share this)
function bindExit(root, d) {
  on(root, '[data-xdecide]', b => attempt(async () => {
    let note = '';
    if (b.dataset.xdecide === 'rejected') { note = prompt('Why is it rejected? (optional)'); if (note === null) return; }
    await api('exit_decide', {}, { id: +b.dataset.id, status: b.dataset.xdecide, note });
    toast(b.dataset.xdecide === 'approved' ? 'Exit permission approved' : 'Exit permission rejected'); route();
  }));
  on(root, '[data-xview]', b => openModal('Signed form', html`<img class="thumb" src="api.php?action=exit_file&id=${b.dataset.xview}" alt="Picture of the signed exit permission form">`));
  on(root, '[data-xedit]', b => exitForm(d.members, d.items.find(i => i.id == b.dataset.xedit)));
  on(root, '[data-xdel]', b => confirmDo('Delete this exit permission record?', 'exit_delete', { id: +b.dataset.xdel }));
}

// Record a form that the supervisor has already signed (admin can also edit)
function exitForm(members, e) {
  const edit = !!e, f = (name, label, extra = {}) => ({ name, label, value: e?.[name], ...extra });
  const note = edit ? 'Admin edit. Changing the status here replaces the approval decision.'
    : 'Use this after the supervisor has approved and signed the form. Admin is then notified to give the final approval.';
  formModal(edit ? 'Edit exit permission' : 'Record exit permission', [{ title: 'Exit permission details', note, fields: [
    f('user_id', 'Staff member', { type: 'select', required: true, wide: true, value: e?.user_id, options: members.map(m => [m.id, m.full_name]) }),
    f('exit_date', 'Date', { type: 'date', required: true, value: e?.exit_date ?? today() }),
    f('supervisor_name', 'Supervisor who signed', { value: e?.supervisor_name ?? (S.user.is_supervisor ? S.user.full_name : '') }),
    f('start_time', 'Time out', { type: 'time', required: true }),
    f('end_time', 'Time back (end)', { type: 'time', required: true }),
    f('purpose', 'Purpose', { type: 'textarea', required: true, max: 240, wide: true }),
    f('has_doctor_note', "Doctor's stamp and signature is on the form", { type: 'checkbox', wide: true, value: e ? +e.has_doctor_note : 0 }),
    { name: 'photo', label: edit && e.has_image ? 'Replace the picture of the signed form' : 'Picture of the signed form (optional)', type: 'file', wide: true, hint: 'Take a photo or scan of the paper form after the supervisor has signed it.' },
    ...(edit && e.has_image ? [{ name: 'remove_image', label: 'Remove the saved picture', type: 'checkbox', wide: true }] : []),
    ...(edit ? [f('status', 'Status', { type: 'select', options: EXIT_TABS.slice(0, 3).map(([k]) => [k, exitLabel(k)]) }), f('admin_note', 'Admin note')]
             : isAdmin() ? [{ name: 'approve_now', label: 'Approve it straight away', type: 'checkbox', wide: true }] : [])] }],
    edit ? 'Save changes' : 'Record and notify admin', async v => {
      const file = $('#modal input[type=file]')?.files[0];
      if (file) v.image = await shrinkImage(file);
      await api('exit_save', {}, { ...v, id: e?.id ?? 0 });
      toast(edit ? 'Changes saved' : isAdmin() && v.approve_now ? 'Exit permission recorded and approved' : 'Recorded. Admin has been notified.'); route();
    });
}

// ----- Page: Exit permission -----
pages.exitpass = async root => {
  const d = await api('exit_list'), link = S.app.exit_form_url;
  put(root, html`
    <div class="page-bar">${exitTabs('xp', d.items, X.tab)}
      <div class="actions">${link ? html`<a class="btn ghost" href="${link}" target="_blank" rel="noopener">Open request form</a>` : ''}
        ${d.can_record ? html`<button class="btn" id="xAdd">Record signed form</button>` : ''}${csvBtn('exit')}</div></div>
    <section class="card">
      <p class="notice"><strong>How it works:</strong> 1. The staff member fills in the request form. 2. The supervisor approves and signs it. 3. The supervisor (or HR) records the signed form here. 4. Admin is notified and gives the final approval.</p>
      <div id="xBody"></div>
    </section>`);
  bindTabs(root, 'xp', t => { X.tab = t; route(); });
  if ($('#xAdd')) $('#xAdd').onclick = () => exitForm(d.members);
  put($('#xBody'), table(EXIT_HEADS, exitRows(exitFilter(d.items, X.tab)), d.can_record ? 'No exit permission in this tab.' : 'You have no exit permission records in this tab.'));
  bindExit($('#xBody'), d);
};

// ----- Dashboard card, shown above "Tracked hours" -----
async function drawExit() {
  const card = $('#exitCard'); if (!card) return;
  const d = await api('exit_list');
  if (!card.isConnected) return;
  const tab = D.exitTab;
  put(card, html`
    <div class="card-head"><div><h2>Exit permission</h2><p class="sub">Staff leaving work during working hours. The supervisor signs the form first, then admin approves.</p></div>
      <div class="actions">${exitTabs('exit', d.items, tab, EXIT_TABS.filter(t => t[0] !== 'rejected'))}
        ${d.can_record ? html`<button class="btn small" id="xAddDash">Record signed form</button>` : ''}<a class="btn ghost small" href="#exitpass">View all</a></div></div>
    ${table(EXIT_HEADS, exitRows(exitFilter(d.items, tab).slice(0, 6), true), 'Nothing in this tab.')}`);
  bindTabs(card, 'exit', t => { D.exitTab = t; attempt(drawExit); });
  if ($('#xAddDash')) $('#xAddDash').onclick = () => exitForm(d.members);
  bindExit(card, d);
}
