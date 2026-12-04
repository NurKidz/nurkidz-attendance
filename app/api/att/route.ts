// ===== ATTENDANCE API (replaces website/public/api.php). The browser files in /public are unchanged. =====
import { NextRequest, NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { rows, row, val, run, begin, finish, ApiError, fail, now, today, addDays, weekStart, epoch, nowSecs, checkDate, sign, unsign, rand, same } from '@/lib/server';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const ROLES_CAN_APPLY_LEAVE = ['admin', 'staff'];
const ONLINE_SECONDS = 120, SESSION_DAYS = 14;
type Ctx = { req: NextRequest; body: any; sess: any; changed: boolean; user: any | null };

/* ---------- small helpers (same behaviour as util.php / auth.php) ---------- */
const str = (c: Ctx, k: string, required = false, max = 500) => {
  const v = typeof c.body[k] === 'string' || typeof c.body[k] === 'number' ? String(c.body[k]).trim() : '';
  if (required && v === '') fail('Please fill in: ' + k.replace(/_/g, ' '));
  if (v.length > max) fail('Text is too long: ' + k.replace(/_/g, ' '));
  return v;
};
const int = (c: Ctx, k: string) => Math.trunc(Number(c.body[k] ?? 0)) || 0;
const checkUsername = (u: string) => { if (!/^[A-Za-z0-9._-]{3,40}$/.test(u)) fail('Username: 3-40 letters, numbers, dot, dash or underscore'); };
const checkPassword = (p: string) => {
  if (p.length < 8 || !/[A-Za-z]/.test(p) || !/\d/.test(p)) fail('Password needs at least 8 characters with letters and numbers');
  if (p.length > 72) fail('Password is too long (maximum 72 characters)');
};
const isHr = (u: any) => u.role === 'admin' || !!u.is_hr;
const isSupervisor = (u: any) => u.role === 'admin' || !!u.is_supervisor;
const isApprover = (u: any) => isHr(u) || isSupervisor(u);
const setting = async (k: string, d = '') => (await val('SELECT value FROM att_organization WHERE key=?', [k])) ?? d;
const maxShiftSecs = async () => Math.max(1, Number(await setting('max_shift_hours', '18'))) * 3600;

async function me(c: Ctx) {
  if (!c.sess.uid) return null;
  const u = await row('SELECT * FROM att_users WHERE id=? AND active=1', [c.sess.uid]);
  return u && u.session_version == (c.sess.ver ?? 0) ? u : null;
}
const requireLogin = (c: Ctx) => c.user ?? fail('Please log in', 401);
const requireAdmin = (c: Ctx) => { const u = requireLogin(c); if (u.role !== 'admin') fail('Only admin can do this', 403); return u; };
async function signIn(c: Ctx, u: any) {
  c.sess = { csrf: rand(), uid: u.id, ver: u.session_version, exp: nowSecs() + SESSION_DAYS * 86400 }; c.changed = true;
  await run('UPDATE att_users SET last_seen=?, signed_out=0 WHERE id=?', [nowSecs(), u.id]);
}
const publicMe = (u: any) => u && ({
  id: u.id, full_name: u.full_name, username: u.username, role: u.role, must_change_password: !!u.must_change_password,
  can_apply_leave: ROLES_CAN_APPLY_LEAVE.includes(u.role), is_supervisor: !!u.is_supervisor, is_hr: !!u.is_hr,
  is_approver: isApprover(u), can_record_exit: isApprover(u) });
const badgeCounts = async (_u: any) => ({ leave: 0, exit: 0 });   // leave + exit permission arrive in the next phase

/* ---------- clock state (timecalc.php: user_state) ---------- */
function stateOf(e: any, maxs: number) {
  if (!e || e.type === 'out') return { state: 'out', since: e?.at ?? null };
  if (nowSecs() - epoch(e.at) > maxs) return { state: 'out', since: null };
  return { state: e.type === 'break_start' ? 'break' : 'in', since: e.at };
}
async function teamStatus() {
  const maxs = await maxShiftSecs();
  const last = await rows('SELECT DISTINCT ON (user_id) user_id, type, at FROM att_time_entries ORDER BY user_id, at DESC, id DESC');
  const byUser = new Map(last.map(e => [e.user_id, e]));
  const users = await rows(`SELECT u.id, u.full_name, u.position, b.name AS branch FROM att_users u LEFT JOIN att_branches b ON b.id=u.branch_id WHERE u.active=1 ORDER BY lower(u.full_name)`);
  return users.map(u => { const s = stateOf(byUser.get(u.id), maxs); return { id: u.id, name: u.full_name, position: u.position, branch: u.branch, state: s.state, since: s.since }; });
}

/* ---------- actions ---------- */
type Handler = (c: Ctx) => Promise<any>;

const session: Handler = async c => {
  const needs = !(await val("SELECT COUNT(*) FROM att_users WHERE role='admin'"));
  const u = c.user;
  return { user: publicMe(u), needs_setup: needs, csrf: c.sess.csrf, server_time: nowSecs(),
    app: { name: await setting('app_name', 'Nurkidz Attendance'), exit_form_url: await setting('exit_form_url') }, badges: u ? await badgeCounts(u) : null };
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
    holiday: (await val('SELECT name FROM att_holidays WHERE date=?', [td])) || null, badges: await badgeCounts(u), team: await teamStatus(),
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
  await run('INSERT INTO att_time_entries (user_id, type, at, activity_id, project_id) VALUES (?,?,?,?,?)', [u.id, type, now(), a, p]);   // database trigger updates daily hours for payroll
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
  return { people: out, branches: await rows('SELECT id, name FROM att_branches'), schedules: await rows('SELECT id, name FROM att_schedules') };
};

const personSave: Handler = async c => {
  const m = requireAdmin(c), id = int(c, 'id'), role = str(c, 'role', true);
  if (!['admin', 'staff', 'user'].includes(role)) fail('Invalid role');
  const f: any = { staff_code: str(c, 'staff_code', false, 30), full_name: str(c, 'full_name', true, 100), username: str(c, 'username', true, 40), role,
    active: c.body.active ? 1 : 0, email: str(c, 'email', false, 120), phone: str(c, 'phone', false, 30), ic_no: str(c, 'ic_no', false, 30),
    position: str(c, 'position', false, 80), join_date: str(c, 'join_date'), branch_id: int(c, 'branch_id') || null, schedule_id: int(c, 'schedule_id') || null,
    basic_salary: Math.max(0, Number(c.body.basic_salary ?? 0)) || 0, emergency_name: str(c, 'emergency_name', false, 100), emergency_phone: str(c, 'emergency_phone', false, 30),
    is_supervisor: c.body.is_supervisor ? 1 : 0, is_hr: c.body.is_hr ? 1 : 0, supervisor_id: int(c, 'supervisor_id') || null };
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
  await run('SELECT att_link_employees()').catch(() => {});   // link to the payroll employee (IC number, then exact name)
  return { ok: true };
};

const personDelete: Handler = async c => {
  const m = requireAdmin(c), id = int(c, 'id');
  if (id === m.id) fail('You cannot delete your own account');
  await run('DELETE FROM att_users WHERE id=?', [id]); return { ok: true };
};

/* ---------- Dashboard support: settings, holidays/leave list, hours graph ---------- */
const range = (c: Ctx): [string, string] => {
  const q = c.req.nextUrl.searchParams, from = checkDate(q.get('from') || today()), to = checkDate(q.get('to') || from);
  if (to < from || (Date.parse(to) - Date.parse(from)) / 86400000 > 370) fail('Invalid date range');
  return [from, to];
};
const settings: Handler = async c => {
  const m = requireLogin(c); const org: any = {};
  for (const r of await rows('SELECT key, value FROM att_organization')) if (m.role === 'admin' || !r.key.startsWith('smtp_')) org[r.key] = r.value;
  delete org.smtp_pass;   // secrets never leave the server
  return { schedules: await rows('SELECT * FROM att_schedules ORDER BY id'), holidays: await rows('SELECT * FROM att_holidays ORDER BY date'),
    branches: await rows('SELECT * FROM att_branches ORDER BY id'), activities: await rows('SELECT * FROM att_activities ORDER BY name'),
    projects: await rows('SELECT * FROM att_projects ORDER BY name'), leave_types: await rows('SELECT * FROM att_leave_types ORDER BY id'),
    organization: org, member_count: Number(await val('SELECT COUNT(*) FROM att_users WHERE active=1')) };
};
const leaveFeed: Handler = async c => {   // leave requests arrive in the next update; holidays work now
  requireLogin(c); const [from, to] = range(c);
  return { leaves: [], holidays: await rows('SELECT * FROM att_holidays WHERE date BETWEEN ? AND ? ORDER BY date', [from, to]) };
};
const graphs: Handler = async c => {
  requireLogin(c); const [from, to] = range(c);
  const sum = new Map((await rows(`SELECT day::text AS d, SUM(worked_s) AS w, SUM(break_s) AS b, SUM(overtime_s) AS o FROM att_daily_summary WHERE day BETWEEN ?::date AND ?::date GROUP BY day`, [from, to])).map(r => [r.d, r]));
  const hol = new Map((await rows('SELECT date, name FROM att_holidays WHERE date BETWEEN ? AND ?', [from, to])).map(r => [r.date, r.name]));
  const daily: any[] = []; for (let d = from; d <= to; d = addDays(d, 1)) { const r: any = sum.get(d); daily.push({ date: d, worked: Number(r?.w ?? 0), break: Number(r?.b ?? 0), overtime: Number(r?.o ?? 0), holiday: hol.get(d) ?? null }); }
  return { daily, activities: [], projects: [] };   // activity / project totals come in the next update
};

const ping: Handler = async () => {
  try { return { ok: true, database: 'connected', time: await val('SELECT now()::text'), att_tables: Number(await val("SELECT COUNT(*) FROM pg_tables WHERE tablename LIKE 'att\\_%'")), session_secret: !!process.env.SESSION_SECRET }; }
  catch (e: any) { return { ok: false, database: 'FAILED', reason: String(e?.message || e).replace(/postgres(ql)?:\/\/\S+/g, '[hidden]') }; }
};
const ROUTES: Record<string, ['GET' | 'POST', Handler]> = {
  ping: ['GET', ping],
  session: ['GET', session], setup: ['POST', setup], login: ['POST', login], logout: ['POST', logout], presence: ['GET', presence],
  change_password: ['POST', changePassword], home: ['GET', home], clock: ['POST', clock],
  people: ['GET', people], settings: ['GET', settings], leave_feed: ['GET', leaveFeed], graphs: ['GET', graphs], person_save: ['POST', personSave], person_delete: ['POST', personDelete],
};

/* ---------- entry point ---------- */
async function handleInner(req: NextRequest, method: 'GET' | 'POST') {
  const action = req.nextUrl.searchParams.get('action') || '';
  let c: Ctx = { req, body: {}, sess: unsign(req.cookies.get('nk')?.value), changed: false, user: null };
  if (!c.sess) { c.sess = { csrf: rand(), exp: nowSecs() + SESSION_DAYS * 86400 }; c.changed = true; }
  let res: NextResponse;
  try {
    const route = ROUTES[action];
    if (!route) fail('This part of the website is being moved to the new server and will be added in the next update.', 501);
    if (route[0] !== method) fail('Unknown request', 404);
    if (method === 'POST') c.body = await req.json().catch(() => ({}));
    c.user = await me(c);
    if (method === 'POST' && !same(c.sess.csrf, req.headers.get('x-csrf-token') || '')) fail('Your page is out of date. Please refresh.', 419);
    if (c.user?.must_change_password && !['session', 'change_password', 'logout', 'login'].includes(action)) fail('Please change your temporary password first', 403);
    if (c.user && action !== 'logout' && nowSecs() - Number(c.user.last_seen ?? 0) >= 30) await run('UPDATE att_users SET last_seen=?, signed_out=0 WHERE id=?', [nowSecs(), c.user.id]);
    res = NextResponse.json(await route[1](c));
  } catch (e: any) {
    const known = e instanceof ApiError; if (!known) console.error(e);
    res = NextResponse.json({ error: known ? e.message : 'Server problem. Please try again, or check the Vercel logs.' }, { status: known ? e.code : 500 });
  }
  if (c.changed) res.cookies.set('nk', sign(c.sess), { httpOnly: true, secure: true, sameSite: 'lax', path: '/', maxAge: SESSION_DAYS * 86400 });
  res.headers.set('Cache-Control', 'no-store');
  return res;
}
async function handle(req: NextRequest, method: 'GET' | 'POST') { begin(); try { return await handleInner(req, method); } finally { await finish(); } }
export const GET = (r: NextRequest) => handle(r, 'GET');
export const POST = (r: NextRequest) => handle(r, 'POST');
