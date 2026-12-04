import { rows, epoch, nowSecs } from '@/lib/server';
import { maxShiftSecs } from '@/lib/ctx';
export function stateOf(e: any, maxs: number) {
  if (!e || e.type === 'out') return { state: 'out', since: e?.at ?? null };
  if (nowSecs() - epoch(e.at) > maxs) return { state: 'out', since: null };
  return { state: e.type === 'break_start' ? 'break' : 'in', since: e.at };
}
export async function teamStatus() {
  const maxs = await maxShiftSecs();
  const last = await rows('SELECT DISTINCT ON (user_id) user_id, type, at FROM att_time_entries ORDER BY user_id, at DESC, id DESC');
  const byUser = new Map(last.map(e => [e.user_id, e]));
  const users = await rows(`SELECT u.id, u.full_name, u.position, b.name AS branch FROM att_users u LEFT JOIN att_branches b ON b.id=u.branch_id WHERE u.active=1 ORDER BY lower(u.full_name)`);
  return users.map(u => { const s = stateOf(byUser.get(u.id), maxs); return { id: u.id, name: u.full_name, position: u.position, branch: u.branch, state: s.state, since: s.since }; });
}
