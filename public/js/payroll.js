// ===== PAYROLL AND PAYSLIPS =====
// Payroll is calculated in Payroll Main. Here, admin uploads each person's payslip PDF and the person gets an email.
// Everyone can open their own payslips, pick a month and download them.
const P = { month: null };
const kb = n => n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
const monthLabel = m => fmt(m + '-01', { month: 'long', year: 'numeric' });
const slipLinks = f => html`<a class="btn ghost small" href="api.php?action=payslip_file&id=${f.id}" target="_blank" rel="noopener">View</a> <a class="btn ghost small" href="api.php?action=payslip_file&id=${f.id}&dl=1" download>Download</a>`;
const readAsDataUrl = file => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => no(new Error('The file could not be read')); r.readAsDataURL(file); });

pages.payroll = async root => {
  P.month ??= today().slice(0, 7);
  if (!isAdmin()) return myPayslips(root);
  const d = await api('payslip_list', { month: P.month });
  const done = d.people.filter(p => p.file).length, waiting = d.people.filter(p => p.file && !p.file.notified_at).length;
  put(root, html`
    <div class="page-bar"><div>${pager(monthLabel(P.month))}</div>
      <div class="actions">${waiting ? html`<button class="btn ghost" id="mailAll">${ico('send', 16)} Email all not yet notified (${waiting})</button>` : ''}</div></div>
    <div class="stats"><div class="stat in"><strong>${d.people.length}</strong><span>Team members</span></div>
      <div class="stat approved"><strong>${done}</strong><span>Payslips uploaded</span></div>
      <div class="stat ${d.people.length - done ? 'pending' : 'approved'}"><strong>${d.people.length - done}</strong><span>Still to upload</span></div>
      <div class="stat break"><strong>${waiting}</strong><span>Uploaded, not emailed yet</span></div></div>
    <section class="card"><div class="card-head"><div><h2>Payslips for ${monthLabel(P.month)}</h2>
      <p class="sub">Create the payslip in Payroll Main, save it as a PDF, then press Upload beside the person. They receive an email and can download it here.</p></div></div>
      <div class="payroll">${table(['Member', 'Email', 'Payslip file', 'Email', ''], d.people.map(p => html`<tr>
        <td><div class="who">${avatar(p.full_name, p.id)}<span>${p.full_name}<small>${p.position || p.staff_code || ''}</small></span></div></td>
        <td>${p.email || html`<small class="warn">No email</small>`}</td>
        <td>${p.file ? html`${p.file.file_name}<small>${kb(p.file.size_bytes)} · uploaded ${String(p.file.uploaded_at).slice(0, 10)}</small>` : html`<span class="muted">Not uploaded</span>`}</td>
        <td>${!p.file ? '-' : p.file.notified_at ? badge('Emailed', 'approved') : badge('Not emailed', 'pending')}</td>
        <td><div class="btn-row"><button class="btn small" data-up="${p.id}" data-name="${p.full_name}">${ico('plus', 15)} ${p.file ? 'Replace' : 'Upload'}</button>
          ${p.file ? html`${slipLinks(p.file)}<button class="btn ghost small" data-mail="${p.file.id}">${p.file.notified_at ? 'Email again' : 'Send email'}</button><button class="btn danger small" data-del="${p.file.id}">Delete</button>` : ''}</div></td></tr>`), 'No team members yet.')}</div></section>`);
  on(root, '[data-nav]', b => { const n = +b.dataset.nav; P.month = n ? addMonths(P.month + '-01', n).slice(0, 7) : today().slice(0, 7); route(); });
  on(root, '[data-up]', b => uploadForm(+b.dataset.up, b.dataset.name));
  on(root, '[data-mail]', b => attempt(async () => { const r = await api('payslip_notify', {}, { id: +b.dataset.mail }); toast(r.emailed); route(); }));
  on(root, '[data-del]', b => confirmDo('Delete this payslip file?', 'payslip_delete', { id: +b.dataset.del }));
  if ($('#mailAll')) $('#mailAll').onclick = () => attempt(async () => { const r = await api('payslip_notify_all', {}, { month: P.month }); toast(`${r.sent} email(s) sent`); route(); });
};

function uploadForm(uid, name) {
  formModal('Upload payslip', [{ title: `${name} · ${monthLabel(P.month)}`, note: 'Choose the payslip PDF that you made in Payroll Main. Maximum 3 MB. A file uploaded before is replaced.', fields: [
    { name: 'file', label: 'Payslip file (PDF)', type: 'file', required: true, wide: true },
    { name: 'notify', label: 'Send an email to the employee now', type: 'checkbox', value: 1, wide: true }] }], 'Upload', async v => {
    const f = $('#modal input[type=file]').files[0]; if (!f) throw new Error('Please choose the payslip file');
    if (f.size > 3 * 1024 * 1024) throw new Error('The file is too big (maximum 3 MB)');
    const r = await api('payslip_upload', {}, { user_id: uid, month: P.month, file_name: f.name, data: await readAsDataUrl(f), notify: !!v.notify });
    toast(r.emailed ? 'Uploaded. ' + r.emailed : 'Payslip uploaded'); route();
  });
  const inp = $('#modal input[type=file]'); if (inp) inp.accept = '.pdf,application/pdf,image/png,image/jpeg';
}

async function myPayslips(root) {
  const d = await api('payslip_list'), list = d.mine, months = list.map(x => x.month), pick = months.includes(P.month) ? P.month : (months[0] || P.month), cur = list.find(x => x.month === pick);
  put(root, html`<section class="card"><div class="card-head"><div><h2>My payslips</h2><p class="sub">Choose a month to open or download your payslip.</p></div></div>
    ${list.length ? html`<label class="inline"><span>Month</span><select id="slipMonth">${months.map(m => html`<option value="${m}" ${m === pick ? new Safe('selected') : ''}>${monthLabel(m)}</option>`)}</select></label>
      <div class="notice">${cur ? html`<strong>${monthLabel(cur.month)}</strong> · ${cur.file_name} (${kb(cur.size_bytes)})<div class="btn-row" style="margin-top:10px">${slipLinks(cur)}</div>` : 'No payslip for this month yet.'}</div>` : empty('No payslip has been uploaded for you yet. You will get an email when it is ready.')}</section>
    ${list.length ? html`<section class="card"><h2>All my payslips</h2>${table(['Month', 'File', 'Size', ''], list.map(x => html`<tr><td>${monthLabel(x.month)}</td><td>${x.file_name}</td><td>${kb(x.size_bytes)}</td><td>${slipLinks(x)}</td></tr>`))}</section>` : ''}`);
  if ($('#slipMonth')) $('#slipMonth').onchange = e => { P.month = e.target.value; route(); };
}
