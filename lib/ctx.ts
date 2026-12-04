// Shared helpers for every attendance handler (same behaviour as util.php / auth.php of the old PHP site)
import { NextRequest } from 'next/server';
import { rows, row, val, run, fail, now, nowSecs, checkDate } from '@/lib/server';

export type Ctx = { req: NextRequest; body: any; sess: any; changed: boolean; user: any | null };
export type Handler = (c: Ctx) => Promise<any>;

export const str = (c: Ctx, k: string, required = false, max = 500, src: any = c.body) => {
  const v = typeof src?.[k] === 'string' || typeof src?.[k] === 'number' ? String(src[k]).trim() : '';
  if (required && v === '') fail('Please fill in: ' + k.replace(/_/g, ' '));
  if (v.length > max) fail('Text is too long: ' + k.replace(/_/g, ' '));
  return v;
};
export const int = (c: Ctx, k: string) => Math.trunc(Number(c.body[k] ?? 0)) || 0;
export const qint = (c: Ctx, k: string) => Math.trunc(Number(c.req.nextUrl.searchParams.get(k) ?? 0)) || 0;
export const q = (c: Ctx, k: string, d = '') => c.req.nextUrl.searchParams.get(k) ?? d;
export const checkUsername = (u: string) => { if (!/^[A-Za-z0-9._-]{3,40}$/.test(u)) fail('Username: 3-40 letters, numbers, dot, dash or underscore'); };
export const checkPassword = (p: string) => {
  if (p.length < 8 || !/[A-Za-z]/.test(p) || !/\d/.test(p)) fail('Password needs at least 8 characters with letters and numbers');
  if (p.length > 72) fail('Password is too long (maximum 72 characters)');
};
export const isEmail = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
export const isHr = (u: any) => u.role === 'admin' || !!u.is_hr;
export const isSupervisor = (u: any) => u.role === 'admin' || !!u.is_supervisor;
export const isApprover = (u: any) => isHr(u) || isSupervisor(u);
export const canRecordExit = isApprover;
export const requireLogin = (c: Ctx) => c.user ?? fail('Please log in', 401);
export const requireAdmin = (c: Ctx) => { const u = requireLogin(c); if (u.role !== 'admin') fail('Only admin can do this', 403); return u; };
export const requireHr = (c: Ctx) => { const u = requireLogin(c); if (!isHr(u)) fail('Only admin and HR can do this', 403); return u; };
export const setting = async (k: string, d = ''): Promise<string> => String((await val('SELECT value FROM att_organization WHERE key=?', [k])) ?? d);
export const maxShiftSecs = async () => Math.max(1, Number(await setting('max_shift_hours', '18'))) * 3600;
export const dateList = (from: string, to: string) => { const out: string[] = []; for (let t = Date.parse(from + 'T00:00:00Z'); t <= Date.parse(to + 'T00:00:00Z'); t += 86400000) out.push(new Date(t).toISOString().slice(0, 10)); return out; };
export const range = (c: Ctx): [string, string] => {
  const p = c.req.nextUrl.searchParams, from = checkDate(p.get('from') || now().slice(0, 10)), to = checkDate(p.get('to') || from);
  if (to < from || (Date.parse(to) - Date.parse(from)) / 86400000 > 370) fail('Invalid date range');
  return [from, to];
};
export const niceDate = (d: string) => new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(d + 'T00:00:00Z'));
export const niceSpan = (a: string, b: string) => a === b ? niceDate(a) : niceDate(a) + ' to ' + niceDate(b);
export { rows, row, val, run };
