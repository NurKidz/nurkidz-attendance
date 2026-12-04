// Working-hours calculation (port of timecalc.php). Used for timesheets, graphs and exports.
import { rows, now, epoch, nowSecs, addDays } from '@/lib/server';
import { maxShiftSecs, dateList } from '@/lib/ctx';

export function buildShifts(entries: any[], maxs: number) {
  const shifts: any[] = []; let cur: any = null, mark = 0, mode: 'work' | 'break' = 'work';
  const close = (missing: boolean) => { if (cur) { cur.missing_out = missing; shifts.push(cur); cur = null; } };
  for (const e of entries) {
    const t = epoch(e.at);
    if (cur && t - cur.start > maxs) close(true);
    if (e.type === 'in') { close(true); cur = { start: t, date: e.at.slice(0, 10), work: 0, break: 0, activity_id: e.activity_id, project_id: e.project_id }; mark = t; mode = 'work'; continue; }
    if (!cur) continue;
    cur[mode] += Math.max(0, t - mark); mark = t;
    if (e.type === 'break_start') mode = 'break';
    if (e.type === 'break_end') mode = 'work';
    if (e.type === 'out') close(false);
  }
  if (cur) { const n = nowSecs(); if (n - cur.start <= maxs) { cur[mode] += Math.max(0, n - mark); close(false); } else close(true); }
  return shifts;
}
export const workDays = (s: any) => String(s?.work_days ?? '1,2,3,4,5').split(',').map(Number);
export const normalSeconds = (s: any) => {
  if (!s) return 8 * 3600;
  const [a, b] = [s.start_time, s.end_time].map((x: string) => { const [h, m] = x.split(':').map(Number); return h * 3600 + m * 60; });
  let len = b - a; if (len <= 0) len += 86400; return Math.max(0, len - s.break_minutes * 60);
};
const dow = (d: string) => new Date(d + 'T00:00:00Z').getUTCDay();

export async function summarize(users: { id: number; schedule_id: number | null }[], from: string, to: string) {
  const maxs = await maxShiftSecs();
  const sched = new Map((await rows('SELECT * FROM att_schedules')).map(s => [s.id, s]));
  const hol = new Map((await rows('SELECT date, name FROM att_holidays WHERE date BETWEEN ? AND ?', [from, to])).map(r => [r.date, r.name]));
  const all = await rows('SELECT * FROM att_time_entries WHERE at >= ? AND at < ? ORDER BY user_id, at, id', [addDays(from, -1) + ' 00:00:00', addDays(to, 2) + ' 00:00:00']);
  const by = new Map<number, any[]>(); for (const e of all) { if (!by.has(e.user_id)) by.set(e.user_id, []); by.get(e.user_id)!.push(e); }
  const days: Record<number, Record<string, any>> = {}, act: Record<number, number> = {}, proj: Record<number, number> = {};
  for (const u of users) {
    const s = sched.get(u.schedule_id as any) ?? null; const mine: Record<string, any> = days[u.id] = {};
    for (const sh of buildShifts(by.get(u.id) ?? [], maxs)) {
      const d = sh.date; if (d < from || d > to) continue;
      const x = (mine[d] ??= { total: 0, break: 0, missing: false, projects: {} as Record<number, number> });
      x.total += sh.work; x.break += sh.break; if (sh.missing_out) x.missing = true;
      const a = Number(sh.activity_id) || 0, p = Number(sh.project_id) || 0;
      act[a] = (act[a] ?? 0) + sh.work; proj[p] = (proj[p] ?? 0) + sh.work; x.projects[p] = (x.projects[p] ?? 0) + sh.work;
    }
    for (const d of Object.keys(mine)) {
      const rest = hol.has(d) || !workDays(s).includes(dow(d)), limit = rest ? 0 : normalSeconds(s), total = mine[d].total;
      Object.assign(mine[d], { worked: Math.min(total, limit), overtime: Math.max(0, total - limit), rest });
    }
  }
  return { days, activities: act, projects: proj, holidays: Object.fromEntries(hol) as Record<string, string> };
}

export async function leaveDays(user: any, type: any, from: string, to: string, half: boolean) {
  const s = user.schedule_id ? (await rows('SELECT * FROM att_schedules WHERE id=?', [user.schedule_id]))[0] : null;
  const hol = new Set((await rows('SELECT date FROM att_holidays WHERE date BETWEEN ? AND ?', [from, to])).map(r => r.date));
  let n = 0; for (const d of dateList(from, to)) if (Number(type.calendar_days) || (!hol.has(d) && workDays(s).includes(dow(d)))) n++;
  return half && n === 1 ? 0.5 : n;
}
export { now };
