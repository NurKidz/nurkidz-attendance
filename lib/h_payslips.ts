// ===== PAYSLIPS TAB: admin uploads the PDF made in Payroll Main for each employee; employees get an email and can view / download =====
import { rows, row, val, run, fail, now } from '@/lib/server';
import { Ctx, Handler, str, int, q, requireLogin, requireAdmin, setting } from '@/lib/ctx';
import { sendMail } from '@/lib/mail';

const MAX_BYTES = 3 * 1024 * 1024;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const monthName = (m: string) => new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', month: 'long', year: 'numeric' }).format(new Date(m + '-01T00:00:00Z'));
const KINDS: Record<string, string> = { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg' };

const payslipList: Handler = async c => {
  const u = requireLogin(c);
  if (u.role !== 'admin') return { admin: false, mine: await rows('SELECT id, month, file_name, size_bytes, uploaded_at FROM att_payslip_files WHERE user_id=? AND data IS NOT NULL ORDER BY month DESC', [u.id]) };
  const month = q(c, 'month', now().slice(0, 7)); if (!MONTH.test(month)) fail('Invalid month');
  const files = new Map((await rows('SELECT id, user_id, file_name, size_bytes, uploaded_at, notified_at FROM att_payslip_files WHERE month=? AND data IS NOT NULL', [month])).map(f => [Number(f.user_id), f]));
  const people = (await rows(`SELECT u.id, u.full_name, u.staff_code, u.position, u.email, b.name AS branch FROM att_users u LEFT JOIN att_branches b ON b.id=u.branch_id WHERE u.active=1 ORDER BY lower(u.full_name)`))
    .map(p => ({ ...p, file: files.get(Number(p.id)) ?? null }));
  return { admin: true, month, people };
};
const upload: Handler = async c => {
  const me = requireAdmin(c), uid = int(c, 'user_id'), month = str(c, 'month', true, 7), name = str(c, 'file_name', true, 120).replace(/[^\w.\- ()]/g, '_'), data = String(c.body.data ?? '');
  if (!MONTH.test(month)) fail('Invalid month');
  const u = await row('SELECT id, full_name, email FROM att_users WHERE id=?', [uid]) ?? fail('Member not found', 404);
  const ext = (name.split('.').pop() || '').toLowerCase(); if (!KINDS[ext]) fail('Please upload the payslip as a PDF (or a JPG / PNG picture)');
  const m = /^data:[^;]*;base64,(.+)$/s.exec(data); if (!m) fail('The file could not be read. Please choose it again.');
  const bin = Buffer.from(m[1], 'base64'); if (!bin.length) fail('The file is empty'); if (bin.length > MAX_BYTES) fail('The file is too big (maximum 3 MB)');
  if (ext === 'pdf' && bin.subarray(0, 4).toString() !== '%PDF') fail('This file is not a real PDF');
  await run(`INSERT INTO att_payslip_files (user_id, month, file_path, file_name, uploaded_by, uploaded_at, notified_at, data, size_bytes, content_type) VALUES (?,?,?,?,?,now(),NULL,?,?,?)
    ON CONFLICT (user_id, month) DO UPDATE SET file_name=EXCLUDED.file_name, uploaded_by=EXCLUDED.uploaded_by, uploaded_at=now(), notified_at=NULL, data=EXCLUDED.data, size_bytes=EXCLUDED.size_bytes, content_type=EXCLUDED.content_type`,
    [uid, month, '', name, me.id, bin, bin.length, KINDS[ext]]);
  let emailed: string | null = null;
  if (c.body.notify) emailed = await notify(c, uid, month);
  return { ok: true, emailed };
};
async function notify(c: Ctx, uid: number, month: string): Promise<string> {
  const u = await row('SELECT full_name, email FROM att_users WHERE id=?', [uid]);
  if (!u?.email) return 'This person has no email address, so no email was sent.';
  await sendMail('payslip', [u.email], `[Payslip] Your payslip for ${monthName(month)} is ready`, 'Your payslip is ready',
    `Hello ${u.full_name}, your payslip for ${monthName(month)} has been uploaded. Log in and open "Payroll and payslips" to view or download it.`, { Month: monthName(month), Staff: u.full_name }, 'payslip', '#payroll', 'Open my payslips', c.req);
  await run('UPDATE att_payslip_files SET notified_at=now() WHERE user_id=? AND month=?', [uid, month]);
  return 'Email sent to ' + u.email;
}
const payslipNotify: Handler = async c => {
  requireAdmin(c); const f = await row('SELECT user_id, month FROM att_payslip_files WHERE id=?', [int(c, 'id')]) ?? fail('Payslip not found', 404);
  return { ok: true, emailed: await notify(c, Number(f.user_id), f.month) };
};
const notifyAll: Handler = async c => {
  requireAdmin(c); const month = str(c, 'month', true, 7); if (!MONTH.test(month)) fail('Invalid month'); let n = 0;
  for (const f of await rows('SELECT user_id FROM att_payslip_files WHERE month=? AND data IS NOT NULL AND notified_at IS NULL', [month])) { const r = await notify(c, Number(f.user_id), month); if (r.startsWith('Email sent')) n++; }
  return { ok: true, sent: n };
};
const payslipDelete: Handler = async c => { requireAdmin(c); await run('DELETE FROM att_payslip_files WHERE id=?', [int(c, 'id')]); return { ok: true }; };
const payslipFile: Handler = async c => {
  const u = requireLogin(c), f = await row('SELECT * FROM att_payslip_files WHERE id=? AND data IS NOT NULL', [Number(q(c, 'id', '0'))]) ?? fail('Payslip not found', 404);
  if (u.role !== 'admin' && Number(f.user_id) !== Number(u.id)) fail('Not allowed', 403);
  return new Response(f.data, { headers: { 'Content-Type': f.content_type || 'application/pdf', 'Content-Disposition': `${q(c, 'dl') ? 'attachment' : 'inline'}; filename="${f.file_name}"`, 'Cache-Control': 'private, no-store' } });
};
export const PAYSLIP_ROUTES: Record<string, ['GET' | 'POST', Handler]> = {
  payslip_list: ['GET', payslipList], payslip_upload: ['POST', upload], payslip_notify: ['POST', payslipNotify], payslip_notify_all: ['POST', notifyAll], payslip_delete: ['POST', payslipDelete], payslip_file: ['GET', payslipFile],
};
