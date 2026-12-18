// ===== Location check for clock in / break / clock out =====
// Works only after supabase/12_locations.sql has been run. Before that, nothing changes (clocking works everywhere, as now).
import { rows, val, fail } from '@/lib/server';
import { Ctx, setting } from '@/lib/ctx';

let ready = false;
export async function geoReady(): Promise<boolean> {
  if (ready) return true;
  try { ready = !!(await val("SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='att_branches' AND column_name='radius_m'")); } catch { ready = false; }
  return ready;
}
/** Distance in metres between two GPS points */
export function metres(aLat: number, aLng: number, bLat: number, bLng: number) {
  const R = 6371000, r = (d: number) => d * Math.PI / 180, dLat = r(bLat - aLat), dLng = r(bLng - aLng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(aLat)) * Math.cos(r(bLat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
const sites = () => rows('SELECT id, name, lat, lng, radius_m FROM att_branches WHERE lat IS NOT NULL AND lng IS NOT NULL ORDER BY id');
export const nice = (m: number) => (m >= 1000 ? (m / 1000).toFixed(1) + ' km' : Math.round(m) + ' m');

/** For the page: is the check on for this person, and where can they clock? */
export async function geoInfo(u: any): Promise<{ required: boolean; sites: string[] } | null> {
  if (!(await geoReady())) return null;
  if ((await setting('geo_required', '0')) !== '1' || Number(u.geo_exempt) === 1) return { required: false, sites: [] };
  const s = await sites(); return { required: s.length > 0, sites: s.map((x: any) => x.name) };
}
/** Called before a clock entry is saved. Throws a clear message if the person is not at an allowed location; returns the place to store. */
export async function geoCheck(c: Ctx, u: any) {
  const info = await geoInfo(u); if (!info || !info.required) return null;
  const s = await sites(), b = c.body || {}, lat = Number(b.lat), lng = Number(b.lng), acc = Math.round(Number(b.accuracy) || 0);
  if (b.lat == null || b.lng == null || b.lat === '' || !isFinite(lat) || !isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180 || (lat === 0 && lng === 0))
    fail('We need your location to clock. Allow Location for this website in your browser, switch on GPS, then try again.', 403);
  if (acc > 300) fail(`Your phone's location is not accurate enough (about ${acc} m). Move near a window, switch on GPS or "high accuracy" location, then try again.`, 403);
  let best: any = null;
  for (const x of s) { const d = metres(lat, lng, Number(x.lat), Number(x.lng)); if (!best || d - Number(x.radius_m) < best.d - Number(best.x.radius_m)) best = { x, d }; }
  if (best.d > Number(best.x.radius_m)) fail(`You are about ${nice(best.d)} from ${best.x.name}. Clocking is only allowed at: ${s.map((x: any) => x.name).join(' or ')}.`, 403);
  return { geo_lat: lat, geo_lng: lng, geo_acc: acc, geo_dist: Math.round(best.d), geo_site: String(best.x.name) };
}
