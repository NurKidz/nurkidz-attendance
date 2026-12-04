// ===== TIMESHEETS, APPROVALS, CLOCK CORRECTIONS, GRAPHS =====
import { rows, row, val, run, fail, now, today, addDays, weekStart, checkDate } from '@/lib/server';
import { Handler, str, int, q, requireLogin, requireAdmin, range, dateList } from '@/lib/ctx';
import { summarize } from '@/lib/timecalc';
import { leaveList } from '@/lib/h_leave';

export const activeUsers = () => rows(`SELECT u.id, u.full_name, u.position, u.schedule_id, u.branch_id, b.name AS branch FROM att_users u LEFT JOIN att_branches b ON b.id=u.branch_id WHERE u.active=1 ORDER BY lower(u.full_name)`);

export async function weekData(start: string) {
  const end = addDays(start, 6), users = await activeUsers(), sum = await summarize(users, start, end);
  const appr = new Map((await rows('SELECT a.*, u.full_name AS by_name FROM att_approvals a LEFT JOIN att_users u ON u.id=a.decided_by WHERE week_start=?', [start])).map(a => [a.user_id, a]));
  const leave = await rows(`SELECT r.user_id, r.start_date, r.end_date, r.half_day, t.name AS type FROM att_leave_requests r JOIN att_leave_types t ON t.id=r.leave_type_id WHERE r.status='approved' AND r.start_date<=? AND r.end_date>=?`, [end, start]);
  const projects = new Map((await rows('SELECT id, name FROM att_projects')).map(p => [Number(p.id), p.name]));
  const list = users.map(u => {
    const days: any[] = [], tot: any = { total: 0, break: 0, overtime: 0 }, pt: Record<string, number> = {}; let missing = false;
    for (const d of dateList(start, end)) {
      const v = sum.days[u.id]?.[d]; let lv: string | null = null;
      for (const l of leave) if (l.user_id == u.id && d >= l.start_date && d <= l.end_date) lv = l.type + (Number(l.half_day) ? ' (half day)' : '');
      days.push({ date: d, total: v?.total ?? 0, missing: v?.missing ?? false, leave: lv });
      if (v) { for (const k of Object.keys(tot)) tot[k] += v[k]; missing = missing || v.missing; for (const [pid, sec] of Object.entries(v.projects as Record<string, number>)) { const n = projects.get(Number(pid)) ?? 'Not selected'; pt[n] = (pt[n] ?? 0) + sec; } }
    }
    return { id: u.id, name: u.full_name, position: u.position, days, ...tot, missing, projects: pt, approval: appr.get(u.id) ?? null };
  });
  return { start, end, members: list, holidays: sum.holidays };
}
const timesheet: Handler = async c => {
  const u = requireLogin(c);
  const waiting = (await leaveList(u, '2000-01-01', '2100-12-31')).filter(l => l.status === 'pending');
  return { ...(await weekData(weekStart(checkDate(q(c, 'week', today()))))), pending_leave: waiting };
};
const approve: Handler = async c => {
  const me = requireAdmin(c), uid = int(c, 'user_id'), week = weekStart(checkDate(str(c, 'week', true))), status = str(c, 'status', true);
  if (!(await val('SELECT 1 FROM att_users WHERE id=?', [uid]))) fail('Member not found', 404);
  if (status === 'pending') await run('DELETE FROM att_approvals WHERE user_id=? AND week_start=?', [uid, week]);
  else if (['approved', 'rejected'].includes(status)) await run('INSERT INTO att_approvals (user_id, week_start, status, note, decided_by, decided_at) VALUES (?,?,?,?,?,?) ON CONFLICT (user_id, week_start) DO UPDATE SET status=EXCLUDED.status, note=EXCLUDED.note, decided_by=EXCLUDED.decided_by, decided_at=EXCLUDED.decided_at', [uid, week, status, str(c, 'note'), me.id, now()]);
  else fail('Invalid status');
  return { ok: true };
};
const dayEntries: Handler = async c => {
  requireLogin(c); const d = checkDate(q(c, 'date')), uid = Number(q(c, 'user_id', '0')) || 0;
  return { entries: await rows(`SELECT e.id, e.type, e.at, e.activity_id, e.project_id, a.name AS activity, p.name AS project, e.added_by FROM att_time_entries e LEFT JOIN att_activities a ON a.id=e.activity_id LEFT JOIN att_projects p ON p.id=e.project_id WHERE e.user_id=? AND e.at>=? AND e.at<? ORDER BY e.at, e.id`, [uid, `${d} 00:00:00`, addDays(d, 1) + ' 00:00:00']) };
};
const okTime = (t: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(t);
const TYPES = ['in', 'break_start', 'break_end', 'out'];
const entryAdd: Handler = async c => {
  const me = requireAdmin(c), uid = int(c, 'user_id'), d = checkDate(str(c, 'date', true)), t = str(c, 'time', true), type = str(c, 'type', true);
  if (!okTime(t)) fail('Invalid time'); if (!TYPES.includes(type)) fail('Invalid type'); if (!(await val('SELECT 1 FROM att_users WHERE id=?', [uid]))) fail('Member not found', 404);
  if (`${d} ${t}:00` > now()) fail('Time cannot be in the future');
  await run('INSERT INTO att_time_entries (user_id, type, at, activity_id, project_id, added_by) VALUES (?,?,?,?,?,?)', [uid, type, `${d} ${t}:00`, int(c, 'activity_id') || null, int(c, 'project_id') || null, me.id]);
  await run('DELETE FROM att_approvals WHERE user_id=? AND week_start IN (?,?)', [uid, weekStart(d), weekStart(addDays(d, -1))]); return { ok: true };
};
const entryEdit: Handler = async c => {
  requireAdmin(c); const e = await row('SELECT * FROM att_time_entries WHERE id=?', [int(c, 'id')]) ?? fail('Record not found', 404);
  const d = checkDate(str(c, 'date', true)), t = str(c, 'time', true, 5), type = str(c, 'type', true, 20);
  if (!okTime(t)) fail('Invalid time'); if (!TYPES.includes(type)) fail('Invalid type'); if (`${d} ${t}:00` > now()) fail('Time cannot be in the future');
  await run('UPDATE att_time_entries SET type=?, at=?, activity_id=?, project_id=? WHERE id=?', [type, `${d} ${t}:00`, int(c, 'activity_id') || null, int(c, 'project_id') || null, e.id]);
  const was = e.at.slice(0, 10);
  await run('DELETE FROM att_approvals WHERE user_id=? AND week_start IN (?,?,?,?)', [e.user_id, weekStart(d), weekStart(addDays(d, -1)), weekStart(was), weekStart(addDays(was, -1))]); return { ok: true };
};
const entryDelete: Handler = async c => {
  requireAdmin(c); const e = await row('SELECT * FROM att_time_entries WHERE id=?', [int(c, 'id')]) ?? fail('Record not found', 404);
  await run('DELETE FROM att_time_entries WHERE id=?', [e.id]); const d = e.at.slice(0, 10);
  await run('DELETE FROM att_approvals WHERE user_id=? AND week_start IN (?,?)', [e.user_id, weekStart(d), weekStart(addDays(d, -1))]); return { ok: true };
};

export async function graphData(from: string, to: string) {
  const users = await rows('SELECT id, schedule_id FROM att_users'), sum = await summarize(users, from, to), daily: any[] = [];
  for (const d of dateList(from, to)) { const x: any = { date: d, worked: 0, break: 0, overtime: 0, holiday: sum.holidays[d] ?? null };
    for (const by of Object.values(sum.days)) if (by[d]) for (const k of ['worked', 'break', 'overtime']) x[k] += by[d][k]; daily.push(x); }
  const named = async (table: string, totals: Record<number, number>) => { const names = new Map((await rows(`SELECT id, name FROM ${table}`)).map(r => [Number(r.id), r.name]));
    return Object.entries(totals).sort((a, b) => b[1] - a[1]).map(([id, sec]) => ({ name: names.get(Number(id)) ?? 'Not selected', seconds: sec })); };
  return { daily, activities: await named('att_activities', sum.activities), projects: await named('att_projects', sum.projects) };
}
const graphs: Handler = async c => { requireLogin(c); const [from, to] = range(c); return graphData(from, to); };
export const TIME_ROUTES: Record<string, ['GET' | 'POST', Handler]> = {
  timesheet: ['GET', timesheet], approve: ['POST', approve], day_entries: ['GET', dayEntries], entry_add: ['POST', entryAdd], entry_edit: ['POST', entryEdit], entry_delete: ['POST', entryDelete], graphs: ['GET', graphs],
};
