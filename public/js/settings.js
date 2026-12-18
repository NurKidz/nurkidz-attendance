// ===== SETTINGS PAGES =====
const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const editButtons = (table, item) => !isAdmin() ? '' : html`<div class="btn-row"><button class="btn ghost small" data-edit="${table}" data-id="${item.id}">Edit</button><button class="btn danger small" data-remove="${table}" data-id="${item.id}">Delete</button></div>`;
const toolbar = (type, addTable, label) => html`<div class="actions">${csvBtn(type)}${isAdmin() && addTable ? html`<button class="btn small" data-edit="${addTable}" data-id="0">${label}</button>` : ''}</div>`;

// Form fields for each simple list
const FORMS = {
  schedules: ['work schedule', [{ name: 'name', label: 'Name', required: true, wide: true }, { name: 'start_time', label: 'Start time', type: 'time', required: true }, { name: 'end_time', label: 'End time', type: 'time', required: true },
    { name: 'break_minutes', label: 'Break (minutes)', type: 'number', required: true, value: 60 }, { name: 'work_days', label: 'Working days', type: 'days', value: '1,2,3,4,5' }]],
  holidays: ['holiday', [{ name: 'date', label: 'Date', type: 'date', required: true }, { name: 'name', label: 'Holiday name', required: true }]],
  branches: ['branch', [{ name: 'name', label: 'Branch name', required: true }, { name: 'phone', label: 'Phone', type: 'tel' }, { name: 'address', label: 'Address', required: true, wide: true },
    { name: 'map_query', label: 'Map pin', wide: true, hint: 'Leave empty to use the address. Or paste latitude,longitude copied from Google Maps for an exact pin.' },
    { name: 'latlng', label: 'Clock-in position (latitude, longitude)', wide: true, hint: 'In Google Maps, press and hold on the front door, tap the numbers that appear and paste them here, for example 1.4927, 103.7414. Leave empty if people may not clock here.', geo: 1 },
    { name: 'radius_m', label: 'Allowed distance (metres)', type: 'number', value: 150, hint: '100 to 200 works well. Too small and people inside the building are refused because indoor GPS drifts.', geo: 1 }]],
  activities: ['activity', [{ name: 'name', label: 'Name', required: true, wide: true }, { name: 'description', label: 'Description', type: 'textarea', max: 300 }]],
  projects: ['project', [{ name: 'name', label: 'Name', required: true, wide: true }, { name: 'description', label: 'Description', type: 'textarea', max: 300 }]],
  leave_types: ['leave type', [{ name: 'name', label: 'Name', required: true, wide: true }, { name: 'days_per_year', label: 'Default days per year', type: 'number', step: .5, required: true, value: 0 },
    { name: 'limited', label: 'Stop requests above the balance', type: 'checkbox', value: 1 }, { name: 'paid', label: 'Paid leave', type: 'checkbox', value: 1 }, { name: 'calendar_days', label: 'Count rest days and holidays too', type: 'checkbox' }]],
};
// Add / edit / delete buttons for all simple lists
function bindLists(root, cfg) {
  on(root, '[data-edit]', b => {
    const t = b.dataset.edit, id = +b.dataset.id, old = cfg[t].find(x => x.id == id), [label, fields] = FORMS[t];
    formModal(`${id ? 'Edit' : 'Add'} ${label}`, [{ title: 'Details', fields: fields.map(f => ({ ...f, value: f.name === 'latlng' ? (old && old.lat != null ? old.lat + ', ' + old.lng : '') : old && old[f.name] != null ? old[f.name] : f.value })) }], 'Save', async v => {
      for (const f of fields) if (f.type === 'checkbox') v[f.name] = v[f.name] ? '1' : '0';
      await api('item_save', {}, { table: t, item: { ...v, id } }); toast('Saved'); route();
    });
  });
  on(root, '[data-remove]', b => confirmDo('Delete this item? This cannot be undone.', 'item_delete', { table: b.dataset.remove, id: +b.dataset.id }));
}

// ----- 1. People (members) -----
let peopleSearch = '';
pages.people = async root => {
  const d = await api('people');
  put(root, html`<section class="card"><div class="card-head"><div><h2>Members</h2><p class="sub">${d.people.filter(p => +p.active).length} active</p></div>
      <div class="actions">${csvBtn('people')}${isAdmin() ? html`<button class="btn ghost small" id="importPeople">Import from Excel</button><button class="btn small" id="addPerson">Add person</button>` : ''}</div></div>
    <input type="search" id="pSearch" placeholder="Search by name, position, branch or department" aria-label="Search members" value="${peopleSearch}"><div id="pTable"></div></section>`);
  const fill = () => {
    const q = peopleSearch.toLowerCase();
    const list = d.people.filter(p => `${p.full_name} ${p.position} ${p.branch} ${(p.dept_names || []).join(' ')}`.toLowerCase().includes(q));
    put($('#pTable'), table(['Name', 'Online status', 'Role', 'Position', 'Branch', ...(d.departments?.length ? ['Department'] : []), 'Schedule', ...(isAdmin() ? ['Username', 'Status', 'Action'] : ['Email'])], list.map(p => html`<tr>
      <td><div class="who">${avatar(p.full_name, p.id)}<span>${p.full_name}<small>${p.staff_code}</small>${isAdmin() ? (p.email ? html`<small class="mail">${p.email}</small>` : html`<small class="warn">No email: no notifications</small>`) : ''}</span></div></td><td class="onl"><span class="onl-in"><i class="pdot-inline" data-uid="${p.id}"></i>${seenText(p.id)}</span></td><td>${badge(p.role, 'role-' + p.role)}${+p.is_supervisor ? html`<small>Supervisor</small>` : ''}${+p.is_hr ? html`<small>HR</small>` : ''}</td><td>${p.position || '-'}</td><td>${p.branch || '-'}</td>${d.departments?.length ? html`<td>${(p.dept_names || []).length ? p.dept_names.map(n => badge(n, 'dept')) : html`<small class="warn">${isAdmin() ? 'Not set' : '-'}</small>`}</td>` : ''}<td>${p.schedule || '-'}</td>
      ${isAdmin() ? html`<td>${p.username}</td><td>${badge(+p.active ? 'Active' : 'Disabled', +p.active ? 'approved' : 'rejected')}</td><td><div class="btn-row"><button class="btn ghost small" data-person="${p.id}">Edit</button>${p.id != S.user.id ? html`<button class="btn danger small" data-delperson="${p.id}">Delete</button>` : ''}</div></td>` : html`<td>${p.email || '-'}</td>`}</tr>`), 'No member found.'));
    on($('#pTable'), '[data-person]', b => personForm(d, d.people.find(p => p.id == b.dataset.person)));
    on($('#pTable'), '[data-delperson]', b => confirmDo('Delete this member? All their attendance and leave records will be deleted too. To keep the records, use Edit and untick "Account is active".', 'person_delete', { id: +b.dataset.delperson }));
  };
  $('#pSearch').oninput = e => { peopleSearch = e.target.value; fill(); };
  if ($('#addPerson')) $('#addPerson').onclick = () => personForm(d);
  if ($('#importPeople')) $('#importPeople').onclick = () => importStart(d);
  fill();
};

// A random temporary password that is easy to type
function tempPassword() {
  const a = 'abcdefghjkmnpqrstuvwxyz', r = crypto.getRandomValues(new Uint32Array(10));
  return [...r].map((n, i) => i < 6 ? a[n % a.length] : String(2 + n % 8)).join('');
}
function personForm(d, p) {
  const opt = list => [['', 'Not selected'], ...list.map(x => [x.id, x.name])];
  const f = (name, label, extra = {}) => ({ name, label, value: p?.[name], ...extra });
  formModal(p ? 'Edit member' : 'Add person', [
    { title: 'Personal details', fields: [f('full_name', 'Full name', { required: true, wide: true }), f('ic_no', 'IC or passport no.'), f('phone', 'Phone', { type: 'tel' }), f('email', 'Email', { type: 'email', required: !p, hint: 'Leave and exit permission notifications are sent to this address.' }),
      f('emergency_name', 'Emergency contact name'), f('emergency_phone', 'Emergency contact phone', { type: 'tel' }),
      { name: 'extra', label: 'Extra details (one per line, like  Husband name: Ahmad)', type: 'textarea', wide: true, max: 3000, value: Object.entries(p?.custom || {}).map(([k, v]) => `${k}: ${v}`).join('\n'), hint: 'Add any new detail you need. Write the name, a colon, then the value.' }] },
    { title: 'Work details', fields: [f('staff_code', 'Staff ID'), f('position', 'Position'), f('branch_id', 'Branch', { type: 'select', options: opt(d.branches) }),
      f('schedule_id', 'Work schedule', { type: 'select', options: opt(d.schedules) }), ...(d.departments?.length ? [f('dept_ids', 'Department', { type: 'checks', value: p?.dept_ids || [], options: d.departments.map(x => [x.id, x.name, x.group_name]),
        hint: 'Decides which Portal links this person sees. Tick more than one if the person works in several places. Admin always sees every link.' })] : []), f('join_date', 'Join date', { type: 'date' }), f('basic_salary', 'Basic salary per month (RM)', { type: 'number', step: .01, value: p?.basic_salary ?? 0 })] },
    { title: 'Login details', fields: [f('username', 'Username', { required: true, hint: 'Letters, numbers, dot, dash or underscore.' }),
      { name: 'password', label: p ? 'New temporary password' : 'Temporary password', value: p ? '' : tempPassword(), required: !p,
        hint: p ? 'Leave empty to keep the current password.' : 'Copy it and give it to the person. They must change it at first login.' },
      f('role', 'Account role', { type: 'select', value: p?.role ?? 'staff', options: [['staff', 'Staff: view, clock, apply own leave'], ['user', 'User: view and clock only'], ['admin', 'Admin: full control']], wide: true }),
      { name: 'active', label: 'Account is active (can log in)', type: 'checkbox', value: p ? +p.active : 1 }] },
    { title: 'Leave and exit permission approvals', fields: [
      f('supervisor_id', "This person's supervisor", { type: 'select', wide: true, hint: 'Leave requests of this person go to this supervisor first, then to HR.',
        options: [['', 'Not set'], ...d.people.filter(x => +x.active && (+x.is_supervisor || x.role === 'admin') && x.id != p?.id).map(x => [x.id, x.full_name])] }),
      f('is_supervisor', 'Is a supervisor: approves leave and exit permission requests of their team', { type: 'checkbox', wide: true, value: p ? +p.is_supervisor : 0 }),
      f('geo_exempt', 'May clock from anywhere (ignores the location check)', { type: 'checkbox', wide: true, value: p ? +(p.geo_exempt || 0) : 0 }),
      f('is_hr', 'Is HR: gives the HR approval on leave and exit permission requests', { type: 'checkbox', wide: true, value: p ? +p.is_hr : 0 })] }],
    p ? 'Save changes' : 'Add person', async v => { await api('person_save', {}, { ...v, id: p?.id ?? 0 }); toast(p ? 'Changes saved' : 'Person added'); route(); });
}

// ----- 2. Work schedules -----
pages.schedules = async root => {
  const c = await api('settings');
  put(root, html`<section class="card"><div class="card-head"><h2>Work schedules</h2>${toolbar('schedules', 'schedules', 'Add schedule')}</div>
    <div class="tiles">${c.schedules.map(s => html`<article class="tile"><h3>${s.name}</h3><p class="big">${s.start_time} to ${s.end_time}</p><p>${s.break_minutes} minutes break</p>
      <div class="weekdots">${DAY_NAMES.map((n, i) => html`<span class="${s.work_days.split(',').includes(String(i)) ? 'on' : ''}" title="${n}">${n[0]}</span>`)}</div>${editButtons('schedules', s)}</article>`)}</div></section>`);
  bindLists(root, c);
};

// ----- 3. Time off and holidays -----
pages.holidays = async root => {   // page name "Leave and holidays"
  const c = await api('settings');
  put(root, html`<section class="card"><div class="card-head"><div><h2>Holidays</h2><p class="sub">Shown on the dashboard, timesheets, calendar and graphs.</p></div>${toolbar('holidays', 'holidays', 'Add holiday')}</div>
    <p class="notice">Only a few fixed-date holidays are filled in. Add the rest from the official Johor holiday list.</p>
    ${table(['Date', 'Day', 'Holiday', ...(isAdmin() ? ['Action'] : [])], c.holidays.map(h => html`<tr><td>${fmt(h.date)}</td><td>${fmt(h.date, { weekday: 'long' })}</td><td>${h.name}</td>${isAdmin() ? html`<td>${editButtons('holidays', h)}</td>` : ''}</tr>`))}</section>
    <section class="card"><div class="card-head"><h2>Leave types</h2>${toolbar('leave_types', 'leave_types', 'Add leave type')}</div>
    ${table(['Leave type', 'Days per year', 'Pay', ...(isAdmin() ? ['Action'] : [])], c.leave_types.map(t => html`<tr><td>${t.name}</td><td>${t.limited == 1 ? t.days_per_year : 'No limit'}</td><td>${t.paid == 1 ? 'Paid' : 'Unpaid'}</td>${isAdmin() ? html`<td>${editButtons('leave_types', t)}</td>` : ''}</tr>`))}</section>`);
  bindLists(root, c);
};

// ----- 4. Locations: addresses on the left, map on the right -----
let pickedBranch = null;
pages.locations = async root => {
  const c = await api('settings');
  const cur = c.branches.find(b => b.id == pickedBranch) || c.branches[0];
  put(root, html`<section class="card"><div class="card-head"><h2>Locations</h2>${toolbar('branches', 'branches', 'Add location')}</div>
    <div class="locations"><ul>${c.branches.map(b => html`<li class="${b.id === cur?.id ? 'on' : ''}"><button type="button" data-pick="${b.id}"><strong>${b.name}</strong><span>${b.address}</span>${b.phone ? html`<span>${b.phone}</span>` : ''}</button>
      <a href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(b.map_query)}" target="_blank" rel="noopener">Open in Google Maps</a>${editButtons('branches', b)}</li>`)}</ul>
      <div>${cur ? mapFrame(cur.map_query, cur.name) : empty('Add a location to see the map.')}</div></div></section>`);
  on(root, '[data-pick]', b => { pickedBranch = +b.dataset.pick; route(); });
  bindLists(root, c);
};

// ----- 5. Activities and projects -----
pages.work = async root => {
  const c = await api('settings');
  const block = (key, title, label) => html`<section class="card"><div class="card-head"><h2>${title}</h2>${toolbar(key, key, label)}</div>
    ${table(['Name', 'Description', ...(isAdmin() ? ['Action'] : [])], c[key].map(x => html`<tr><td><strong>${x.name}</strong></td><td>${x.description}</td>${isAdmin() ? html`<td>${editButtons(key, x)}</td>` : ''}</tr>`))}</section>`;
  put(root, html`<div class="two">${block('activities', 'Activities', 'Add activity')}${block('projects', 'Projects', 'Add project')}</div>`);
  bindLists(root, c);
};

// ----- 6. Organization (company details and branches) -----
pages.organization = async root => {
  const c = await api('settings'), o = c.organization;
  const info = [['Registration no.', o.registration_no], ['Email', o.email], ['Phone', o.phone], ['Website', o.website], ['Time zone', o.timezone], ['Active members', c.member_count]];
  put(root, html`<section class="card"><div class="card-head"><h2>${o.name}</h2><div class="actions">${csvBtn('organization')}${isAdmin() ? html`<button class="btn small" id="editOrg">Edit details</button>` : ''}</div></div>
    <p class="about">${o.about || (isAdmin() ? 'Select "Edit details" to describe Nurkidz.' : 'No description yet.')}</p>
    <dl class="info">${info.map(([k, v]) => html`<div><dt>${k}</dt><dd>${v || 'Not filled in'}</dd></div>`)}</dl></section>
    <section class="card"><div class="card-head"><div><h2>Branches</h2><p class="sub">Add a new branch when the company opens one. Then choose it for people in People > Edit.</p></div>${toolbar('branches', 'branches', 'Add branch')}</div>
    <div class="tiles">${c.branches.map(b => html`<article class="tile"><h3>${b.name}</h3><p>${b.address || 'No address yet'}</p>${b.phone ? html`<p>${b.phone}</p>` : ''}${editButtons('branches', b)}</article>`)}</div></section>
    ${isAdmin() ? html`<section class="card"><h2>Your data is safe</h2><p>All data is stored in your Supabase database, which keeps its own backups. To keep a copy yourself, use the <strong>Export CSV</strong> buttons on the pages (People, Leave, Exit permission, Timesheets).</p></section>` : ''}`);
  bindLists(root, c);
  if ($('#editOrg')) $('#editOrg').onclick = () => formModal('Edit organization', [{ title: 'Company details', fields: [
    { name: 'name', label: 'Company name', value: o.name, required: true, wide: true }, { name: 'registration_no', label: 'Registration no.', value: o.registration_no }, { name: 'phone', label: 'Phone', value: o.phone },
    { name: 'email', label: 'Email', value: o.email }, { name: 'website', label: 'Website', value: o.website }, { name: 'about', label: 'About Nurkidz', type: 'textarea', value: o.about, max: 2000 }] }],
    'Save changes', async v => { await api('org_save', {}, v); toast('Changes saved'); route(); });
};

// ----- 7. System settings (admin): change values here instead of in the code -----
pages.system = async root => {
  if (!isAdmin()) return put(root, html`<section class="card"><h2>System settings</h2><p>Only admin can open this page.</p></section>`);
  const o = (await api('settings')).organization;
  const info = [['System name', o.app_name], ['Forgot-to-clock-out limit (hours)', o.max_shift_hours], ['Clock only at the set locations', o.geo_required === '1' ? 'ON' : 'Off']];
  put(root, html`<section class="card"><div class="card-head"><div><h2>System settings</h2><p class="sub">Change these here. You do not need to edit any code.</p></div>
      <button class="btn small" id="editSys">Edit settings</button></div>
    <dl class="info">${info.map(([k, v]) => html`<div><dt>${k}</dt><dd>${v || 'Not filled in'}</dd></div>`)}</dl></section>
    <section class="card"><h2>Other things you can edit in the website</h2><ul class="plain">
      <li>People, roles, supervisors and HR: <a href="#people">People</a></li><li>Working hours: <a href="#schedules">Work schedules</a></li>
      <li>Payroll rates and overtime pay are set in Payroll Main (Settings > Payroll Settings), not here.</li><li>Extra menu pages: <a href="#pages">Manage pages</a></li><li>Leave types, allowance and holidays: <a href="#holidays">Leave and holidays</a></li><li>Branches, map pins and clock-in positions: <a href="#locations">Locations</a></li>
      <li>Activities and projects: <a href="#work">Activities and projects</a></li><li>Company details: <a href="#organization">Organization</a></li><li>Who receives the notification emails, and the Gmail that sends them: <a href="#notifications">Email notifications</a></li>
      <li>Leave records, clock records and exit permissions: use the Edit button beside each record.</li></ul></section>`);
  $('#editSys').onclick = () => formModal('Edit system settings', [
    { title: 'General', fields: [{ name: 'app_name', label: 'System name', value: o.app_name, required: true, wide: true, hint: 'Shown on the login page, the menu and the browser tab.' }] },
    { title: 'Working hours', fields: [
      { name: 'max_shift_hours', label: 'Forgot-to-clock-out limit (hours)', type: 'number', step: 1, value: o.max_shift_hours, required: true, hint: 'A shift open longer than this is marked with !.' }] },
    { title: 'Clocking location', fields: [
      { name: 'geo_required', label: 'People can clock in, break and clock out only at the locations with a position (Settings > Locations)', type: 'checkbox', wide: true, value: o.geo_required === '1' ? 1 : 0 }] }],
    'Save settings', async v => { await api('sysettings_save', {}, v); toast('Settings saved'); start(); });
};
