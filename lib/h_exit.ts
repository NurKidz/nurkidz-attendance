// ===== EXIT PERMISSION =====  (the signed-form picture is saved inside the database)
import { rows, row, val, run, fail, now, checkDate } from '@/lib/server';
import { Ctx, Handler, str, int, q, requireLogin, requireAdmin, canRecordExit, niceDate } from '@/lib/ctx';
import { sendMail, centralEmails, emailsOf, emailsWhere, without } from '@/lib/mail';

const EXIT_SELECT = `SELECT e.*, u.full_name AS name, u.position, rb.full_name AS recorded_by_name, ab.full_name AS admin_by_name FROM att_exit_permissions e JOIN att_users u ON u.id=e.user_id LEFT JOIN att_users rb ON rb.id=e.recorded_by LEFT JOIN att_users ab ON ab.id=e.admin_by`;
export const exitRows = () => rows(EXIT_SELECT + ' ORDER BY e.exit_date DESC, e.start_time DESC');

const exitList: Handler = async c => {
  const u = requireLogin(c), all = canRecordExit(u);
  const items = await rows(EXIT_SELECT + (all ? '' : ' WHERE e.user_id=' + Number(u.id)) + " ORDER BY (e.status='pending') DESC, e.exit_date DESC, e.start_time DESC LIMIT 300");
  for (const e of items) { e.has_image = e.form_image !== ''; delete e.form_image; }
  return { items, can_record: all, members: all ? await rows('SELECT id, full_name FROM att_users WHERE active=1 ORDER BY lower(full_name)') : [] };
};
const checkImage = (d: string) => {
  if (d.length > 4500000) fail('The form picture is too big (maximum 3 MB)');
  if (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(d)) fail('The form picture must be a JPG, PNG or WEBP image'); return d;
};
const mailRows = (e: any) => ({ Staff: e.name + (e.position ? ` (${e.position})` : ''), Date: niceDate(e.exit_date), 'Time out': `${e.start_time} to ${e.end_time}`, Purpose: e.purpose, "Doctor's stamp": Number(e.has_doctor_note) ? 'Yes' : '', 'Signed by supervisor': e.supervisor_name, 'Recorded by': e.recorded_by_name,
  Status: e.status.charAt(0).toUpperCase() + e.status.slice(1) + (e.admin_by_name && e.status !== 'pending' ? ` by ${e.admin_by_name}` : ''), 'Admin note': e.admin_note, 'Record no.': '#' + e.id });
const forMail = async (id: number) => { const e = await row(EXIT_SELECT + ' WHERE e.id=?', [id]); if (e) e.email = (await val('SELECT email FROM att_users WHERE id=?', [e.user_id])) ?? ''; return e; };
const safely = async (f: () => Promise<void>) => { try { await f(); } catch (e) { console.error('notify', e); } };
const notifyRecorded = (c: Ctx, id: number) => safely(async () => { const e = await forMail(id); if (!e) return; const what = `${e.name}, ${niceDate(e.exit_date)} ${e.start_time}-${e.end_time}`;
  await sendMail('exit_recorded', without([...await centralEmails(), ...await emailsWhere("role='admin'")], [e.email]), `[Exit permission] Approval needed: ${what}`, 'Exit permission: admin approval needed', `${e.name} asked to leave work during working hours. The supervisor has signed the form. Admin must give the final approval.`, mailRows(e), 'pending', '#exitpass/pending', 'Open approval page', c.req);
  await sendMail('exit_recorded_staff', await emailsOf([Number(e.user_id)]), `[Exit permission] Your request is being processed: ${what}`, 'We received your exit permission', 'Your supervisor has signed the form. It now waits for the final approval from admin. You will get an email when it is decided.', mailRows(e), 'processing', '#exitpass/all', 'See my exit permissions', c.req); });
const notifyDecided = (c: Ctx, id: number) => safely(async () => { const e = await forMail(id); if (!e || e.status === 'pending') return; const ok = e.status === 'approved', what = `${e.name}, ${niceDate(e.exit_date)} ${e.start_time}-${e.end_time}`;
  await sendMail(ok ? 'exit_approved' : 'exit_rejected', [...await centralEmails(), ...await emailsOf([Number(e.user_id), Number(e.recorded_by)].filter(Boolean))], `[Exit permission] ${ok ? 'Approved' : 'Rejected'}: ${what}`, ok ? 'Exit permission approved' : 'Exit permission rejected',
    (ok ? 'Admin approved the exit permission of ' : 'Admin rejected the exit permission of ') + e.name + '.' + (!ok && e.admin_note ? `\nReason: ${e.admin_note}` : ''), mailRows(e), ok ? 'approved' : 'rejected', '#exitpass/all', 'Open exit permission page', c.req); });

const exitSave: Handler = async c => {
  const me = requireLogin(c), id = int(c, 'id');
  if (id) requireAdmin(c); else if (!canRecordExit(me)) fail('Only supervisors, HR or admin can record an exit permission', 403);
  const uid = int(c, 'user_id'), date = checkDate(str(c, 'exit_date', true)), start = str(c, 'start_time', true, 5), end = str(c, 'end_time', true, 5);
  for (const t of [start, end]) if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(t)) fail('Invalid time'); if (end <= start) fail('End time must be after start time');
  const purpose = str(c, 'purpose', true, 240), doctor = c.body.has_doctor_note ? 1 : 0, adminNote = str(c, 'admin_note', false, 300);
  const image = String(c.body.image ?? ''), removeImage = !!c.body.remove_image; let supName = str(c, 'supervisor_name', false, 100);
  let wanted = id ? str(c, 'status', true, 20) : 'pending'; if (!['pending', 'approved', 'rejected'].includes(wanted)) fail('Invalid status');
  if (!id && me.role === 'admin' && c.body.approve_now) wanted = 'approved';
  const old = id ? (await row('SELECT * FROM att_exit_permissions WHERE id=?', [id]) ?? fail('Record not found', 404)) : null, oldStatus = old?.status ?? '';
  if (!(await val('SELECT 1 FROM att_users WHERE id=?', [uid]))) fail('Choose a member', 404);
  if (await val("SELECT 1 FROM att_exit_permissions WHERE user_id=? AND exit_date=? AND start_time=? AND end_time=? AND status<>'rejected' AND id<>?", [uid, date, start, end, id])) fail('This exit permission is already recorded');
  let file = old?.form_image ?? ''; if (image !== '') file = checkImage(image); else if (removeImage) file = '';
  const same = old && old.status === wanted, by = wanted === 'pending' ? null : same ? old.admin_by : me.id, at = wanted === 'pending' ? null : same ? old.admin_at : now();
  supName = supName !== '' ? supName : (old?.supervisor_name ?? me.full_name); let nid = id;
  if (id) await run('UPDATE att_exit_permissions SET user_id=?, exit_date=?, start_time=?, end_time=?, purpose=?, has_doctor_note=?, supervisor_name=?, form_image=?, status=?, admin_by=?, admin_at=?, admin_note=? WHERE id=?', [uid, date, start, end, purpose, doctor, supName, file, wanted, by, at, adminNote, id]);
  else nid = (await row('INSERT INTO att_exit_permissions (user_id,exit_date,start_time,end_time,purpose,has_doctor_note,supervisor_name,recorded_by,form_image,status,admin_by,admin_at,admin_note,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?) RETURNING id', [uid, date, start, end, purpose, doctor, supName, me.id, file, wanted, by, at, adminNote, now()])).id;
  if (!id) { if (wanted === 'pending') await notifyRecorded(c, nid); else await notifyDecided(c, nid); } else if (oldStatus !== wanted && wanted !== 'pending') await notifyDecided(c, nid);
  return { ok: true };
};
const exitDecide: Handler = async c => {
  const me = requireAdmin(c), status = str(c, 'status', true, 20); if (!['approved', 'rejected'].includes(status)) fail('Invalid status');
  const done = await rows("UPDATE att_exit_permissions SET status=?, admin_by=?, admin_at=?, admin_note=? WHERE id=? AND status='pending' RETURNING id", [status, me.id, now(), str(c, 'note', false, 300), int(c, 'id')]);
  if (!done.length) fail('This request was already decided', 409); await notifyDecided(c, int(c, 'id')); return { ok: true };
};
const exitDelete: Handler = async c => { requireAdmin(c); await run('DELETE FROM att_exit_permissions WHERE id=?', [int(c, 'id')]); return { ok: true }; };
const exitFile: Handler = async c => {
  const u = requireLogin(c), e = await row('SELECT * FROM att_exit_permissions WHERE id=?', [Number(q(c, 'id', '0'))]) ?? fail('Not found', 404);
  if (!canRecordExit(u) && Number(e.user_id) !== Number(u.id)) fail('Not allowed', 403);
  const m = /^data:(image\/[a-z]+);base64,(.+)$/s.exec(e.form_image || ''); if (!m) fail('There is no picture for this record', 404);
  return new Response(Buffer.from(m[2], 'base64'), { headers: { 'Content-Type': m[1], 'Cache-Control': 'private, max-age=3600' } });
};
export const EXIT_ROUTES: Record<string, ['GET' | 'POST', Handler]> = { exit_list: ['GET', exitList], exit_save: ['POST', exitSave], exit_decide: ['POST', exitDecide], exit_delete: ['POST', exitDelete], exit_file: ['GET', exitFile] };
