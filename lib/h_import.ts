// ===== PEOPLE IMPORT (Excel read in the browser; the server creates the accounts after admin confirms) =====
import bcrypt from 'bcryptjs';
import { rows, row, val, run, fail, checkDate } from '@/lib/server';
import { Handler, requireAdmin, checkPassword, isEmail } from '@/lib/ctx';
import { sendMail } from '@/lib/mail';

// People that exist in Payroll Main but have no attendance login yet
const fromPayroll: Handler = async c => {
  requireAdmin(c);
  try {
    const list = await rows(`SELECT e.id::text AS employee_id, e.full_name, COALESCE(e.email,'') AS email, COALESCE(e.id_number,'') AS ic_no, COALESCE(e.phone,'') AS phone, COALESCE(e.position,'') AS position,
        COALESCE(e.start_date::text,'') AS join_date, COALESCE(e.employee_code,'') AS staff_code, COALESCE(b.name,'') AS branch, COALESCE(e.basic_salary,0) AS basic_salary,
        COALESCE(e.emergency_name,'') AS emergency_name, COALESCE(e.emergency_phone,'') AS emergency_phone
      FROM employees e LEFT JOIN branches b ON b.id=e.branch_id
      WHERE (e.last_day IS NULL OR e.last_day >= current_date)
        AND NOT EXISTS (SELECT 1 FROM att_users u WHERE u.employee_id=e.id OR (e.id_number IS NOT NULL AND e.id_number<>'' AND u.ic_no=e.id_number) OR lower(u.full_name)=lower(e.full_name))
      ORDER BY e.full_name`);
    return { people: list };
  } catch (e) { console.error(e); fail('Payroll Main employees could not be read. Check that the payroll database tables are in the same Supabase project.'); }
};

const importPeople: Handler = async c => {
  requireAdmin(c); const list: any[] = Array.isArray(c.body.rows) ? c.body.rows : []; if (!list.length) fail('There is nobody to import'); if (list.length > 300) fail('Please import at most 300 people at a time');
  const created: any[] = [], skipped: any[] = [], used = new Set<string>();
  const schedules = await rows('SELECT id, name FROM att_schedules ORDER BY id'), branches = await rows('SELECT id, name FROM att_branches');
  for (let i = 0; i < list.length; i++) {
    const r = list[i], label = String(r.full_name || '').trim() || `Row ${i + 1}`;
    try {
      const t = (k: string, max = 120) => { const v = String(r[k] ?? '').trim(); if (v.length > max) fail(`${k} is too long`); return v; };
      const name = t('full_name', 100), username = t('username', 40), email = t('email'), pass = String(r.password ?? ''), role = t('role', 10) || 'staff';
      if (!name) fail('Name is empty'); if (!/^[A-Za-z0-9._-]{3,40}$/.test(username)) fail('Username must be 3-40 letters, numbers, dot, dash or underscore');
      if (!isEmail(email)) fail('Email is missing or not valid'); checkPassword(pass); if (!['admin', 'staff', 'user'].includes(role)) fail('Role must be staff, user or admin');
      if (used.has(username.toLowerCase()) || await val('SELECT 1 FROM att_users WHERE lower(username)=lower(?)', [username])) fail('This username is already used');
      const ic = t('ic_no', 30); if (ic && await val('SELECT 1 FROM att_users WHERE ic_no=?', [ic])) fail('This IC number already has an account');
      const join = t('join_date', 10); if (join) checkDate(join);
      let branch = t('branch', 80), bid: number | null = null;
      if (branch) { const b = branches.find(x => x.name.toLowerCase() === branch.toLowerCase()); if (b) bid = Number(b.id); else { const nb = await row('INSERT INTO att_branches (name) VALUES (?) RETURNING id, name', [branch]); branches.push(nb); bid = Number(nb.id); } }
      const sch = schedules.find(s => branch && s.name.toLowerCase() === branch.toLowerCase()) ?? schedules[0], emp = t('employee_id', 40);
      const eid = /^[0-9a-f-]{36}$/i.test(emp) ? emp : null;
      await run(`INSERT INTO att_users (employee_id, staff_code, full_name, username, password_hash, role, active, email, phone, ic_no, position, join_date, branch_id, schedule_id, basic_salary, emergency_name, emergency_phone, must_change_password)
        VALUES (?::uuid,?,?,?,?,?,1,?,?,?,?,?,?,?,?,?,?,1)`, [eid, t('staff_code', 30), name, username, bcrypt.hashSync(pass, 10), role, email, t('phone', 30), ic, t('position', 80), join, bid, sch?.id ?? null, Math.max(0, Number(r.basic_salary) || 0), t('emergency_name', 100), t('emergency_phone', 30)]);
      used.add(username.toLowerCase()); created.push({ full_name: name, username, password: pass, email, role });
    } catch (e: any) { skipped.push({ row: i + 1, name: label, reason: e?.message || 'Could not be saved' }); }
  }
  await run('SELECT att_link_employees()').catch(() => {});   // link the new logins to payroll employees (IC, then exact name)
  return { created, skipped };
};
export const IMPORT_ROUTES: Record<string, ['GET' | 'POST', Handler]> = { people_from_payroll: ['GET', fromPayroll], people_import: ['POST', importPeople] };
