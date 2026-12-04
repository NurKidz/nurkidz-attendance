// ===== IMPORT PEOPLE FROM EXCEL (or from Payroll Main), THEN CONFIRM EMAIL, TEMPORARY PASSWORD AND ROLE =====
const IMPORT_COLS = {
  full_name: ['name', 'fullname', 'employeename', 'staffname', 'nama', 'namapenuh'],
  ic_no: ['ic', 'icno', 'icnumber', 'idnumber', 'idno', 'nric', 'icpassport', 'icorpassportno', 'passport', 'noic'],
  email: ['email', 'emailaddress', 'workemail', 'emel'], phone: ['phone', 'phoneno', 'phonenumber', 'mobile', 'mobileno', 'contact', 'handphone'],
  position: ['position', 'jobtitle', 'designation', 'jawatan'], staff_code: ['staffid', 'staffcode', 'employeeid', 'employeecode', 'empid', 'empcode', 'staffno'],
  join_date: ['joindate', 'startdate', 'datejoined', 'joined', 'dateofjoining', 'employmentdate', 'tarikhmasuk'], branch: ['branch', 'location', 'outlet', 'cawangan'],
  basic_salary: ['basicsalary', 'salary', 'basic', 'basicpay', 'monthlysalary'], role: ['role', 'accountrole'], username: ['username', 'loginid', 'userid'], password: ['password', 'temporarypassword', 'temppassword'],
  emergency_name: ['emergencyname', 'emergencycontact', 'emergencycontactname'], emergency_phone: ['emergencyphone', 'emergencycontactphone', 'emergencycontactno'],
};
const normHead = s => String(s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
const loadXlsx = () => window.XLSX ? Promise.resolve() : new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js'; s.onload = ok; s.onerror = () => no(new Error('The Excel reader could not be loaded. Check your internet connection and try again.')); document.head.appendChild(s); });
const toIsoDate = v => {
  if (v instanceof Date && !isNaN(v)) return new Date(v.getTime() - v.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  const s = String(v ?? '').trim(); if (!s) return '';
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s); if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = /^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4})$/.exec(s); if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;   // day/month/year (Malaysia)
  return '';
};
async function readPeopleFile(file) {
  await loadXlsx();
  const wb = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: true }), sheet = wb.Sheets[wb.SheetNames[0]];
  const grid = XLSX.utils.sheet_to_json(sheet, { header: 1, raw: true, defval: '' });
  let hi = -1, map = {};
  for (let i = 0; i < Math.min(grid.length, 15); i++) {
    const m = {}; grid[i].forEach((h, ci) => { const n = normHead(h); for (const [k, al] of Object.entries(IMPORT_COLS)) if (al.includes(n) && m[k] === undefined) m[k] = ci; });
    if (m.full_name !== undefined && Object.keys(m).length >= 2) { hi = i; map = m; break; }
  }
  if (hi < 0) throw new Error('No column called "Name" was found. Use the template: the first row must have headings such as Name, IC, Email, Position, Branch.');
  const out = [];
  for (const r of grid.slice(hi + 1)) {
    const g = k => map[k] === undefined ? '' : r[map[k]];
    const name = String(g('full_name')).trim(); if (!name) continue;
    out.push({ full_name: name, ic_no: String(g('ic_no')).replace(/[\s]/g, ''), email: String(g('email')).trim(), phone: String(g('phone')).trim(), position: String(g('position')).trim(), staff_code: String(g('staff_code')).trim(),
      join_date: toIsoDate(g('join_date')), branch: String(g('branch')).trim(), basic_salary: Number(String(g('basic_salary')).replace(/,/g, '')) || 0, role: ['admin', 'staff', 'user'].includes(String(g('role')).toLowerCase()) ? String(g('role')).toLowerCase() : 'staff',
      username: String(g('username')).trim(), password: String(g('password')).trim(), emergency_name: String(g('emergency_name')).trim(), emergency_phone: String(g('emergency_phone')).trim() });
  }
  if (!out.length) throw new Error('The file has no people under the headings.');
  return out;
}
const makeUsername = (r, taken) => {
  let base = (r.email.split('@')[0] || '').toLowerCase().replace(/[^a-z0-9._-]/g, ''); if (base.length < 3) base = r.full_name.toLowerCase().replace(/[^a-z0-9]+/g, '.').replace(/^\.|\.$/g, '').slice(0, 30);
  if (base.length < 3) base = 'user' + Math.floor(Math.random() * 900 + 100); let u = base, n = 1; while (taken.has(u.toLowerCase())) u = base + ++n; taken.add(u.toLowerCase()); return u;
};
const csvLine = a => a.map(x => { const s = String(x ?? ''); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }).join(',');
function downloadText(name, text) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + text], { type: 'text/csv' })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); }

function importStart(d) {
  const m = openModal('Import people', html`
    <p class="note">Create logins for many people at once. After you load the list, you will check every email, temporary password and role before anything is saved.</p>
    <h3>1. From an Excel or CSV file</h3>
    <p class="note">Headings (first row): Name, IC, Email, Phone, Position, Staff ID, Join date, Branch, Basic salary, Role. Only Name and Email are really needed.</p>
    <div class="btn-row"><input type="file" id="impFile" accept=".xlsx,.xls,.csv"><button class="btn ghost small" id="impTpl">Download template</button></div>
    <h3>2. From Payroll Main</h3><p class="note">People already in the payroll system who do not have an attendance login yet. Their hours will link to payroll automatically.</p>
    <div class="btn-row"><button class="btn" id="impPay">Load employees from Payroll Main</button></div><p class="error" id="impErr" role="alert"></p>`, 'wide');
  const fail = e => { $('#impErr', m).textContent = e.message; };
  $('#impTpl', m).onclick = () => downloadText('people-template.csv', csvLine(['Name', 'IC', 'Email', 'Phone', 'Position', 'Staff ID', 'Join date', 'Branch', 'Basic salary', 'Role']) + '\r\n' + csvLine(['Aminah binti Ali', '900101015555', 'aminah@example.com', '0123456789', 'Teacher', 'NK001', '2026-01-02', 'Nurkidz', '2600', 'staff']));
  $('#impFile', m).onchange = async e => { try { $('#impErr', m).textContent = ''; const rows = await readPeopleFile(e.target.files[0]); importReview(d, rows); } catch (x) { fail(x); } };
  $('#impPay', m).onclick = async () => { try { $('#impErr', m).textContent = ''; const r = await api('people_from_payroll'); if (!r.people.length) throw new Error('Everyone in Payroll Main already has an attendance login.'); importReview(d, r.people.map(p => ({ ...p, role: 'staff', username: '', password: '' }))); } catch (x) { fail(x); } };
}

function importReview(d, list) {
  const taken = new Set(d.people.map(p => String(p.username || '').toLowerCase()));
  list.forEach(r => { if (!r.username) r.username = makeUsername(r, taken); else taken.add(r.username.toLowerCase()); if (!r.password) r.password = tempPassword(); });
  const m = openModal(`Check ${list.length} people before creating their logins`, html`
    <p class="notice"><strong>Please check carefully.</strong> The email is where notifications and payslip emails go. The temporary password must be given to the person, and they must change it at first login. Untick anyone you do not want to create.</p>
    <div class="scroll"><table class="imp"><thead><tr><th></th><th>Name</th><th>IC</th><th>Email</th><th>Username</th><th>Temporary password</th><th>Role</th><th>Branch</th></tr></thead><tbody>
    ${list.map((r, i) => html`<tr data-i="${i}"><td><input type="checkbox" class="inc" checked aria-label="Include"></td><td>${r.full_name}<small>${r.position || ''}</small></td><td>${r.ic_no}</td>
      <td><input class="f-email" type="email" value="${r.email}" placeholder="name@example.com"></td><td><input class="f-user" value="${r.username}"></td><td><input class="f-pass" value="${r.password}"></td>
      <td><select class="f-role">${[['staff', 'Staff'], ['user', 'User (view and clock only)'], ['admin', 'Admin']].map(([k, l]) => html`<option value="${k}" ${k === r.role ? new Safe('selected') : ''}>${l}</option>`)}</select></td><td>${r.branch || '-'}</td></tr>`)}</tbody></table></div>
    <label class="check wide"><input type="checkbox" id="impOk"> I have checked the emails, temporary passwords and roles.</label>
    <p class="error" id="impErr2" role="alert"></p>
    <footer><button type="button" class="btn ghost" id="impNewPw">New passwords</button><button type="button" class="btn ghost" data-close>Cancel</button><button type="button" class="btn" id="impGo">Create accounts</button></footer>`, 'wide');
  on(m, '[data-close]', () => m.close());
  $('#impNewPw', m).onclick = () => $$('.f-pass', m).forEach(i => i.value = tempPassword());
  $('#impGo', m).onclick = async () => {
    const err = $('#impErr2', m); err.textContent = '';
    if (!$('#impOk', m).checked) return err.textContent = 'Tick the box to confirm that you checked the emails, passwords and roles.';
    const rows = [];
    for (const tr of $$('tbody tr', m)) { if (!$('.inc', tr).checked) continue; const r = list[+tr.dataset.i];
      rows.push({ ...r, email: $('.f-email', tr).value.trim(), username: $('.f-user', tr).value.trim(), password: $('.f-pass', tr).value, role: $('.f-role', tr).value }); }
    if (!rows.length) return err.textContent = 'Nobody is ticked.';
    const bad = rows.find(r => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(r.email)); if (bad) return err.textContent = `The email of ${bad.full_name} is missing or not valid.`;
    const btn = $('#impGo', m); btn.disabled = true;
    try { const res = await api('people_import', {}, { rows }); m.close(); importResult(res); } catch (e) { err.textContent = e.message; btn.disabled = false; }
  };
}

function importResult(res) {
  const m = openModal('Accounts created', html`
    <p><strong>${res.created.length}</strong> account(s) created${res.skipped.length ? html`, <strong>${res.skipped.length}</strong> not created` : ''}.</p>
    ${res.created.length ? html`<p class="notice">Give each person their username and temporary password. This list is shown only now: download it before closing.</p>
      ${table(['Name', 'Email', 'Username', 'Temporary password', 'Role'], res.created.map(c => html`<tr><td>${c.full_name}</td><td>${c.email}</td><td>${c.username}</td><td><code>${c.password}</code></td><td>${c.role}</td></tr>`))}` : ''}
    ${res.skipped.length ? html`<h3>Not created</h3>${table(['Row', 'Name', 'Reason'], res.skipped.map(s => html`<tr><td>${s.row}</td><td>${s.name}</td><td>${s.reason}</td></tr>`))}` : ''}
    <footer>${res.created.length ? html`<button class="btn ghost" id="impCsv">Download list (CSV)</button>` : ''}<button class="btn" data-close>Done</button></footer>`, 'wide');
  on(m, '[data-close]', () => { m.close(); route(); });
  if ($('#impCsv', m)) $('#impCsv', m).onclick = () => downloadText('new-logins.csv', [csvLine(['Name', 'Email', 'Username', 'Temporary password', 'Role']), ...res.created.map(c => csvLine([c.full_name, c.email, c.username, c.password, c.role]))].join('\r\n'));
}
