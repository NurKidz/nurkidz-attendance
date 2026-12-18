// ===== SETTINGS LISTS, ORGANIZATION (with branches), SYSTEM SETTINGS, EMAIL SETTINGS, CSV EXPORT =====
import { geoReady } from '@/lib/geo';
import { rows, row, val, run, fail, now, today, checkDate } from '@/lib/server';
import { Ctx, Handler, str, int, q, requireLogin, requireAdmin, isEmail, range, setting } from '@/lib/ctx';
import { deliver, mailHtml, appUrl, cleanEmails, centralEmails } from '@/lib/mail';
import { graphData, weekData, activeUsers } from '@/lib/h_time';
import { leaveList, balanceTable } from '@/lib/h_leave';
import { exitRows } from '@/lib/h_exit';
import { teamStatus } from '@/lib/state';
import { weekStart } from '@/lib/server';

const SECRET = ['smtp_pass'];
export const settings: Handler = async c => {
  const m = requireLogin(c), org: any = {};
  for (const r of await rows('SELECT key, value FROM att_organization')) if (!SECRET.includes(r.key) && (m.role === 'admin' || !r.key.startsWith('smtp_'))) org[r.key] = r.value;
  return { schedules: await rows('SELECT * FROM att_schedules ORDER BY id'), holidays: await rows('SELECT * FROM att_holidays ORDER BY date'), branches: await rows('SELECT * FROM att_branches ORDER BY id'),
    activities: await rows('SELECT * FROM att_activities ORDER BY name'), projects: await rows('SELECT * FROM att_projects ORDER BY name'), leave_types: await rows('SELECT * FROM att_leave_types ORDER BY id'),
    organization: org, member_count: Number(await val('SELECT COUNT(*) FROM att_users WHERE active=1')) };
};
const LISTS: Record<string, string[]> = { schedules: ['name', 'start_time', 'end_time', 'break_minutes', 'work_days'], holidays: ['date', 'name'], branches: ['name', 'address', 'map_query', 'phone'],
  activities: ['name', 'description'], projects: ['name', 'description'], leave_types: ['name', 'days_per_year', 'limited', 'paid', 'calendar_days'] };
const TABLE = (t: string) => 'att_' + t;
const itemSave: Handler = async c => {
  requireAdmin(c); const table = str(c, 'table', true), cols = [...(LISTS[table] ?? fail('Unknown list'))], item = c.body.item ?? {}, v: any = {};
  for (const col of cols) v[col] = str(c, col, !['description', 'phone', 'address', 'map_query'].includes(col), 300, item);
  if (table === 'branches') { if (v.map_query === '') v.map_query = v.address || v.name; }
  if (table === 'branches' && await geoReady()) {
    const raw = String(item.latlng ?? '').trim(), rad = Math.round(Number(item.radius_m));
    if (raw !== '') { const m = raw.match(/^\s*(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)\s*$/); if (!m || Math.abs(+m[1]) > 90 || Math.abs(+m[2]) > 180) fail('Map position must look like 1.4927, 103.7414 (latitude, longitude copied from Google Maps)'); v.lat = +m[1]; v.lng = +m[2]; }
    else { v.lat = null; v.lng = null; }
    v.radius_m = Math.max(30, Math.min(2000, rad || 150));
    if (!cols.includes('lat')) cols.push('lat', 'lng', 'radius_m');
  }
  if (v.date !== undefined) checkDate(v.date);
  if (table === 'schedules') {
    for (const k of ['start_time', 'end_time']) if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(v[k])) fail('Invalid time');
    if (!/^[0-6](,[0-6])*$/.test(v.work_days)) fail('Choose at least one working day'); v.break_minutes = Math.max(0, Math.min(600, parseInt(v.break_minutes) || 0));
  }
  if (table === 'leave_types') { v.days_per_year = Math.max(0, Math.min(366, Number(v.days_per_year) || 0)); for (const k of ['limited', 'paid', 'calendar_days']) v[k] = v[k] === '1' ? 1 : 0; }
  const id = Number(item.id) || 0;
  if (table === 'holidays' && await val('SELECT 1 FROM att_holidays WHERE date=? AND id<>?', [v.date, id])) fail('There is already a holiday on this date');
  if (id) await run(`UPDATE ${TABLE(table)} SET ${cols.map(k => k + '=?').join(',')} WHERE id=?`, [...cols.map(k => v[k]), id]);
  else await run(`INSERT INTO ${TABLE(table)} (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`, cols.map(k => v[k]));
  return settings(c);
};
const itemDelete: Handler = async c => {
  requireAdmin(c); const table = str(c, 'table', true); if (!LISTS[table]) fail('Unknown list'); const id = int(c, 'id');
  if (table === 'leave_types' && await val('SELECT 1 FROM att_leave_requests WHERE leave_type_id=?', [id])) fail('This leave type is already used, so it cannot be deleted');
  if (table === 'branches') { const n = Number(await val('SELECT COUNT(*) FROM att_users WHERE branch_id=?', [id])); if (n) fail(`${n} member(s) still belong to this branch. Move them to another branch first (People > Edit).`); }
  await run(`DELETE FROM ${TABLE(table)} WHERE id=?`, [id]); return settings(c);
};
const upsertOrg = (k: string, v: string) => run('INSERT INTO att_organization (key, value) VALUES (?,?) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value', [k, v]);
const orgSave: Handler = async c => { requireAdmin(c); for (const k of ['name', 'registration_no', 'email', 'phone', 'website', 'about']) await upsertOrg(k, str(c, k, k === 'name', 2000)); return settings(c); };
const sysettingsSave: Handler = async c => {
  requireAdmin(c); const n = Number(c.body.max_shift_hours); if (!(n >= 4 && n <= 48)) fail('Forgot-to-clock-out limit must be a number from 4 to 48');
  const v: any = { app_name: str(c, 'app_name', true, 60), max_shift_hours: String(n) };
  if (c.body.geo_required !== undefined) v.geo_required = c.body.geo_required && c.body.geo_required !== '0' ? '1' : '0';
  for (const [k, x] of Object.entries(v)) await upsertOrg(k, String(x)); return settings(c);
};

/* ---------- Email notification settings ---------- */
const MAIL_KEYS = ['notify_people', 'public_url', 'mail_from_name', 'smtp_host', 'smtp_port', 'smtp_secure', 'smtp_user', 'smtp_insecure'];
const notifyGet: Handler = async c => {
  requireAdmin(c); const s: any = {}; for (const k of MAIL_KEYS) s[k] = await setting(k);
  s.smtp_pass_set = (await setting('smtp_pass')) !== '' || !!process.env.SMTP_PASS; if (!s.smtp_user && process.env.SMTP_USER) s.smtp_user = process.env.SMTP_USER;
  const host = c.req.headers.get('x-forwarded-host') || c.req.headers.get('host') || '';
  return { recipients: await rows('SELECT * FROM att_notify_recipients ORDER BY id'), settings: s, detected_url: s.public_url === '' && host ? `https://${host}/` : '',
    log: await rows('SELECT * FROM att_email_log ORDER BY id DESC LIMIT 40'), no_email: await rows("SELECT id, full_name FROM att_users WHERE active=1 AND email='' ORDER BY lower(full_name)") };
};
const recipientSave: Handler = async c => {
  requireAdmin(c); const id = int(c, 'id'), email = str(c, 'email', true, 120), label = str(c, 'label', false, 80), active = c.body.active ? 1 : 0;
  if (!isEmail(email)) fail('This email address is not valid'); if (await val('SELECT 1 FROM att_notify_recipients WHERE email=? AND id<>?', [email, id])) fail('This email is already in the list');
  if (id) { if (!(await val('SELECT 1 FROM att_notify_recipients WHERE id=?', [id]))) fail('Not found', 404); await run('UPDATE att_notify_recipients SET email=?, label=?, active=? WHERE id=?', [email, label, active, id]); }
  else await run('INSERT INTO att_notify_recipients (email,label,active,created_at) VALUES (?,?,?,?)', [email, label, active, now()]);
  return { ok: true };
};
const recipientDelete: Handler = async c => { requireAdmin(c); await run('DELETE FROM att_notify_recipients WHERE id=?', [int(c, 'id')]); return { ok: true }; };
const notifySettingsSave: Handler = async c => {
  requireAdmin(c);
  const v: any = { notify_people: c.body.notify_people ? '1' : '0', smtp_insecure: c.body.smtp_insecure ? '1' : '0', mail_from_name: str(c, 'mail_from_name', false, 60), smtp_host: str(c, 'smtp_host', true, 120), smtp_user: str(c, 'smtp_user', false, 120),
    smtp_secure: str(c, 'smtp_secure', true, 10), smtp_port: str(c, 'smtp_port', true, 6), public_url: str(c, 'public_url', false, 300).replace(/\/+$/, '') };
  if (!['tls', 'ssl', 'none'].includes(v.smtp_secure)) fail('Choose the connection type'); if (!/^\d+$/.test(v.smtp_port) || +v.smtp_port < 1 || +v.smtp_port > 65535) fail('Port must be a number, for example 587');
  if (v.smtp_user !== '' && !isEmail(v.smtp_user)) fail('The sending Gmail address is not valid'); if (v.public_url !== '' && !/^https?:\/\//i.test(v.public_url)) fail('The website address must start with http:// or https://');
  const pass = String(c.body.smtp_pass ?? '').replace(/\s/g, ''); if (c.body.clear_pass) v.smtp_pass = ''; else if (pass !== '') v.smtp_pass = pass;
  for (const [k, x] of Object.entries(v)) await upsertOrg(k, String(x)); return { ok: true };
};
const notifyTest: Handler = async c => {
  const me = requireAdmin(c), one = str(c, 'email', false, 120), to = cleanEmails(one ? [one] : await centralEmails());
  if (!to.length) fail('There is no email address to send to. Add one in the list first.');
  const name = await setting('app_name', 'Nurkidz Attendance'), base = await appUrl(c.req);
  const html = mailHtml('Test email: it works!', `This is a test message from ${name}. If you can read this, leave, exit permission and payslip emails will arrive here.\nSent by ${me.full_name}.`, { 'Sent at': now() + ' (Malaysia time)' }, 'approved', base || null, 'Open the website', name);
  const err = await deliver(to, `[Test] ${name} email notifications`, html, `Test email from ${name}. It works.`);
  await run('INSERT INTO att_email_log (at,event,recipients,subject,ok,error) VALUES (?,?,?,?,?,?)', [now(), 'test', to.join(', '), 'Test email', err === null ? 1 : 0, err ?? '']);
  return { ok: err === null, error: err, to };
};

/* ---------- CSV export ---------- */
const hrs = (s: number) => (s / 3600).toFixed(2);
const csv = (name: string, head: string[], data: any[][]) => {
  const cell = (x: any) => { let s = x == null ? '' : String(x); if (/^[=+\-@\t\r]/.test(s) && isNaN(Number(s))) s = "'" + s; return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  return new Response('﻿' + [head, ...data].map(l => l.map(cell).join(',')).join('\r\n'), { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="nurkidz-${name}.csv"` } });
};
const exportCsv: Handler = async c => {
  const me = requireAdmin(c), type = q(c, 'type');
  if (['tracked', 'activities', 'projects'].includes(type)) { const [from, to] = range(c), g: any = await graphData(from, to);
    if (type === 'tracked') return csv(`tracked-hours-${from}-to-${to}`, ['Date', 'Worked hours', 'Break hours', 'Overtime hours', 'Holiday'], g.daily.map((d: any) => [d.date, hrs(d.worked), hrs(d.break), hrs(d.overtime), d.holiday ?? '']));
    return csv(`${type}-${from}-to-${to}`, ['Name', 'Hours'], g[type].map((x: any) => [x.name, hrs(x.seconds)])); }
  if (type === 'leaves') { const [from, to] = range(c); return csv(`leave-${from}-to-${to}`, ['Name', 'Leave type', 'Start', 'End', 'Days', 'Status', 'Supervisor approval', 'HR approval', 'Reason'], (await leaveList(me, from, to, true)).map(l => [l.name, l.type, l.start_date, l.end_date, l.days, l.status, l.sup_status, l.hr_status, l.reason])); }
  if (type === 'exit') return csv('exit-permission', ['Date', 'Name', 'Start', 'End', 'Purpose', 'Supervisor', 'Supervisor approval', 'HR approval', 'Doctor stamp', 'Status', 'Decided at', 'Note'], (await exitRows()).map(e => [e.exit_date, e.name, e.start_time, e.end_time, e.purpose, e.supervisor_now ?? e.supervisor_name, e.sup_status, e.hr_status, Number(e.has_doctor_note) ? 'Yes' : 'No', e.status, e.admin_at ?? '', e.hr_note || e.sup_note || e.admin_note]));
  if (type === 'status') return csv('team-status', ['Name', 'Position', 'Branch', 'Status', 'Since'], (await teamStatus()).map(t => [t.name, t.position, t.branch ?? '', t.state, t.since ?? '']));
  if (type === 'timesheet' || type === 'approvals') { const w = await weekData(weekStart(checkDate(q(c, 'week', today()))));
    if (type === 'timesheet') return csv(`timesheet-week-${w.start}`, ['Name', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Total hours', 'Overtime hours'], w.members.map((m: any) => [m.name, ...m.days.map((d: any) => hrs(d.total)), hrs(m.total), hrs(m.overtime)]));
    return csv(`approvals-week-${w.start}`, ['Name', 'Total hours', 'Overtime hours', 'Projects', 'Status', 'Note', 'Decided by'], w.members.map((m: any) => [m.name, hrs(m.total), hrs(m.overtime), Object.entries(m.projects).map(([k, v]) => `${k}: ${hrs(v as number)}`).join('; '), m.approval?.status ?? 'pending', m.approval?.note ?? '', m.approval?.by_name ?? ''])); }
  if (type === 'balances') { const year = String(Number(q(c, 'year', today().slice(0, 4)))), b = await balanceTable(year), data: any[][] = [];
    for (const m of b.members) for (const t of b.types) { const x = (m.balances as any)[t.id]; data.push([m.name, t.name, x.entitled, x.used, x.pending, x.left ?? 'No limit']); }
    return csv(`leave-balances-${year}`, ['Name', 'Leave type', 'Allowance', 'Used', 'Pending', 'Left'], data); }
  if (type === 'people') return csv('members', ['Staff ID', 'Name', 'Username', 'Role', 'Active', 'Email', 'Phone', 'IC no', 'Position', 'Branch', 'Schedule', 'Join date', 'Emergency contact', 'Emergency phone'],
    (await rows('SELECT u.*, b.name AS branch, s.name AS schedule FROM att_users u LEFT JOIN att_branches b ON b.id=u.branch_id LEFT JOIN att_schedules s ON s.id=u.schedule_id ORDER BY lower(u.full_name)')).map(u => [u.staff_code, u.full_name, u.username, u.role, Number(u.active) ? 'Yes' : 'No', u.email, u.phone, u.ic_no, u.position, u.branch ?? '', u.schedule ?? '', u.join_date, u.emergency_name, u.emergency_phone]));
  if (LISTS[type]) return csv(type.replace(/_/g, '-'), LISTS[type], (await rows(`SELECT * FROM ${TABLE(type)} ORDER BY id`)).map(r => LISTS[type].map(k => r[k])));
  if (type === 'organization') return csv('organization', ['Field', 'Value'], (await rows("SELECT key, value FROM att_organization WHERE key NOT LIKE 'smtp\\_%'")).map(r => [r.key, r.value]));
  fail('Unknown export');
};
export const ADMIN_ROUTES: Record<string, ['GET' | 'POST', Handler]> = {
  settings: ['GET', settings], item_save: ['POST', itemSave], item_delete: ['POST', itemDelete], org_save: ['POST', orgSave], sysettings_save: ['POST', sysettingsSave],
  notify_get: ['GET', notifyGet], recipient_save: ['POST', recipientSave], recipient_delete: ['POST', recipientDelete], notify_settings_save: ['POST', notifySettingsSave], notify_test: ['POST', notifyTest], export: ['GET', exportCsv],
};
