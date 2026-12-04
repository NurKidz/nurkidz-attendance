// ===== CUSTOM PAGES (admin adds new tabs to the hamburger menu, with their own columns and records) =====
import { rows, row, val, run, fail, now } from '@/lib/server';
import { Handler, str, int, q, requireLogin, requireAdmin, isHr } from '@/lib/ctx';

export const ICON_CHOICES = ['file', 'people', 'timeoff', 'clock', 'payroll', 'send', 'check', 'bell', 'portal', 'work'];
const allowed = (u: any, access: string) => u.role === 'admin' || access === 'all' || (access === 'hr' && isHr(u));
export async function menuPages(u: any) {
  return (await rows('SELECT id, title, icon, access FROM att_pages ORDER BY sort_order, id')).filter(p => allowed(u, p.access));
}
const parseColumns = (text: string) => {
  const cols: any[] = [], seen = new Set<string>();
  for (const line of text.split(/\r?\n/)) {
    const t = line.trim(); if (!t) continue; const [label, kindRaw] = t.split(':').map(x => x.trim()); const kind = ['number', 'date'].includes((kindRaw || '').toLowerCase()) ? kindRaw.toLowerCase() : 'text';
    let key = label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'col'; while (seen.has(key)) key += '_x'; seen.add(key);
    if (label.length > 60) fail('A column name is too long'); cols.push({ key, label, type: kind });
  }
  if (!cols.length) fail('Add at least one column (one per line)'); if (cols.length > 25) fail('Maximum 25 columns'); return cols;
};
const pagesAdmin: Handler = async c => { requireAdmin(c); return { pages: await rows('SELECT * FROM att_pages ORDER BY sort_order, id'), icons: ICON_CHOICES }; };
const pageSave: Handler = async c => {
  requireAdmin(c); const id = int(c, 'id'), title = str(c, 'title', true, 40), icon = ICON_CHOICES.includes(str(c, 'icon')) ? str(c, 'icon') : 'file', access = str(c, 'access', false, 10) || 'all';
  if (!['all', 'hr', 'admin'].includes(access)) fail('Choose who can open this page'); const cols = parseColumns(str(c, 'columns', true, 3000));
  if (id) { if (!(await val('SELECT 1 FROM att_pages WHERE id=?', [id]))) fail('Page not found', 404); await run('UPDATE att_pages SET title=?, icon=?, access=?, columns=?::jsonb WHERE id=?', [title, icon, access, JSON.stringify(cols), id]); }
  else await run('INSERT INTO att_pages (title, icon, access, columns, sort_order) VALUES (?,?,?,?::jsonb,?)', [title, icon, access, JSON.stringify(cols), 1 + Number(await val('SELECT COALESCE(MAX(sort_order),0) FROM att_pages'))]);
  return pagesAdmin(c);
};
const pageDelete: Handler = async c => { requireAdmin(c); await run('DELETE FROM att_pages WHERE id=?', [int(c, 'id')]); return pagesAdmin(c); };
const pageMove: Handler = async c => {
  requireAdmin(c); const id = int(c, 'id'), dir = int(c, 'dir') < 0 ? -1 : 1, ids = (await rows('SELECT id FROM att_pages ORDER BY sort_order, id')).map(r => Number(r.id)), i = ids.indexOf(id), j = i + dir;
  if (i >= 0 && j >= 0 && j < ids.length) { [ids[i], ids[j]] = [ids[j], ids[i]]; for (let n = 0; n < ids.length; n++) await run('UPDATE att_pages SET sort_order=? WHERE id=?', [n + 1, ids[n]]); } return pagesAdmin(c);
};
const pageData: Handler = async c => {
  const u = requireLogin(c), p = await row('SELECT * FROM att_pages WHERE id=?', [Number(q(c, 'id', '0'))]) ?? fail('Page not found', 404); if (!allowed(u, p.access)) fail('You cannot open this page', 403);
  return { page: p, rows: await rows('SELECT id, data, created_at FROM att_page_rows WHERE page_id=? ORDER BY id DESC', [p.id]), can_edit: u.role === 'admin' };
};
const rowSave: Handler = async c => {
  const me = requireAdmin(c), pid = int(c, 'page_id'), id = int(c, 'id'), p = await row('SELECT * FROM att_pages WHERE id=?', [pid]) ?? fail('Page not found', 404), data: any = {};
  for (const col of p.columns) { const v = String((c.body.data ?? {})[col.key] ?? '').trim(); if (v.length > 1000) fail(col.label + ' is too long');
    if (col.type === 'number' && v !== '' && isNaN(Number(v))) fail(col.label + ' must be a number'); if (col.type === 'date' && v !== '' && !/^\d{4}-\d{2}-\d{2}$/.test(v)) fail(col.label + ' must be a date'); data[col.key] = v; }
  if (id) await run('UPDATE att_page_rows SET data=?::jsonb WHERE id=? AND page_id=?', [JSON.stringify(data), id, pid]);
  else await run('INSERT INTO att_page_rows (page_id, data, created_by, created_at) VALUES (?,?::jsonb,?,?)', [pid, JSON.stringify(data), me.id, now()]);
  return { ok: true };
};
const rowDelete: Handler = async c => { requireAdmin(c); await run('DELETE FROM att_page_rows WHERE id=?', [int(c, 'id')]); return { ok: true }; };
export const PAGE_ROUTES: Record<string, ['GET' | 'POST', Handler]> = {
  pages_admin: ['GET', pagesAdmin], page_save: ['POST', pageSave], page_delete: ['POST', pageDelete], page_move: ['POST', pageMove], page_data: ['GET', pageData], page_row_save: ['POST', rowSave], page_row_delete: ['POST', rowDelete],
};
