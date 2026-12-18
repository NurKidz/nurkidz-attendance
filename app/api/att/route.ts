// ===== ATTENDANCE API (replaces website/public/api.php). The browser files in /public are unchanged. =====
import { NextRequest, NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { rows, row, val, run, begin, finish, isDbDown, resetSql, ApiError, fail, now, today, weekStart, nowSecs, checkDate, sign, unsign, rand, same } from '@/lib/server';
import { Ctx, Handler, str, int, checkUsername, checkPassword, isApprover, requireLogin, requireAdmin, setting, maxShiftSecs, isEmail, q } from '@/lib/ctx';
import { stateOf, teamStatus } from '@/lib/state';
import { LEAVE_ROUTES, badgeCounts } from '@/lib/h_leave';
import { TIME_ROUTES } from '@/lib/h_time';
import { EXIT_ROUTES } from '@/lib/h_exit';
import { PORTAL_ROUTES, allDepartments, savePersonDepts, checkDepts } from '@/lib/h_portal';
import { ADMIN_ROUTES } from '@/lib/h_admin';
import { PAYSLIP_ROUTES } from '@/lib/h_payslips';
import { PAGE_ROUTES, menuPages } from '@/lib/h_pages';
import { IMPORT_ROUTES } from '@/lib/h_import';
import { geoCheck, geoInfo, geoReady } from '@/lib/geo';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 30;

const ROLES_CAN_APPLY_LEAVE = ['admin', 'staff'];
const ONLINE_SECONDS = 120, SESSION_DAYS = 14;

async function me(c: Ctx) {
  if (!c.sess.uid) return null;
  const u = await row('SELECT * FROM att_users WHERE id=? AND active=1', [c.sess.uid]);
  return u && u.session_version == (c.sess.ver ?? 0) ? u : null;
}
async function signIn(c: Ctx, u: any) {
  c.sess = { csrf: rand(), uid: u.id, ver: u.session_version, exp: nowSecs() + SESSION_DAYS * 86400 }; c.changed = true;
  await run('UPDATE att_users SET last_seen=?, signed_out=0 WHERE id=?', [nowSecs(), u.id]);
}
const publicMe = (u: any) => u && ({
  id: u.id, full_name: u.full_name, username: u.username, role: u.role, must_change_password: !!u.must_change_password,
  can_apply_leave: ROLES_CAN_APPLY_LEAVE.includes(u.role), is_supervisor: !!u.is_supervisor, is_hr: !!u.is_hr,
  is_approver: isApprover(u), can_record_exit: isApprover(u) });

/* ---------- actions ---------- */

const session: Handler = async c => {
  const needs = !(await val("SELECT COUNT(*) FROM att_users WHERE role='admin'"));
  const u = c.user;
  return { user: publicMe(u), needs_setup: needs, csrf: c.sess.csrf, server_time: nowSecs(),
    app: { name: await setting('app_name', 'Nurkidz Attendance'), exit_form_url: await setting('exit_form_url') }, badges: u ? await badgeCounts(u) : null, custom_pages: u && !u.must_change_password ? await menuPages(u) : [] };
};

const setup: Handler = async c => {
  if (await val("SELECT COUNT(*) FROM att_users WHERE role='admin'")) fail('Setup is already done', 403);
  const code = (process.env.SETUP_CODE || '').toUpperCase();
  if (!code || !same(code, str(c, 'setup_code', true).toUpperCase())) { await new Promise(r => setTimeout(r, 1000)); fail('Wrong setup code', 403); }
  const name = str(c, 'full_name', true, 100), user = str(c, 'username', true, 40), pass = String(c.body.password ?? '');
  checkUsername(user); checkPassword(pass);
  const u = await row(`INSERT INTO att_users (full_name, username, password_hash, role, schedule_id) VALUES (?,?,?,'admin',(SELECT MIN(id) FROM att_schedules)) RETURNING *`, [name, user, bcrypt.hashSync(pass, 10)]);
  await signIn(c, u); c.user = u;
  return session(c);
};

const login: Handler = async c => {
  const name = str(c, 'username', true, 40).toLowerCase(), pass = String(c.body.password ?? '');
  const ip = (c.req.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'unknown';
  await run('DELETE FROM att_login_attempts WHERE at < ?', [nowSecs() - 900]);
  if (Number(await val('SELECT COUNT(*) FROM att_login_attempts WHERE username=? AND ip=?', [name, ip])) >= 5) fail('Too many wrong tries. Please wait 15 minutes.', 429);
  const u = await row('SELECT * FROM att_users WHERE lower(username)=? AND active=1', [name]);
  if (!u || !bcrypt.compareSync(pass, u.password_hash)) { await run('INSERT INTO att_login_attempts VALUES (?,?,?)', [name, ip, nowSecs()]); fail('Wrong username or password', 401); }
  await run('DELETE FROM att_login_attempts WHERE username=? AND ip=?', [name, ip]);
  await signIn(c, u); c.user = u;
  return session(c);
};

const logout: Handler = async c => {
  if (c.sess.uid) await run('UPDATE att_users SET last_seen=?, signed_out=1 WHERE id=?', [nowSecs(), c.sess.uid]);
  c.sess = { csrf: rand(), exp: nowSecs() + SESSION_DAYS * 86400 }; c.changed = true; return { ok: true };
};

const presence: Handler = async c => {
  const m = requireLogin(c);
  const list = await rows('SELECT id, last_seen, signed_out FROM att_users' + (m.role === 'admin' ? '' : ' WHERE active=1'));
  const users: any = {}; for (const u of list) users[u.id] = [u.last_seen === null ? null : Number(u.last_seen), Number(u.signed_out)];
  return { now: nowSecs(), online_seconds: ONLINE_SECONDS, users };
};

const changePassword: Handler = async c => {
  const u = requireLogin(c), nw = String(c.body.new_password ?? '');
  if (!bcrypt.compareSync(String(c.body.current_password ?? ''), u.password_hash)) fail('Current password is wrong');
  checkPassword(nw);
  if (bcrypt.compareSync(nw, u.password_hash)) fail('Choose a different password');
  const n = await row('UPDATE att_users SET password_hash=?, must_change_password=0, session_version=session_version+1 WHERE id=? RETURNING *', [bcrypt.hashSync(nw, 10), u.id]);
  await signIn(c, n); c.user = n;
  return session(c);
};

const home: Handler = async c => {
  const u = requireLogin(c), td = today(), maxs = await maxShiftSecs();
  const last = await row('SELECT type, at FROM att_time_entries WHERE user_id=? ORDER BY at DESC, id DESC LIMIT 1', [u.id]);
  const s = stateOf(last, maxs);
  await run('SELECT att_recalc(?, ?::date)', [u.id, td]);     // includes time running right now
  const sum = await row('SELECT COALESCE(SUM(worked_s+overtime_s),0) AS worked, COALESCE(SUM(break_s),0) AS brk FROM att_daily_summary WHERE user_id=? AND day=?::date', [u.id, td]);
  return { state: s.state, since: s.since, server_time: nowSecs(), today: { worked: Number(sum.worked), break: Number(sum.brk) },
    events: await rows('SELECT type, at FROM att_time_entries WHERE user_id=? AND at>=? ORDER BY at, id', [u.id, `${td} 00:00:00`]),
    holiday: (await val('SELECT name FROM att_holidays WHERE date=?', [td])) || null, badges: await badgeCounts(u), team: await teamStatus(), geo: await geoInfo(u),
    activities: await rows('SELECT id, name FROM att_activities ORDER BY name'), projects: await rows('SELECT id, name FROM att_projects ORDER BY name') };
};

const clock: Handler = async c => {
  const u = requireLogin(c), type = str(c, 'type', true, 20), maxs = await maxShiftSecs();
  const last = await row('SELECT type, at FROM att_time_entries WHERE user_id=? ORDER BY at DESC, id DESC LIMIT 1', [u.id]);
  const allowed: any = { out: ['in'], in: ['break_start', 'out'], break: ['break_end', 'out'] };
  if (!allowed[stateOf(last, maxs).state].includes(type)) fail('Your status has changed. Please refresh the page.', 409);
  const a = type === 'in' ? int(c, 'activity_id') || null : null, p = type === 'in' ? int(c, 'project_id') || null : null;
  if (a && !(await val('SELECT 1 FROM att_activities WHERE id=?', [a]))) fail('Activity not found');
  if (p && !(await val('SELECT 1 FROM att_projects WHERE id=?', [p]))) fail('Project not found');
  const g = await geoCheck(c, u);   // null when the location check is off (or SQL 12 not run yet)
  if (g) await run('INSERT INTO att_time_entries (user_id, type, at, activity_id, project_id, geo_lat, geo_lng, geo_acc, geo_dist, geo_site) VALUES (?,?,?,?,?,?,?,?,?,?)', [u.id, type, now(), a, p, g.geo_lat, g.geo_lng, g.geo_acc, g.geo_dist, g.geo_site]);
  else await run('INSERT INTO att_time_entries (user_id, type, at, activity_id, project_id) VALUES (?,?,?,?,?)', [u.id, type, now(), a, p]);   // database trigger updates daily hours for payroll
  await run('DELETE FROM att_approvals WHERE user_id=? AND week_start=?', [u.id, weekStart(today())]);
  return home(c);
};

/* ---------- People ---------- */
const people: Handler = async c => {
  const m = requireLogin(c);
  const list = await rows(`SELECT u.*, b.name AS branch, s.name AS schedule FROM att_users u LEFT JOIN att_branches b ON b.id=u.branch_id LEFT JOIN att_schedules s ON s.id=u.schedule_id ORDER BY u.active DESC, lower(u.full_name)`);
  const pub = ['id', 'staff_code', 'full_name', 'role', 'active', 'email', 'position', 'branch', 'schedule'];
  const out: any[] = [];
  for (let u of list) {
    delete u.password_hash; delete u.session_version;
    if (m.role !== 'admin') { if (!u.active) continue; if (u.id !== m.id) u = Object.fromEntries(pub.map(k => [k, u[k]])); }
    out.push(u);
  }
  // Departments (empty lists if 11_departments.sql has not been run yet)
  const departments = await allDepartments(), byUser: Record<number, number[]> = {};
  if (departments.length) { try { for (const r of await rows('SELECT user_id, department_id FROM att_user_departments')) (byUser[Number(r.user_id)] ??= []).push(Number(r.department_id)); } catch {} }
  const nameOf = new Map(departments.map(d => [Number(d.id), d.name]));
  for (const u of out) { const ids = byUser[Number(u.id)] ?? []; u.dept_ids = ids; u.dept_names = ids.map(i => nameOf.get(i)).filter(Boolean); }
  return { people: out, departments, branches: await rows('SELECT id, name FROM att_branches'), schedules: await rows('SELECT id, name FROM att_schedules') };
};

const parseExtra = (t: string) => { const o: any = {}; for (const line of t.split(/\r?\n/)) { const i = line.indexOf(':'); if (i < 1) continue; const k = line.slice(0, i).trim().slice(0, 60), v = line.slice(i + 1).trim().slice(0, 300); if (k) o[k] = v; } return o; };
const personSave: Handler = async c => {
  const m = requireAdmin(c), id = int(c, 'id'), role = str(c, 'role', true);
  if (!['admin', 'staff', 'user'].includes(role)) fail('Invalid role');
  const f: any = { staff_code: str(c, 'staff_code', false, 30), full_name: str(c, 'full_name', true, 100), username: str(c, 'username', true, 40), role,
    active: c.body.active ? 1 : 0, email: str(c, 'email', false, 120), phone: str(c, 'phone', false, 30), ic_no: str(c, 'ic_no', false, 30),
    position: str(c, 'position', false, 80), join_date: str(c, 'join_date'), branch_id: int(c, 'branch_id') || null, schedule_id: int(c, 'schedule_id') || null,
    basic_salary: Math.max(0, Number(c.body.basic_salary ?? 0)) || 0, emergency_name: str(c, 'emergency_name', false, 100), emergency_phone: str(c, 'emergency_phone', false, 30),
    is_supervisor: c.body.is_supervisor ? 1 : 0, is_hr: c.body.is_hr ? 1 : 0, supervisor_id: int(c, 'supervisor_id') || null };
  const extra = parseExtra(str(c, 'extra', false, 3000));
  if (f.supervisor_id && (f.supervisor_id === id || !(await val('SELECT 1 FROM att_users WHERE id=?', [f.supervisor_id])))) fail('Please choose a different supervisor');
  checkUsername(f.username);
  if (f.join_date !== '') checkDate(f.join_date);
  if (f.email !== '' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email)) fail('Email is not valid');
  if (!id && f.email === '') fail('Please fill in the email. Leave and exit permission notifications are sent to it.');
  if (f.branch_id && !(await val('SELECT 1 FROM att_branches WHERE id=?', [f.branch_id]))) fail('Branch not found');
  if (f.schedule_id && !(await val('SELECT 1 FROM att_schedules WHERE id=?', [f.schedule_id]))) fail('Schedule not found');
  const pass = String(c.body.password ?? '');
  if (!id && pass === '') fail('Please set a temporary password');
  if (pass !== '') checkPassword(pass);
  if (await val('SELECT 1 FROM att_users WHERE lower(username)=lower(?) AND id<>?', [f.username, id])) fail('This username is already used');
  await checkDepts('att_user_departments', c.body.dept_ids);
  const keys = Object.keys(f), vals = keys.map(k => f[k]);
  if (id) {
    if (!(await val('SELECT 1 FROM att_users WHERE id=?', [id]))) fail('Member not found', 404);
    if (id === m.id && (f.role !== 'admin' || !f.active)) fail('You cannot remove your own admin access');
    if (pass !== '' && id === m.id) fail('To change your own password, use "My password" in the menu');
    await run(`UPDATE att_users SET ${keys.map(k => k + '=?').join(',')} WHERE id=?`, [...vals, id]);
    if (pass !== '') await run('UPDATE att_users SET password_hash=?, must_change_password=1, session_version=session_version+1 WHERE id=?', [bcrypt.hashSync(pass, 10), id]);
  } else {
    await run(`INSERT INTO att_users (${keys.join(',')}, password_hash, must_change_password) VALUES (${keys.map(() => '?').join(',')}, ?, 1)`, [...vals, bcrypt.hashSync(pass, 10)]);
  }
  await run('UPDATE att_users SET custom=?::jsonb WHERE username=?', [JSON.stringify(extra), f.username]);
  if (Array.isArray(c.body.dept_ids)) await savePersonDepts(Number(await val('SELECT id FROM att_users WHERE username=?', [f.username])), c.body.dept_ids);   // departments only when the form sent them
  if (c.body.geo_exempt !== undefined && await geoReady()) await run('UPDATE att_users SET geo_exempt=? WHERE username=?', [c.body.geo_exempt && c.body.geo_exempt !== '0' ? 1 : 0, f.username]);   // only when the form sent it
  await run('SELECT att_link_employees()').catch(() => {});   // link to the payroll employee (IC number, then exact name)
  return { ok: true };
};

const personDelete: Handler = async c => {
  const m = requireAdmin(c), id = int(c, 'id');
  if (id === m.id) fail('You cannot delete your own account');
  await run('DELETE FROM att_users WHERE id=?', [id]); return { ok: true };
};

const ping: Handler = async () => {
  try { return { ok: true, database: 'connected', time: await val('SELECT now()::text'), att_tables: Number(await val("SELECT COUNT(*) FROM pg_tables WHERE tablename LIKE 'att\\_%'")), session_secret: !!process.env.SESSION_SECRET }; }
  catch (e: any) { return { ok: false, database: 'FAILED', reason: String(e?.message || e).replace(/postgres(ql)?:\/\/\S+/g, '[hidden]') }; }
};
const ROUTES: Record<string, ['GET' | 'POST', Handler]> = {
  ping: ['GET', ping],
  session: ['GET', session], setup: ['POST', setup], login: ['POST', login], logout: ['POST', logout], presence: ['GET', presence],
  change_password: ['POST', changePassword], home: ['GET', home], clock: ['POST', clock],
  people: ['GET', people], person_save: ['POST', personSave], person_delete: ['POST', personDelete],
  ...LEAVE_ROUTES, ...TIME_ROUTES, ...EXIT_ROUTES, ...PORTAL_ROUTES, ...ADMIN_ROUTES, ...PAYSLIP_ROUTES, ...PAGE_ROUTES, ...IMPORT_ROUTES,
};

/* ---------- several reads in ONE request (one function start, one database connection) ---------- */
// The page used to send 5 to 14 separate requests when it opened. Each one started its own server function and its own database connection,
// which made the free Supabase pool queue up after a few pages. Now the browser sends them together and they are answered one after another here.
const batch: Handler = async c => {
  let list: any; try { list = JSON.parse(q(c, 'calls')); } catch { fail('Bad request'); }
  if (!Array.isArray(list) || list.length < 1 || list.length > 8) fail('Bad request');
  const out: any[] = [];
  for (const it of list) {
    const [name, params] = Array.isArray(it) ? it : [], r = ROUTES[String(name)];
    if (!r || r[0] !== 'GET' || name === 'batch') { out.push({ ok: false, error: 'Unknown request' }); continue; }
    const u = new URL(c.req.url); u.search = ''; u.searchParams.set('action', String(name)); for (const [k, v] of Object.entries(params || {})) u.searchParams.set(k, String(v));
    const sub: Ctx = Object.assign(Object.create(c), { req: new NextRequest(u, { headers: c.req.headers }) });
    try { const d = await r[1](sub); out.push(d instanceof Response ? { ok: false, error: 'Not available in a batch' } : { ok: true, data: d }); }
    catch (e: any) { if (!(e instanceof ApiError)) { if (isDbDown(e)) throw e; console.error(e); } out.push({ ok: false, error: e instanceof ApiError ? e.message : 'Server problem. Please try again.' }); }
    if (sub.changed) c.changed = true;
  }
  return { results: out };
};
ROUTES.batch = ['GET', batch];

/* ---------- entry point ---------- */
async function handleInner(req: NextRequest, method: 'GET' | 'POST') {
  const action = req.nextUrl.searchParams.get('action') || '';
  let c: Ctx = { req, body: {}, sess: unsign(req.cookies.get('nk')?.value), changed: false, user: null };
  if (!c.sess) { c.sess = { csrf: rand(), exp: nowSecs() + SESSION_DAYS * 86400 }; c.changed = true; }
  let res: NextResponse;
  try {
    const route = ROUTES[action];
    if (!route) fail('Unknown request', 404);
    if (route[0] !== method) fail('Unknown request', 404);
    if (method === 'POST') c.body = await req.json().catch(() => ({}));
    c.user = await me(c);
    if (method === 'POST' && !same(c.sess.csrf, req.headers.get('x-csrf-token') || '')) fail('Your page is out of date. Please refresh.', 419);
    if (c.user?.must_change_password && !['session', 'change_password', 'logout', 'login'].includes(action)) fail('Please change your temporary password first', 403);
    if (c.user && action !== 'logout' && nowSecs() - Number(c.user.last_seen ?? 0) >= 30) await run('UPDATE att_users SET last_seen=?, signed_out=0 WHERE id=?', [nowSecs(), c.user.id]);
    const out = await route[1](c); res = out instanceof Response ? new NextResponse(out.body, { status: out.status, headers: out.headers }) : NextResponse.json(out);
  } catch (e: any) {
    const known = e instanceof ApiError; if (!known) console.error(e);
    if (!known && isDbDown(e)) { res = NextResponse.json({ error: 'The database is busy. Please try again in a moment.' }, { status: 503 }); res.headers.set('x-db-down', '1'); }
    else res = NextResponse.json({ error: known ? e.message : 'Server problem. Please try again, or check the Vercel logs.' }, { status: known ? e.code : 500 });
  }
  if (c.changed) res.cookies.set('nk', sign(c.sess), { httpOnly: true, secure: true, sameSite: 'lax', path: '/', maxAge: SESSION_DAYS * 86400 });
  if (!res.headers.has('Cache-Control')) res.headers.set('Cache-Control', 'no-store');
  return res;
}
async function handle(req: NextRequest, method: 'GET' | 'POST') {
  begin();
  try {
    const res = await handleInner(req, method);
    // reads are safe to repeat: if the database did not answer, start a fresh connection and try once more
    if (method === 'GET' && res.headers.get('x-db-down')) { await resetSql(); return await handleInner(req, method); }
    return res;
  } finally { await finish(); }
}
export const GET = (r: NextRequest) => handle(r, 'GET');
export const POST = (r: NextRequest) => handle(r, 'POST');
