// ===== PORTAL: links and the shared picture album =====
import { rows, row, val, run, fail } from '@/lib/server';
import { Handler, str, int, q, requireLogin, requireAdmin, isHr } from '@/lib/ctx';
import crypto from 'crypto';

export const PORTAL_ICONS = ['link', 'user-plus', 'clipboard-check', 'book-open', 'message-square', 'heart-pulse', 'calendar', 'package', 'wallet', 'shield-check', 'file-text', 'users', 'graduation-cap', 'camera', 'bar-chart-3', 'megaphone'];
const MAX_PHOTOS = 500;
export async function portalLinksFor(u: any) {
  const levels = u.role === 'admin' ? ['all', 'hr', 'admin'] : isHr(u) ? ['all', 'hr'] : ['all'];
  return rows(`SELECT id, title, description, url, icon, access FROM att_portal_links WHERE access IN (${levels.map(() => '?').join(',')}) ORDER BY sort_order, id`, levels);
}
const portalLinks: Handler = async c => { requireAdmin(c); return { links: await rows('SELECT * FROM att_portal_links ORDER BY sort_order, id'), icons: PORTAL_ICONS }; };
const linkSave: Handler = async c => {
  requireAdmin(c); const id = int(c, 'id'), title = str(c, 'title', true, 60), desc = str(c, 'description', false, 120), url = str(c, 'url', true, 300);
  if (!/^https?:\/\/\S+$/i.test(url)) fail('The link must start with http:// or https://');
  let icon = str(c, 'icon', false, 30) || 'link'; if (!PORTAL_ICONS.includes(icon)) icon = 'link';
  const access = str(c, 'access', false, 10) || 'all'; if (!['all', 'hr', 'admin'].includes(access)) fail('Choose who can see this link');
  if (id) { if (!(await val('SELECT 1 FROM att_portal_links WHERE id=?', [id]))) fail('Link not found', 404); await run('UPDATE att_portal_links SET title=?, description=?, url=?, icon=?, access=? WHERE id=?', [title, desc, url, icon, access, id]); }
  else await run('INSERT INTO att_portal_links (title,description,url,icon,access,sort_order) VALUES (?,?,?,?,?,?)', [title, desc, url, icon, access, 1 + Number(await val('SELECT COALESCE(MAX(sort_order),0) FROM att_portal_links'))]);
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
