// Sending email (Gmail SMTP with an App password). Replaces mailer.php. Never throws: a mail problem must not break leave or payslips.
import { rows, val, run, now } from '@/lib/server';
import { setting } from '@/lib/ctx';

const h = (s: any) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const nl2br = (s: string) => h(s).replace(/\n/g, '<br>');
export const cleanEmails = (list: any[]) => { const o = new Map<string, string>(); for (const e of list) { const t = String(e ?? '').trim(); if (t && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t)) o.set(t.toLowerCase(), t); } return [...o.values()]; };

export function mailHtml(headline: string, intro: string, rowsObj: Record<string, any>, tone: string, link: string | null, button: string, appName: string) {
  const colors: any = { pending: ['#fdf0d2', '#855700', 'Waiting'], processing: ['#e5eefc', '#1b4fa6', 'In progress'], approved: ['#dff4ea', '#0f7a52', 'Approved'], rejected: ['#fce6ec', '#a32749', 'Rejected'], info: ['#eef3fb', '#14264a', 'Notice'], payslip: ['#dff4ea', '#0f7a52', 'Payslip'] };
  const [bg, fg, tag] = colors[tone] || colors.info;
  const r = Object.entries(rowsObj).filter(([, v]) => v !== '' && v != null).map(([k, v]) => `<tr><td style="padding:9px 0;color:#5d6b86;font-size:13px;width:38%;border-bottom:1px solid #eef1f7;vertical-align:top">${h(k)}</td><td style="padding:9px 0;color:#1b2b4b;font-size:14px;font-weight:600;border-bottom:1px solid #eef1f7">${nl2br(String(v))}</td></tr>`).join('');
  const btn = link ? `<p style="margin:26px 0 6px"><a href="${h(link)}" style="background:#2468d8;color:#ffffff;text-decoration:none;font-weight:700;padding:13px 26px;border-radius:10px;display:inline-block;font-size:15px">${h(button)}</a></p><p style="margin:10px 0 0;color:#8a96ad;font-size:12px">Button not working? Copy this link: <br><span style="color:#2468d8;word-break:break-all">${h(link)}</span></p>` : '';
  return `<!doctype html><html><body style="margin:0;padding:0;background:#eef3fb;font-family:Segoe UI,Roboto,Helvetica,Arial,sans-serif"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef3fb;padding:28px 12px"><tr><td align="center"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #dde5f2"><tr><td style="background:#14264a;padding:20px 28px"><span style="color:#ffc53d;font-size:19px;font-weight:700;letter-spacing:.2px">${h(appName)}</span></td></tr><tr><td style="padding:28px 28px 8px"><span style="display:inline-block;background:${bg};color:${fg};font-size:12px;font-weight:700;padding:3px 12px;border-radius:99px;letter-spacing:.3px">${tag.toUpperCase()}</span><h1 style="margin:14px 0 8px;font-size:21px;line-height:1.3;color:#14264a">${h(headline)}</h1><p style="margin:0 0 18px;color:#44516b;font-size:15px;line-height:1.55">${nl2br(intro)}</p><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid #eef1f7">${r}</table>${btn}</td></tr><tr><td style="padding:22px 28px 26px;color:#8a96ad;font-size:12px;line-height:1.5">This is an automatic message from ${h(appName)}. Please do not reply to this email.</td></tr></table></td></tr></table></body></html>`;
}

export async function appUrl(req?: Request) {
  const u = (await setting('public_url')).trim();
  if (u) return u.replace(/\/+$/, '') + '/';
  const host = req?.headers.get('x-forwarded-host') || req?.headers.get('host') || '';
  return /^[A-Za-z0-9.\-]+(:\d+)?$/.test(host) ? `https://${host}/` : '';
}

/** Send one email now. Returns null when OK, otherwise the error text. */
export async function deliver(to: string[], subject: string, html: string, text: string, attach?: { filename: string; content: Buffer; contentType: string }): Promise<string | null> {
  try {
    const user = (await setting('smtp_user')) || process.env.SMTP_USER || '', pass = (await setting('smtp_pass')) || process.env.SMTP_PASS || '';
    if (!user || !pass) return 'Email is not set up yet. Open Settings > Email notifications and save the Gmail App password.';
    const port = Number(await setting('smtp_port', '587')) || 587, secure = (await setting('smtp_secure', 'tls')) || 'tls';
    const nodemailer: any = (await import('nodemailer')).default;
    const tr = nodemailer.createTransport({ host: (await setting('smtp_host')) || 'smtp.gmail.com', port, secure: secure === 'ssl' || port === 465, requireTLS: secure === 'tls',
      auth: { user, pass }, connectionTimeout: 12000, greetingTimeout: 12000, socketTimeout: 20000, tls: (await setting('smtp_insecure')) === '1' ? { rejectUnauthorized: false } : undefined });
    await tr.sendMail({ from: `"${(await setting('mail_from_name', 'Nurkidz Attendance')).replace(/"/g, '')}" <${user}>`, to: to.join(', '), subject, html, text,
      attachments: attach ? [attach] : undefined });
    return null;
  } catch (e: any) { return String(e?.message || e).slice(0, 300); }
}

/** Send and write the result to the email log. */
export async function sendMail(event: string, to: string[], subject: string, headline: string, intro: string, rowsObj: Record<string, any>, tone: string, path: string | null, button: string, req?: Request, attach?: { filename: string; content: Buffer; contentType: string }) {
  try {
    const list = cleanEmails(to); if (!list.length) return;
    const base = await appUrl(req), link = path !== null && base ? base + path : null, name = await setting('app_name', 'Nurkidz Attendance');
    const html = mailHtml(headline, intro, rowsObj, tone, link, button, name);
    const text = headline + '\n\n' + intro + '\n\n' + Object.entries(rowsObj).filter(([, v]) => v !== '' && v != null).map(([k, v]) => `${k}: ${v}`).join('\n') + (link ? `\n\n${button}: ${link}` : '');
    const err = await deliver(list, subject, html, text, attach);
    await run('INSERT INTO att_email_log (at,event,recipients,subject,ok,error) VALUES (?,?,?,?,?,?)', [now(), event, list.join(', '), subject, err === null ? 1 : 0, err ?? '']);
  } catch (e) { console.error('mail', e); }
}

// who receives what
export const centralEmails = async () => (await rows('SELECT email FROM att_notify_recipients WHERE active=1 ORDER BY id')).map(r => r.email);
export const involve = async () => (await setting('notify_people', '1')) !== '0';
export const emailsOf = async (ids: number[]) => (!ids.length || !(await involve())) ? [] : (await rows(`SELECT email FROM att_users WHERE active=1 AND email<>'' AND id IN (${ids.map(() => '?').join(',')})`, ids)).map(r => r.email);
export const emailsWhere = async (cond: string) => !(await involve()) ? [] : (await rows(`SELECT email FROM att_users WHERE active=1 AND email<>'' AND (${cond})`)).map(r => r.email);
export const without = (list: string[], remove: string[]) => { const r = remove.map(x => (x || '').toLowerCase()); return list.filter(e => !r.includes(e.toLowerCase())); };
