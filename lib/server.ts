import postgres from 'postgres';
import crypto from 'crypto';
// ---- database (Supabase pooler). bigint/numeric come back as normal numbers ----
// One fresh connection per burst of requests, closed afterwards (serverless-safe: no stale sockets after Vercel pauses)
const opts: any = { prepare: false, max: 1, idle_timeout: 5, connect_timeout: 8, max_lifetime: 60,
  types: { bigint: { to: 20, from: [20], serialize: (x: any) => String(x), parse: (x: string) => Number(x) },
           numeric: { to: 1700, from: [1700], serialize: (x: any) => String(x), parse: (x: string) => Number(x) } } };
let _sql: ReturnType<typeof postgres> | null = null, active = 0;
export const getSql = () => (_sql ??= postgres(process.env.DATABASE_URL || fail('DATABASE_URL is not set in Vercel', 500), opts));
export const begin = () => { active++; };
export const finish = async () => { if (--active <= 0) { active = 0; const s = _sql; _sql = null; if (s) await s.end({ timeout: 2 }).catch(() => {}); } };
const ph = (q: string) => { let i = 0; return q.replace(/\?/g, () => '$' + ++i); };   // PHP-style ? placeholders
// A stuck database call used to hang until Vercel killed the request after 30 s. Now it gives up after 12 s, drops the connection,
// and the request is tried once more (reads only, see route.ts), so a short hiccup on the free plan is not seen by the user.
const DB_WAIT_MS = 12000;
export const isDbDown = (e: any) => !!e && (e.code === 'DB_TIMEOUT' || /^(CONNECT_TIMEOUT|CONNECTION_(CLOSED|ENDED|DESTROYED)|ECONNRESET|ETIMEDOUT|ENOTFOUND|EPIPE)$/i.test(String(e.code || '')) || /Connection terminated|connection.*(closed|timeout)/i.test(String(e.message || '')));
export const resetSql = async () => { const s = _sql; _sql = null; if (s) await s.end({ timeout: 1 }).catch(() => {}); };
export const rows = (q: string, p: any[] = []): Promise<any[]> => {
  let t: any; const guard = new Promise<never>((_, no) => { t = setTimeout(() => no(Object.assign(new Error('The database did not answer in time'), { code: 'DB_TIMEOUT' })), DB_WAIT_MS); });
  return Promise.race([getSql().unsafe(ph(q), p) as any, guard]).finally(() => clearTimeout(t)) as Promise<any[]>;
};
export const row = async (q: string, p: any[] = []) => (await rows(q, p))[0] ?? null;
export const val = async (q: string, p: any[] = []) => { const r = await row(q, p); return r ? Object.values(r)[0] : null; };
export const run = (q: string, p: any[] = []) => rows(q, p);
export class ApiError extends Error { constructor(m: string, public code = 400) { super(m); } }
export const fail = (m: string, c = 400): never => { throw new ApiError(m, c); };
// ---- Malaysia time ----
const MY = 'Asia/Kuala_Lumpur';
export const now = () => { const p: any = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: MY, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(new Date()).map(x => [x.type, x.value])); return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}:${p.second}`; };
export const today = () => now().slice(0, 10);
export const addDays = (d: string, n: number) => { const t = new Date(d + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
export const weekStart = (d: string) => addDays(d, -new Date(d + 'T00:00:00Z').getUTCDay());   // Sunday
export const epoch = (at: string) => Date.parse(at.replace(' ', 'T') + '+08:00') / 1000;
export const nowSecs = () => Math.floor(Date.now() / 1000);
export const checkDate = (d: string) => { const t = new Date(d + 'T00:00:00Z'); if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || isNaN(+t) || t.toISOString().slice(0, 10) !== d || d < '2000-01-01' || d > '2100-12-31') fail('Invalid date'); return d; };
// ---- signed cookie session (replaces PHP sessions) ----
const secret = () => process.env.SESSION_SECRET || fail('SESSION_SECRET is not set in Vercel', 500);
export const sign = (o: any) => { const b = Buffer.from(JSON.stringify(o)).toString('base64url'); return b + '.' + crypto.createHmac('sha256', secret()).update(b).digest('base64url'); };
export const unsign = (t?: string) => { try { if (!t) return null; const [b, s] = t.split('.'); const ok = crypto.createHmac('sha256', secret()).update(b).digest('base64url'); if (s.length !== ok.length || !crypto.timingSafeEqual(Buffer.from(s), Buffer.from(ok))) return null; const o = JSON.parse(Buffer.from(b, 'base64url').toString()); return o.exp > Date.now() / 1000 ? o : null; } catch { return null; } };
export const rand = (n = 24) => crypto.randomBytes(n).toString('hex');
export const same = (a: string, b: string) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
