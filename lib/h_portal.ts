// ===== PORTAL: links and the shared picture album =====
import { rows, row, val, run, fail } from '@/lib/server';
import { Handler, str, int, q, requireLogin, requireAdmin, isHr } from '@/lib/ctx';
import crypto from 'crypto';

export const PORTAL_ICONS = ['link', 'user-plus', 'clipboard-check', 'book-open', 'message-square', 'heart-pulse', 'calendar', 'package', 'wallet', 'shield-check', 'file-text', 'users', 'graduation-cap', 'camera', 'bar-chart-3', 'megaphone'];
const MAX_PHOTOS = 500;
// ----- Departments (tables come from supabase/11_departments.sql; everything still works if they are not created yet) -----
export async function allDepartments(): Promise<any[]> {
  try { return await rows('SELECT id, name, group_name, sort_order FROM att_departments ORDER BY sort_order, id'); } catch { return []; }
}
export async function userDepartments(userId: number): Promise<any[]> {
  try { return await rows('SELECT d.id, d.name, d.group_name FROM att_user_departments ud JOIN att_departments d ON d.id=ud.department_id WHERE ud.user_id=? ORDER BY d.sort_order, d.id', [userId]); } catch { return []; }
}
// Replace the department list of a person or a link. Only touches the department rows, never the person or the link.
// Check the department list BEFORE anything is saved, so a wrong list never leaves a half-saved link or person.
export async function checkDepts(table: string, ids: any) {
  if (!Array.isArray(ids)) return;
  const want = [...new Set(ids.map(Number).filter(n => Number.isInteger(n) && n > 0))];
  if (!(await val('SELECT to_regclass(?)', ['public.' + table]))) { if (want.length) fail('Departments are not set up yet. Please run 11_departments.sql in Supabase first.'); return; }
  if (want.length && (await rows(`SELECT id FROM att_departments WHERE id IN (${want.map(() => '?').join(',')})`, want)).length !== want.length) fail('Department not found');
}
async function replaceDepts(table: 'att_user_departments' | 'att_portal_link_depts', col: 'user_id' | 'link_id', id: number, ids: any) {
  const want = [...new Set((Array.isArray(ids) ? ids : []).map(Number).filter(n => Number.isInteger(n) && n > 0))];
  const ready = await val('SELECT to_regclass(?)', ['public.' + table]);
  if (!ready) { if (want.length) fail('Departments are not set up yet. Please run 11_departments.sql in Supabase first.'); return; }
  if (want.length) {
    const ok = await rows(`SELECT id FROM att_departments WHERE id IN (${want.map(() => '?').join(',')})`, want);
    if (ok.length !== want.length) fail('Department not found');
  }
  await run(`DELETE FROM ${table} WHERE ${col}=?`, [id]);
  for (const d of want) await run(`INSERT INTO ${table} (${col}, department_id) VALUES (?,?) ON CONFLICT DO NOTHING`, [id, d]);
}
export const savePersonDepts = (userId: number, ids: any) => replaceDepts('att_user_departments', 'user_id', userId, ids);
const DEPT_AGG = `COALESCE((SELECT string_agg(d.name, '|' ORDER BY d.sort_order, d.id) FROM att_portal_link_depts x JOIN att_departments d ON d.id=x.department_id WHERE x.link_id=l.id), '')`;
const DEPT_IDS = `COALESCE((SELECT string_agg(x.department_id::text, ',' ORDER BY x.department_id) FROM att_portal_link_depts x WHERE x.link_id=l.id), '')`;
const tidy = (r: any) => ({ ...r, depts: r.depts ? String(r.depts).split('|') : [], dept_ids: r.dept_ids ? String(r.dept_ids).split(',').map(Number) : [] });
// Who sees which link:
//  admin: every link.  Everyone else: the link's "who can see it" level must allow them, AND
//  (no department ticked on the link, OR the person belongs to one of the ticked departments).
export async function portalLinksFor(u: any) {
  const admin = u.role === 'admin', levels = admin ? ['all', 'hr', 'admin'] : isHr(u) ? ['all', 'hr'] : ['all'];
  try {
    const gate = admin ? '' : ` AND (NOT EXISTS (SELECT 1 FROM att_portal_link_depts x WHERE x.link_id=l.id) OR EXISTS (SELECT 1 FROM att_portal_link_depts x JOIN att_user_departments ud ON ud.department_id=x.department_id WHERE x.link_id=l.id AND ud.user_id=?))`;
    const list = await rows(`SELECT l.id, l.title, l.description, l.url, l.icon, l.access, ${DEPT_AGG} AS depts FROM att_portal_links l WHERE l.access IN (${levels.map(() => '?').join(',')})${gate} ORDER BY l.sort_order, l.id`, admin ? levels : [...levels, u.id]);
    return list.map(tidy);
  } catch {   // department tables not created yet: behave exactly as before
    return (await rows(`SELECT id, title, description, url, icon, access FROM att_portal_links WHERE access IN (${levels.map(() => '?').join(',')}) ORDER BY sort_order, id`, levels)).map(r => ({ ...r, depts: [], dept_ids: [] }));
  }
}
const portalLinks: Handler = async c => {
  requireAdmin(c); const icons = PORTAL_ICONS, departments = await allDepartments();
  try { return { links: (await rows(`SELECT l.*, ${DEPT_AGG} AS depts, ${DEPT_IDS} AS dept_ids FROM att_portal_links l ORDER BY l.sort_order, l.id`)).map(tidy), icons, departments }; }
  catch { return { links: (await rows('SELECT * FROM att_portal_links ORDER BY sort_order, id')).map(r => ({ ...r, depts: [], dept_ids: [] })), icons, departments }; }
};
const linkSave: Handler = async c => {
  requireAdmin(c); const id = int(c, 'id'), title = str(c, 'title', true, 60), desc = str(c, 'description', false, 120), url = str(c, 'url', true, 300);
  if (!/^https?:\/\/\S+$/i.test(url)) fail('The link must start with http:// or https://');
  let icon = str(c, 'icon', false, 30) || 'link'; if (!PORTAL_ICONS.includes(icon)) icon = 'link';
  const access = str(c, 'access', false, 10) || 'all'; if (!['all', 'hr', 'admin'].includes(access)) fail('Choose who can see this link');
  await checkDepts('att_portal_link_depts', c.body.dept_ids);
  let linkId = id;
  if (id) { if (!(await val('SELECT 1 FROM att_portal_links WHERE id=?', [id]))) fail('Link not found', 404); await run('UPDATE att_portal_links SET title=?, description=?, url=?, icon=?, access=? WHERE id=?', [title, desc, url, icon, access, id]); }
  else linkId = Number(await val('INSERT INTO att_portal_links (title,description,url,icon,access,sort_order) VALUES (?,?,?,?,?,?) RETURNING id', [title, desc, url, icon, access, 1 + Number(await val('SELECT COALESCE(MAX(sort_order),0) FROM att_portal_links'))]));
  if (Array.isArray(c.body.dept_ids)) await replaceDepts('att_portal_link_depts', 'link_id', linkId, c.body.dept_ids);   // only when the form sent departments
  return portalLinks(c);
};
const linkDelete: Handler = async c => { requireAdmin(c); await run('DELETE FROM att_portal_links WHERE id=?', [int(c, 'id')]); return portalLinks(c); };
const linkMove: Handler = async c => {
  requireAdmin(c); const id = int(c, 'id'), dir = int(c, 'dir') < 0 ? -1 : 1, ids = (await rows('SELECT id FROM att_portal_links ORDER BY sort_order, id')).map(r => Number(r.id));
  const i = ids.indexOf(id), j = i + dir; if (i >= 0 && j >= 0 && j < ids.length) { [ids[i], ids[j]] = [ids[j], ids[i]]; for (let n = 0; n < ids.length; n++) await run('UPDATE att_portal_links SET sort_order=? WHERE id=?', [n + 1, ids[n]]); }
  return portalLinks(c);
};
const PHOTO_ID = /^\d{12,14}-\d{1,9}-[a-f0-9]{8}$/;
const photos: Handler = async c => {
  const u = requireLogin(c); const list = await rows('SELECT id, ms, user_id FROM att_portal_photos ORDER BY ms DESC');
  return { photos: list.map(p => ({ id: p.id, time: Number(p.ms), can_delete: u.role === 'admin' || isHr(u) || Number(p.user_id) === Number(u.id) })) };
};
const photo: Handler = async c => {
  requireLogin(c); const id = q(c, 'id'); if (!PHOTO_ID.test(id)) fail('Not found', 404);
  const r = await row('SELECT data FROM att_portal_photos WHERE id=?', [id]) ?? fail('Not found', 404);
  return new Response(r.data, { headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=86400' } });
};
const photoAdd: Handler = async c => {
  const u = requireLogin(c), data = String(c.body.image ?? ''), prefix = 'data:image/jpeg;base64,';
  if (data.length > 4500000) fail('The picture is too big (maximum 3 MB)'); if (!data.startsWith(prefix)) fail('The picture must be a JPG image');
  const bin = Buffer.from(data.slice(prefix.length), 'base64'); if (!bin.length || bin.length > 3 * 1024 * 1024 || bin[0] !== 0xff || bin[1] !== 0xd8) fail('This file is not a valid picture');
  if (Number(await val('SELECT COUNT(*) FROM att_portal_photos')) >= MAX_PHOTOS) fail('The album is full. Please delete old pictures first.');
  const ms = Date.now(), id = `${String(ms).padStart(13, '0')}-${u.id}-${crypto.randomBytes(4).toString('hex')}`;
  await run('INSERT INTO att_portal_photos (id, user_id, ms, data) VALUES (?,?,?,?)', [id, u.id, ms, bin]); return { id };
};
const photoDelete: Handler = async c => {
  const u = requireLogin(c), id = str(c, 'id', true, 60); if (!PHOTO_ID.test(id)) fail('Not found', 404);
  const by = Number(id.split('-')[1]); if (u.role !== 'admin' && !isHr(u) && by !== Number(u.id)) fail('Only admin, HR or the person who added it can delete this picture', 403);
  await run('DELETE FROM att_portal_photos WHERE id=?', [id]); return { ok: true };
};
export const PORTAL_ROUTES: Record<string, ['GET' | 'POST', Handler]> = {
  portal_links: ['GET', portalLinks], portal_link_save: ['POST', linkSave], portal_link_delete: ['POST', linkDelete], portal_link_move: ['POST', linkMove],
  portal_photos: ['GET', photos], portal_photo: ['GET', photo], portal_photo_add: ['POST', photoAdd], portal_photo_delete: ['POST', photoDelete],
};
