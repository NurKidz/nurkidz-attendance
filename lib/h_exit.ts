// ===== EXIT PERMISSION =====
// The staff member fills in the request form inside this portal (draws or uploads a signature, may attach the doctor's stamp).
// Two approvals, like leave: 1) the staff member's supervisor, 2) HR or admin. Admin can do both steps. A printable form (PDF) can be made at any time.
import { rows, row, val, run, fail, now, checkDate } from '@/lib/server';
import { Ctx, Handler, str, int, q, requireLogin, requireAdmin, isHr, isApprover, niceDate, setting } from '@/lib/ctx';
import { sendMail, centralEmails, emailsOf, emailsWhere, without } from '@/lib/mail';

const EXIT_SELECT = `SELECT e.*, u.full_name AS name, u.position, u.supervisor_id, sv.full_name AS supervisor_now, sb.full_name AS sup_by_name, sb.position AS sup_by_position, hb.full_name AS hr_by_name, hb.position AS hr_by_position, sv.position AS supervisor_position, rb.full_name AS recorded_by_name
  FROM att_exit_permissions e JOIN att_users u ON u.id=e.user_id LEFT JOIN att_users sv ON sv.id=u.supervisor_id LEFT JOIN att_users sb ON sb.id=e.sup_by LEFT JOIN att_users hb ON hb.id=e.hr_by LEFT JOIN att_users rb ON rb.id=e.recorded_by`;
export const exitRows = () => rows(EXIT_SELECT + ' ORDER BY e.exit_date DESC, e.start_time DESC');
const overall = (sup: string, hr: string) => sup === 'rejected' || hr === 'rejected' ? 'rejected' : sup === 'approved' && hr === 'approved' ? 'approved' : 'pending';

/** Which steps this person can decide now (admin can do both; nobody except admin decides their own request) */
export function exitCan(v: any, e: any) {
  const admin = v.role === 'admin', open = e.status === 'pending' && (admin || Number(v.id) !== Number(e.user_id));
  return { can_sup: open && e.sup_status === 'pending' && (admin || Number(e.supervisor_id) === Number(v.id)), can_hr: open && e.hr_status === 'pending' && (admin || !!v.is_hr) };
}
const canSee = (v: any, e: any) => isHr(v) || Number(e.user_id) === Number(v.id) || Number(e.supervisor_id) === Number(v.id);

const checkImage = (d: string, what = 'picture') => {
  if (d.length > 4500000) fail(`The ${what} is too big (maximum 3 MB)`);
  if (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(d)) fail(`The ${what} must be a JPG, PNG or WEBP image`); return d;
};
const checkTimes = (start: string, end: string) => { for (const t of [start, end]) if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(t)) fail('Invalid time'); if (end <= start) fail('End time must be after start time'); };

const present = (v: any, list: any[]) => list.map(e => {
  const can = exitCan(v, e), mine = Number(e.user_id) === Number(v.id);
  const o: any = { ...e, ...can, has_image: e.form_image !== '', has_doctor: e.doctor_image !== '', has_sign: e.applicant_sign !== '',
    can_cancel: mine && e.status === 'pending' && e.sup_status === 'pending' && e.hr_status === 'pending' };
  for (const k of ['form_image', 'doctor_image', 'applicant_sign', 'sup_sign', 'hr_sign']) delete o[k];
  return o;
});

const exitList: Handler = async c => {
  const u = requireLogin(c), all = isHr(u);
  const tab = ['pending', 'approved', 'rejected'].includes(q(c, 'tab', '')) ? q(c, 'tab', '') : 'all';
  const per = Math.min(100, Math.max(5, Number(q(c, 'per', '20')) || 20)), search = q(c, 'q', '').trim().slice(0, 60).toLowerCase(), month = /^\d{4}-\d{2}$/.test(q(c, 'month', '')) ? q(c, 'month', '') : '';
  // who may see what, then the search and month filters (counts for the tabs follow the same filters)
  let where = all ? '1=1' : `(e.user_id=${Number(u.id)} OR u.supervisor_id=${Number(u.id)})`; const args: any[] = [];
  if (search) { where += ' AND (lower(u.full_name) LIKE ? OR lower(e.purpose) LIKE ? OR lower(u.position) LIKE ? OR e.exit_date LIKE ?)'; const l = '%' + search.replace(/[%_]/g, '') + '%'; args.push(l, l, l, l); }
  if (month) { where += ' AND e.exit_date LIKE ?'; args.push(month + '%'); }
  const base = 'FROM att_exit_permissions e JOIN att_users u ON u.id=e.user_id WHERE ' + where;
  const counts: any = { pending: 0, approved: 0, rejected: 0, all: 0 };
  for (const r of await rows('SELECT e.status AS s, COUNT(*) AS n ' + base + ' GROUP BY e.status', args)) { counts[r.s] = Number(r.n); counts.all += Number(r.n); }
  const total = counts[tab], pages = Math.max(1, Math.ceil(total / per)), page = Math.min(pages, Math.max(1, Number(q(c, 'page', '1')) || 1));
  const ids = (await rows('SELECT e.id ' + base + (tab === 'all' ? '' : ' AND e.status=?') + " ORDER BY (e.status='pending') DESC, e.exit_date DESC, e.start_time DESC, e.id DESC LIMIT " + per + ' OFFSET ' + (page - 1) * per, tab === 'all' ? args : [...args, tab])).map((r: any) => Number(r.id));
  const items = ids.length ? await rows(EXIT_SELECT + ` WHERE e.id IN (${ids.join(',')}) ORDER BY (e.status='pending') DESC, e.exit_date DESC, e.start_time DESC, e.id DESC`) : [];
  const members = all ? await rows('SELECT id, full_name FROM att_users WHERE active=1 ORDER BY lower(full_name)')
    : isApprover(u) ? await rows('SELECT id, full_name FROM att_users WHERE active=1 AND (supervisor_id=? OR id=?) ORDER BY lower(full_name)', [u.id, u.id]) : [];
  return { items: present(u, items), members, can_record: members.length > 1 || all, counts, total, page, pages, per };
};

const mailRows = (e: any) => ({ Staff: e.name + (e.position ? ` (${e.position})` : ''), Date: niceDate(e.exit_date), 'Time out': `${e.start_time} to ${e.end_time}`, Purpose: e.purpose,
  Supervisor: (e.supervisor_now || 'Not set') + ' - ' + cap(e.sup_status) + (e.sup_note ? `: ${e.sup_note}` : ''), HR: cap(e.hr_status) + (e.hr_note ? `: ${e.hr_note}` : ''), 'Request no.': '#' + e.id });
const cap = (s: string) => (s || '').charAt(0).toUpperCase() + (s || '').slice(1);
const forMail = async (id: number) => { const e = await row(EXIT_SELECT + ' WHERE e.id=?', [id]); if (e) e.email = (await val('SELECT email FROM att_users WHERE id=?', [e.user_id])) ?? ''; return e; };
const safely = async (f: () => Promise<void>) => { try { await f(); } catch (e) { console.error('notify', e); } };
const approverEmails = async (e: any, sup = true, hr = true) => [...(sup && e.supervisor_id ? await emailsOf([Number(e.supervisor_id)]) : []), ...(hr ? await emailsWhere('is_hr=1') : [])];
const notifyApplied = (c: Ctx, id: number) => safely(async () => { const e = await forMail(id); if (!e) return; const what = `${e.name}, ${niceDate(e.exit_date)} ${e.start_time}-${e.end_time}`;
  await sendMail('exit_recorded', without([...await centralEmails(), ...await approverEmails(e), ...await emailsWhere("role='admin'")], [e.email]), `[Exit permission] Approval needed: ${what}`, 'Exit permission: approval needed', `${e.name} asked to leave work during working hours. It needs approval from the supervisor and from HR.`, mailRows(e), 'pending', '#exitpass/pending', 'Open approval page', c.req);
  await sendMail('exit_recorded_staff', await emailsOf([Number(e.user_id)]), `[Exit permission] We received your request: ${what}`, 'We received your exit permission request', `Your request goes to your supervisor (${e.supervisor_now || 'not set yet'}) and to HR. You will get an email at every step.`, mailRows(e), 'processing', '#exitpass/all', 'See my exit permissions', c.req); });
const notifyProgress = (c: Ctx, id: number, stage: string, by: string) => safely(async () => { const e = await forMail(id); if (!e) return; const what = `${e.name}, ${niceDate(e.exit_date)} ${e.start_time}-${e.end_time}`, step = stage === 'hr' ? 'HR' : 'The supervisor';
  await sendMail('exit_processing', [...await centralEmails(), ...await emailsOf([Number(e.user_id)])], `[Exit permission] In progress: ${what}`, 'Exit permission: one approval done', `${step} (${by}) approved the exit permission of ${e.name}. One more approval is needed.`, mailRows(e), 'processing', '#exitpass/all', 'Open exit permission page', c.req);
  await sendMail('exit_recorded', without(await approverEmails(e, stage === 'hr', stage !== 'hr'), [e.email]), `[Exit permission] Your approval is needed: ${what}`, 'Exit permission: your approval is needed', `${e.name} asked to leave work during working hours.`, mailRows(e), 'pending', '#exitpass/pending', 'Open approval page', c.req); });
const notifyDecided = (c: Ctx, id: number, by: string) => safely(async () => { const e = await forMail(id); if (!e || e.status === 'pending') return; const ok = e.status === 'approved', what = `${e.name}, ${niceDate(e.exit_date)} ${e.start_time}-${e.end_time}`;
  await sendMail(ok ? 'exit_approved' : 'exit_rejected', [...await centralEmails(), ...await emailsOf([Number(e.user_id), Number(e.supervisor_id)].filter(Boolean)), ...await emailsWhere('is_hr=1')], `[Exit permission] ${ok ? 'Approved' : 'Rejected'}: ${what}`, ok ? 'Exit permission approved' : 'Exit permission rejected',
    (ok ? 'The exit permission of ' + e.name + ' is fully approved.' : `${by} rejected the exit permission of ${e.name}.`) + (!ok && (e.admin_note || e.sup_note || e.hr_note) ? `\nReason: ${e.admin_note || e.hr_note || e.sup_note}` : ''), mailRows(e), ok ? 'approved' : 'rejected', '#exitpass/all', 'Open exit permission page', c.req); });

// New request: staff for themselves; supervisor (team), HR and admin can also file for someone
const exitNew: Handler = async c => {
  const me = requireLogin(c), uid = int(c, 'user_id') || Number(me.id), self = uid === Number(me.id);
  if (!self) {
    if (!isApprover(me)) fail('You can only make a request for yourself', 403);
    if (!isHr(me) && Number(await val('SELECT supervisor_id FROM att_users WHERE id=?', [uid])) !== Number(me.id)) fail('You can only make a request for your own team', 403);
  }
  const date = checkDate(str(c, 'exit_date', true)), start = str(c, 'start_time', true, 5), end = str(c, 'end_time', true, 5); checkTimes(start, end);
  const purpose = str(c, 'purpose', true, 240), sign = String(c.body.applicant_sign ?? ''), doctor = String(c.body.doctor_image ?? ''), paper = String(c.body.image ?? '');
  if (self && sign === '') fail('Please sign the form (draw your signature or upload a picture of it)');
  const u = await row('SELECT * FROM att_users WHERE id=?', [uid]) ?? fail('Choose a member', 404);
  if (await val("SELECT 1 FROM att_exit_permissions WHERE user_id=? AND exit_date=? AND start_time=? AND end_time=? AND status<>'rejected'", [uid, date, start, end])) fail('This exit permission is already requested');
  const now1 = now(), straight = me.role === 'admin' && !!c.body.approve_now, st = straight ? 'approved' : 'pending', sn = u.supervisor_id ? (await val('SELECT full_name FROM att_users WHERE id=?', [u.supervisor_id])) ?? '' : '';
  const r = await row(`INSERT INTO att_exit_permissions (user_id,exit_date,start_time,end_time,purpose,has_doctor_note,supervisor_name,recorded_by,form_image,status,admin_by,admin_at,created_at,applicant_sign,doctor_image,sup_status,sup_by,sup_at,hr_status,hr_by,hr_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) RETURNING id`,
    [uid, date, start, end, purpose, doctor !== '' ? 1 : 0, sn, me.id, paper !== '' ? checkImage(paper, 'form picture') : '', st, straight ? me.id : null, straight ? now1 : null, now1,
     sign !== '' ? checkImage(sign, 'signature') : '', doctor !== '' ? checkImage(doctor, "doctor's stamp picture") : '', st, straight ? me.id : null, straight ? now1 : null, st, straight ? me.id : null, straight ? now1 : null]);
  if (straight) await notifyDecided(c, r.id, me.full_name); else await notifyApplied(c, r.id);
  return { ok: true, id: r.id };
};
// Supervisor step or HR step (with an optional signature drawn at approval)
const exitDecide: Handler = async c => {
  const me = requireLogin(c), stage = str(c, 'stage', true, 20), status = str(c, 'status', true, 20), note = str(c, 'note', false, 300), id = int(c, 'id'), sign = String(c.body.sign ?? '');
  if (!['supervisor', 'hr'].includes(stage)) fail('Invalid approval step'); if (!['approved', 'rejected'].includes(status)) fail('Invalid status');
  const e = await row('SELECT e.*, u.supervisor_id FROM att_exit_permissions e JOIN att_users u ON u.id=e.user_id WHERE e.id=?', [id]) ?? fail('Request not found', 404);
  const can = exitCan(me, e); if (!(stage === 'hr' ? can.can_hr : can.can_sup)) fail('You cannot decide this step. It may already be decided, or it is not yours to approve.', 403);
  const p = stage === 'hr' ? 'hr' : 'sup', sup = p === 'sup' ? status : e.sup_status, hr = p === 'hr' ? status : e.hr_status, all = overall(sup, hr);
  const done = await rows(`UPDATE att_exit_permissions SET ${p}_status=?, ${p}_by=?, ${p}_at=?, ${p}_note=?, ${p}_sign=?, status=?, admin_by=?, admin_at=?, admin_note=? WHERE id=? AND status='pending' AND ${p}_status='pending' RETURNING id`,
    [status, me.id, now(), note, sign !== '' ? checkImage(sign, 'signature') : '', all, all === 'pending' ? null : me.id, all === 'pending' ? null : now(), all === 'pending' ? '' : note, id]);
  if (!done.length) fail('This step was already decided', 409);
  if (all === 'pending') await notifyProgress(c, id, stage, me.full_name); else await notifyDecided(c, id, me.full_name); return { ok: true };
};
// Admin edit of the details (optionally start the two approvals again)
const exitSave: Handler = async c => {
  requireAdmin(c); const id = int(c, 'id'), date = checkDate(str(c, 'exit_date', true)), start = str(c, 'start_time', true, 5), end = str(c, 'end_time', true, 5); checkTimes(start, end);
  const purpose = str(c, 'purpose', true, 240), image = String(c.body.image ?? ''), removeImage = !!c.body.remove_image, reset = !!c.body.reset;
  const old = await row('SELECT * FROM att_exit_permissions WHERE id=?', [id]) ?? fail('Record not found', 404);
  if (await val("SELECT 1 FROM att_exit_permissions WHERE user_id=? AND exit_date=? AND start_time=? AND end_time=? AND status<>'rejected' AND id<>?", [old.user_id, date, start, end, id])) fail('This exit permission is already requested');
  let file = old.form_image; if (image !== '') file = checkImage(image, 'form picture'); else if (removeImage) file = '';
  await run('UPDATE att_exit_permissions SET exit_date=?, start_time=?, end_time=?, purpose=?, form_image=? WHERE id=?', [date, start, end, purpose, file, id]);
  if (reset) { await run("UPDATE att_exit_permissions SET status='pending', admin_by=NULL, admin_at=NULL, admin_note='', sup_status='pending', sup_by=NULL, sup_at=NULL, sup_note='', sup_sign='', hr_status='pending', hr_by=NULL, hr_at=NULL, hr_note='', hr_sign='' WHERE id=?", [id]); await notifyApplied(c, id); }
  return { ok: true };
};
const exitCancel: Handler = async c => {
  const me = requireLogin(c), gone = await rows("DELETE FROM att_exit_permissions WHERE id=? AND user_id=? AND status='pending' AND sup_status='pending' AND hr_status='pending' RETURNING id", [int(c, 'id'), me.id]);
  if (!gone.length) fail('Only your own waiting requests can be cancelled', 409); return { ok: true };
};
const exitDelete: Handler = async c => { requireAdmin(c); await run('DELETE FROM att_exit_permissions WHERE id=?', [int(c, 'id')]); return { ok: true }; };
// Everything needed to draw the printable form (includes the pictures)
const exitGet: Handler = async c => {
  const u = requireLogin(c), e = await row(EXIT_SELECT + ' WHERE e.id=?', [Number(q(c, 'id', '0'))]) ?? fail('Not found', 404);
  if (!canSee(u, e)) fail('Not allowed', 403);
  const org: any = {}; for (const k of ['name', 'registration_no', 'phone', 'email']) org[k] = await setting(k);
  return { item: { ...e, form_image: e.form_image !== '' }, org, printed_by: u.full_name };
};
const exitFile: Handler = async c => {
  const u = requireLogin(c), e = await row(EXIT_SELECT + ' WHERE e.id=?', [Number(q(c, 'id', '0'))]) ?? fail('Not found', 404);
  if (!canSee(u, e)) fail('Not allowed', 403);
  const kind = q(c, 'kind', 'form'), data = kind === 'doctor' ? e.doctor_image : kind === 'sign' ? e.applicant_sign : e.form_image;
  const m = /^data:(image\/[a-z]+);base64,(.+)$/s.exec(data || ''); if (!m) fail('There is no picture for this record', 404);
  return new Response(Buffer.from(m[2], 'base64'), { headers: { 'Content-Type': m[1], 'Cache-Control': 'private, max-age=3600' } });
};
export const EXIT_ROUTES: Record<string, ['GET' | 'POST', Handler]> = { exit_list: ['GET', exitList], exit_new: ['POST', exitNew], exit_decide: ['POST', exitDecide], exit_save: ['POST', exitSave], exit_cancel: ['POST', exitCancel],
  exit_delete: ['POST', exitDelete], exit_get: ['GET', exitGet], exit_file: ['GET', exitFile] };
