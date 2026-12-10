// ===== LEAVE: requests, two approvals (supervisor + HR), balances, calendar, emails =====
import { rows, row, val, run, fail, now, today, checkDate } from '@/lib/server';
import { Ctx, Handler, str, int, q, requireLogin, requireAdmin, requireHr, isHr, isApprover, range, niceDate, niceSpan } from '@/lib/ctx';
import { leaveDays } from '@/lib/timecalc';
import { sendMail, centralEmails, emailsOf, emailsWhere, without } from '@/lib/mail';
import { exitCan } from '@/lib/h_exit';

const LEAVE_SELECT = `SELECT r.*, u.full_name AS name, u.position, u.supervisor_id, sv.full_name AS supervisor_name, t.name AS type, sb.full_name AS sup_by_name, hb.full_name AS hr_by_name
  FROM att_leave_requests r JOIN att_users u ON u.id=r.user_id JOIN att_leave_types t ON t.id=r.leave_type_id
  LEFT JOIN att_users sv ON sv.id=u.supervisor_id LEFT JOIN att_users sb ON sb.id=r.sup_by LEFT JOIN att_users hb ON hb.id=r.hr_by`;

const overall = (sup: string, hr: string) => sup === 'rejected' || hr === 'rejected' ? 'rejected' : sup === 'approved' && hr === 'approved' ? 'approved' : 'pending';
export function leaveCan(v: any, l: any) {
  const admin = v.role === 'admin', open = l.status === 'pending' && (admin || Number(v.id) !== Number(l.user_id));
  return { can_sup: open && l.sup_status === 'pending' && (admin || Number(l.supervisor_id) === Number(v.id)), can_hr: open && l.hr_status === 'pending' && (admin || !!v.is_hr) };
}
export function leavePresent(v: any, list: any[]) {
  const out: any[] = [];
  for (let l of list) {
    const priv = v.role === 'admin' || !!v.is_hr || Number(v.id) === Number(l.user_id) || Number(l.supervisor_id) === Number(v.id);
    l = { ...l, ...leaveCan(v, l) };
    if (!priv) { l.reason = ''; l.sup_note = ''; l.hr_note = ''; if (l.status === 'rejected') continue; }
    out.push(l);
  }
  return out;
}
export const leaveList = async (v: any, from: string, to: string, withRejected = false) =>
  leavePresent(v, await rows(LEAVE_SELECT + ` WHERE r.start_date<=? AND r.end_date>=? ${withRejected ? '' : "AND r.status<>'rejected'"} ORDER BY r.start_date, u.full_name`, [to, from]));

export async function badgeCounts(u: any) {
  let leave = 0;
  if (isApprover(u)) for (const l of await rows(`SELECT r.*, u.supervisor_id FROM att_leave_requests r JOIN att_users u ON u.id=r.user_id WHERE r.status='pending'`)) { const c = leaveCan(u, l); if (c.can_sup || c.can_hr) leave++; }
  let exit = 0;
  // the badge must never stop the whole app if 10_exit_form.sql has not been run yet
  if (isApprover(u)) try { for (const e of await rows(`SELECT e.id, e.user_id, e.status, e.sup_status, e.hr_status, u.supervisor_id FROM att_exit_permissions e JOIN att_users u ON u.id=e.user_id WHERE e.status='pending'`)) { const c = exitCan(u, e); if (c.can_sup || c.can_hr) exit++; } } catch { exit = 0; }
  return { leave, exit };
}

async function balance(uid: number, type: any, year: string) {
  const own = await val('SELECT days FROM att_leave_entitlements WHERE user_id=? AND leave_type_id=?', [uid, type.id]);
  const ent = own === null ? Number(type.days_per_year) : Number(own);
  const sql = 'SELECT COALESCE(SUM(days),0) FROM att_leave_requests WHERE user_id=? AND leave_type_id=? AND status=? AND left(start_date,4)=?';
  const used = Number(await val(sql, [uid, type.id, 'approved', year])), pend = Number(await val(sql, [uid, type.id, 'pending', year]));
  return { entitled: ent, used, pending: pend, left: Number(type.limited) ? ent - used - pend : null };
}
export async function balanceTable(year: string) {
  const types = await rows('SELECT * FROM att_leave_types ORDER BY id'), out: any[] = [];
  for (const u of await rows('SELECT id, full_name FROM att_users WHERE active=1 ORDER BY lower(full_name)')) {
    const b: any = {}; for (const t of types) b[t.id] = await balance(u.id, t, year);
    out.push({ id: u.id, name: u.full_name, balances: b });
  }
  return { types, members: out };
}

/* ---------- emails ---------- */
const forMail = async (id: number) => { const l = await row(LEAVE_SELECT + ' WHERE r.id=?', [id]); if (l) l.email = (await val('SELECT email FROM att_users WHERE id=?', [l.user_id])) ?? ''; return l; };
const mailRows = (l: any) => { const st = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
  return { Staff: l.name + (l.position ? ` (${l.position})` : ''), 'Leave type': l.type + (l.half_day ? ' (half day)' : ''), Dates: niceSpan(l.start_date, l.end_date), Days: String(Number(l.days)),
    Reason: l.reason, Supervisor: (l.supervisor_name || 'Not set') + ' - ' + st(l.sup_status) + (l.sup_note ? `: ${l.sup_note}` : ''), HR: st(l.hr_status) + (l.hr_note ? `: ${l.hr_note}` : ''), 'Request no.': '#' + l.id }; };
const approverEmails = async (l: any, sup = true, hr = true) => [...(sup && l.supervisor_id ? await emailsOf([Number(l.supervisor_id)]) : []), ...(hr ? await emailsWhere('is_hr=1') : [])];
const safely = async (f: () => Promise<void>) => { try { await f(); } catch (e) { console.error('notify', e); } };

export const notifyApplied = (c: Ctx, id: number) => safely(async () => {
  const l = await forMail(id); if (!l) return; const what = `${l.type}, ${niceSpan(l.start_date, l.end_date)}`, r = mailRows(l);
  await sendMail('leave_applied', without([...await centralEmails(), ...await approverEmails(l)], [l.email]), `[Leave] ${l.name} applied: ${what}`, 'New leave request: approval needed',
    `${l.name} has applied for leave. It needs approval from the supervisor and from HR.`, r, 'pending', '#timeoff/approvals', 'Open approval page', c.req);
  await sendMail('leave_applied_staff', (await emailsOf([Number(l.user_id)])), `[Leave] Your request was received: ${what}`, 'We received your leave request',
    `Your request is now being processed. It goes to your supervisor (${l.supervisor_name || 'not set yet'}) and to HR. You will get an email at every step.`, r, 'processing', '#timeoff/mine', 'See my requests', c.req);
});
export const notifyDecided = (c: Ctx, id: number, stage: string, byName: string, note: string) => safely(async () => {
  const l = await forMail(id); if (!l) return; const r = mailRows(l), what = `${l.type}, ${niceSpan(l.start_date, l.end_date)}`, step = stage === 'hr' ? 'HR' : 'the supervisor';
  const everyone = [...await centralEmails(), ...await emailsOf([Number(l.user_id)]), ...await approverEmails(l)];
  if (l.status === 'rejected') await sendMail('leave_rejected', everyone, `[Leave] Rejected: ${l.name}, ${what}`, 'Leave request rejected', `The leave request of ${l.name} was rejected by ${step} (${byName}).` + (note ? `\nReason: ${note}` : ''), r, 'rejected', '#timeoff/mine', 'Open leave page', c.req);
  else if (l.status === 'approved') await sendMail('leave_approved', everyone, `[Leave] Approved: ${l.name}, ${what}`, 'Leave request approved', `Both approvals are done. The leave of ${l.name} is now approved.`, r, 'approved', '#timeoff/mine', 'Open leave page', c.req);
  else {
    await sendMail('leave_processing', [...await centralEmails(), ...await emailsOf([Number(l.user_id)])], `[Leave] In progress: ${l.name}, ${what}`, 'Leave request: one approval done', `${step.charAt(0).toUpperCase() + step.slice(1)} (${byName}) approved the request of ${l.name}. It is now waiting for ${stage === 'hr' ? 'the supervisor' : 'HR'}.`, r, 'processing', '#timeoff/mine', 'Open leave page', c.req);
    await sendMail('leave_next_step', without(await approverEmails(l, stage === 'hr', stage !== 'hr'), [l.email]), `[Leave] Your approval is needed: ${l.name}, ${what}`, 'Leave request: your approval is needed', `${step.charAt(0).toUpperCase() + step.slice(1)} (${byName}) has approved. Now it is your turn to approve or reject.`, r, 'pending', '#timeoff/approvals', 'Open approval page', c.req);
  }
});
const notifyAdded = (c: Ctx, id: number) => safely(async () => { const l = await forMail(id); if (!l) return;
  await sendMail('leave_approved', [...await centralEmails(), ...await emailsOf([Number(l.user_id)])], `[Leave] Recorded: ${l.name}, ${l.type}, ${niceSpan(l.start_date, l.end_date)}`, 'Leave recorded and approved', `Admin recorded this leave for ${l.name}. It is approved.`, mailRows(l), 'approved', '#timeoff/mine', 'Open leave page', c.req); });
const notifyCancelled = (c: Ctx, l: any) => safely(async () => { if (!l) return;
  await sendMail('leave_cancelled', without([...await centralEmails(), ...await approverEmails(l)], [l.email]), `[Leave] Cancelled: ${l.name}, ${l.type}, ${niceSpan(l.start_date, l.end_date)}`, 'Leave request cancelled', `${l.name} cancelled the request. Nothing more to do.`, mailRows(l), 'info', null, '', c.req); });

/* ---------- handlers ---------- */
const leaveOptions: Handler = async c => {
  const u = requireLogin(c);
  const sv = u.supervisor_id ? await val('SELECT full_name FROM att_users WHERE id=?', [u.supervisor_id]) : null;
  return { types: await rows('SELECT * FROM att_leave_types ORDER BY id'), members: u.role === 'admin' ? await rows('SELECT id, full_name FROM att_users WHERE active=1 ORDER BY full_name') : [], supervisor: sv || null };
};
const leaveAdd: Handler = async c => {
  const me = requireLogin(c); if (!['admin', 'staff'].includes(me.role)) fail('Your account can view only. Please ask an admin to add your leave.', 403);
  const admin = me.role === 'admin', uid = admin ? (int(c, 'user_id') || me.id) : me.id;
  const from = checkDate(str(c, 'start_date', true)), to = checkDate(str(c, 'end_date', true)), half = !!c.body.half_day, reason = str(c, 'reason');
  if (to < from) fail('End date is before start date'); if (from.slice(0, 4) !== to.slice(0, 4)) fail('Please make one request for each year');
  if (half && from !== to) fail('Half day must start and end on the same date');
  const user = await row('SELECT * FROM att_users WHERE id=? AND active=1', [uid]) ?? fail('Member not found', 404);
  const type = await row('SELECT * FROM att_leave_types WHERE id=?', [int(c, 'leave_type_id')]) ?? fail('Choose a leave type');
  if (await val("SELECT 1 FROM att_leave_requests WHERE user_id=? AND status<>'rejected' AND start_date<=? AND end_date>=?", [uid, to, from])) fail('There is already leave on these dates');
  const days = await leaveDays(user, type, from, to, half); if (days <= 0) fail('These dates are all rest days or holidays');
  const left = (await balance(uid, type, from.slice(0, 4))).left; if (left !== null && days > left) fail(`Not enough balance: ${left} day(s) left`);
  const st = admin ? 'approved' : 'pending', by = admin ? me.id : null, at = admin ? now() : null;
  const r = await row(`INSERT INTO att_leave_requests (user_id,leave_type_id,start_date,end_date,half_day,days,reason,status,decided_by,created_at,sup_status,sup_by,sup_at,hr_status,hr_by,hr_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) RETURNING id`,
    [uid, type.id, from, to, half ? 1 : 0, days, reason, st, by, now(), st, by, at, st, by, at]);
  if (admin) await notifyAdded(c, r.id); else await notifyApplied(c, r.id);
  return { ok: true };
};
const leaveDecide: Handler = async c => {
  const me = requireLogin(c), stage = str(c, 'stage', true, 20), status = str(c, 'status', true, 20), note = str(c, 'note', false, 300), id = int(c, 'id');
  if (!['supervisor', 'hr'].includes(stage)) fail('Invalid approval step'); if (!['approved', 'rejected'].includes(status)) fail('Invalid status');
  const l = await row('SELECT r.*, u.supervisor_id FROM att_leave_requests r JOIN att_users u ON u.id=r.user_id WHERE r.id=?', [id]) ?? fail('Request not found', 404);
  const can = leaveCan(me, l); if (!(stage === 'hr' ? can.can_hr : can.can_sup)) fail('You cannot decide this step. It may already be decided, or it is not yours to approve.', 403);
  const p = stage === 'hr' ? 'hr' : 'sup', sup = p === 'sup' ? status : l.sup_status, hr = p === 'hr' ? status : l.hr_status;
  await run(`UPDATE att_leave_requests SET ${p}_status=?, ${p}_by=?, ${p}_at=?, ${p}_note=?, status=?, decided_by=? WHERE id=?`, [status, me.id, now(), note, overall(sup, hr), me.id, id]);
  await notifyDecided(c, id, stage, me.full_name, note); return { ok: true };
};
const leaveEdit: Handler = async c => {
  requireAdmin(c); const id = int(c, 'id'), from = checkDate(str(c, 'start_date', true)), to = checkDate(str(c, 'end_date', true)), half = !!c.body.half_day, reason = str(c, 'reason'), reset = !!c.body.reset;
  if (to < from) fail('End date is before start date'); if (from.slice(0, 4) !== to.slice(0, 4)) fail('Please make one request for each year'); if (half && from !== to) fail('Half day must start and end on the same date');
  const r = await row('SELECT * FROM att_leave_requests WHERE id=?', [id]) ?? fail('Request not found', 404);
  const user = await row('SELECT * FROM att_users WHERE id=?', [r.user_id]) ?? fail('Member not found', 404);
  const type = await row('SELECT * FROM att_leave_types WHERE id=?', [int(c, 'leave_type_id')]) ?? fail('Choose a leave type');
  if (await val("SELECT 1 FROM att_leave_requests WHERE user_id=? AND id<>? AND status<>'rejected' AND start_date<=? AND end_date>=?", [r.user_id, id, to, from])) fail('There is already leave on these dates');
  const days = await leaveDays(user, type, from, to, half); if (days <= 0) fail('These dates are all rest days or holidays');
  await run('UPDATE att_leave_requests SET leave_type_id=?, start_date=?, end_date=?, half_day=?, days=?, reason=? WHERE id=?', [type.id, from, to, half ? 1 : 0, days, reason, id]);
  if (reset) { await run("UPDATE att_leave_requests SET status='pending', decided_by=NULL, sup_status='pending', sup_by=NULL, sup_at=NULL, sup_note='', hr_status='pending', hr_by=NULL, hr_at=NULL, hr_note='' WHERE id=?", [id]); await notifyApplied(c, id); }
  return { ok: true };
};
const leaveDelete: Handler = async c => { requireAdmin(c); await run('DELETE FROM att_leave_requests WHERE id=?', [int(c, 'id')]); return { ok: true }; };
const leaveCancel: Handler = async c => {
  const me = requireLogin(c), before = await forMail(int(c, 'id'));
  const gone = await rows("DELETE FROM att_leave_requests WHERE id=? AND user_id=? AND status='pending' RETURNING id", [int(c, 'id'), me.id]);
  if (!gone.length) fail('Only your own waiting requests can be cancelled', 409); await notifyCancelled(c, before); return { ok: true };
};
const myLeave: Handler = async c => { const u = requireLogin(c); return { requests: leavePresent(u, await rows(LEAVE_SELECT + ' WHERE r.user_id=? ORDER BY r.start_date DESC', [u.id])) }; };
const leaveApprovals: Handler = async c => {
  const u = requireLogin(c); if (!isApprover(u)) fail('Only supervisors, HR and admin can open this tab', 403);
  const since = new Date(Date.now() - 90 * 86400000).toISOString().slice(0, 10), all = isHr(u);
  const list = await rows(LEAVE_SELECT + ` WHERE (r.status='pending' OR r.created_at>=?)` + (all ? '' : ' AND u.supervisor_id=?') + ' ORDER BY r.start_date DESC', all ? [since] : [since, u.id]);
  return { requests: leavePresent(u, list).filter(l => u.role === 'admin' || Number(l.user_id) !== Number(u.id)) };
};
export const leaveFeed: Handler = async c => { const u = requireLogin(c), [from, to] = range(c);
  return { leaves: await leaveList(u, from, to), holidays: await rows('SELECT * FROM att_holidays WHERE date BETWEEN ? AND ? ORDER BY date', [from, to]) }; };
const leaveOverview: Handler = async c => { const u = requireHr(c), y = Number(q(c, 'year', today().slice(0, 4))) || Number(today().slice(0, 4)); return { requests: await leaveList(u, `${y}-01-01`, `${y}-12-31`, true), today: today() }; };
const balances: Handler = async c => { requireHr(c); return balanceTable(String(Number(q(c, 'year', today().slice(0, 4))) || Number(today().slice(0, 4)))); };
const entitlementSave: Handler = async c => {
  requireAdmin(c); const days = Number(c.body.days ?? -1); if (!(days >= 0 && days <= 366)) fail('Days must be between 0 and 366');
  if (!(await val('SELECT 1 FROM att_users WHERE id=?', [int(c, 'user_id')])) || !(await val('SELECT 1 FROM att_leave_types WHERE id=?', [int(c, 'leave_type_id')]))) fail('Not found', 404);
  await run('INSERT INTO att_leave_entitlements (user_id, leave_type_id, days) VALUES (?,?,?) ON CONFLICT (user_id, leave_type_id) DO UPDATE SET days=EXCLUDED.days', [int(c, 'user_id'), int(c, 'leave_type_id'), days]); return { ok: true };
};
export const LEAVE_ROUTES: Record<string, ['GET' | 'POST', Handler]> = {
  leave_options: ['GET', leaveOptions], leave_add: ['POST', leaveAdd], leave_decide: ['POST', leaveDecide], leave_edit: ['POST', leaveEdit], leave_delete: ['POST', leaveDelete],
  leave_cancel: ['POST', leaveCancel], my_leave: ['GET', myLeave], leave_approvals: ['GET', leaveApprovals], calendar: ['GET', leaveFeed], leave_feed: ['GET', leaveFeed],
  leave_overview: ['GET', leaveOverview], balances: ['GET', balances], entitlement_save: ['POST', entitlementSave],
};
