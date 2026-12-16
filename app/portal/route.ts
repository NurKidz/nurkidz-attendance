// The Portal page shown in the Portal tab (replaces portal.php). Only logged-in people can open it.
import { NextRequest } from 'next/server';
import { unsign, row, begin, finish } from '@/lib/server';
import { PORTAL_HTML } from '@/lib/portal_html';
import { portalLinksFor, userDepartments, allDepartments } from '@/lib/h_portal';
export const dynamic = 'force-dynamic'; export const runtime = 'nodejs';
const page = (body: string, status = 200) => new Response(body, { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Frame-Options': 'SAMEORIGIN' } });
export async function GET(req: NextRequest) {
  begin();
  try {
    const s = unsign(req.cookies.get('nk')?.value);
    const u = s?.uid ? await row('SELECT * FROM att_users WHERE id=? AND active=1', [s.uid]) : null;
    if (!u || u.session_version != (s.ver ?? 0) || u.must_change_password) return page('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Please log in</title><body style="font-family:system-ui,sans-serif;padding:32px;text-align:center"><h2>Please log in first</h2><p>Open the Nurkidz Attendance website and log in. The portal opens from the Portal tab.</p><p><a href="/" target="_top">Go to the login page</a></p></body>', 401);
    const data = JSON.stringify({ name: u.full_name, role: u.role, position: u.position || '', csrf: s.csrf, links: await portalLinksFor(u), depts: await userDepartments(u.id), allDepts: u.role === 'admin' ? await allDepartments() : [] }).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026').replace(/'/g, '\\u0027');
    return page(PORTAL_HTML.replace('/*__PORTAL_DATA__*/null', () => data));
  } catch (e) { console.error(e); return page('<p style="font-family:system-ui;padding:24px">The portal could not load. Please try again.</p>', 500); }
  finally { await finish(); }
}
