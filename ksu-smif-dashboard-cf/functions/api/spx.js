// GET  /api/spx                     -> the latest S&P 500 constituent weights (refreshed every weekday by the cron trigger)
// POST /api/spx  {action:"refresh"} -> fetch State Street's SPY holdings file right now      (header x-admin-key)
// POST /api/spx  {data:{...}}       -> save weights from an uploaded file (parsed in the browser) (header x-admin-key)
import { xlsxRows } from '../../lib/xlsx-lite.js';
import { parseHoldings } from '../../site/js/spx.js';

const SPY_URL = 'https://www.ssga.com/library-content/products/fund-data/etfs/us/holdings-daily-us-en-spy.xlsx'; // "Download All Holdings: Daily" on State Street's SPY page
const json = (o, s = 200, h = {}) => new Response(JSON.stringify(o), { status: s, headers: { 'content-type': 'application/json', ...h } });
const authorized = (request, env) => !!env.ADMIN_KEY && (request.headers.get('x-admin-key') || '') === env.ADMIN_KEY;

export async function refreshSpx(env, why = 'scheduled') {
  const prev = (await env.SMIF_KV.get('spx-weights', 'json')) || null;
  const r = await fetch(env.SPY_HOLDINGS_URL || SPY_URL, { headers: { 'user-agent': 'Mozilla/5.0 (compatible; KSU-SMIF-Dashboard/1.0; +https://smif.ksusmif.workers.dev)', accept: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,*/*' } });
  if (!r.ok) throw new Error(`State Street answered HTTP ${r.status}`);
  const parsed = parseHoldings(await xlsxRows(await r.arrayBuffer()), prev?.constituents || []);
  const doc = { ...parsed, source: 'State Street SPY daily holdings', fetchedAt: new Date().toISOString(), how: why };
  await env.SMIF_KV.put('spx-weights', JSON.stringify(doc));
  await env.SMIF_KV.put('spx-status', JSON.stringify({ ok: true, at: doc.fetchedAt, asOf: doc.asOf, count: doc.count }));
  return doc;
}

export async function onRequest({ request, env, waitUntil }) {
  const kv = env.SMIF_KV;
  if (!kv) return json({ error: 'KV storage is not bound' }, 500);
  if (request.method === 'GET') {
    const [doc, status] = await Promise.all([kv.get('spx-weights', 'json'), kv.get('spx-status', 'json')]);
    return json({ spx: doc || null, status: status || null }, 200, { 'cache-control': 'public, max-age=300' });
  }
  if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  if (!authorized(request, env)) return json({ error: 'Wrong or missing passcode' }, 401);
  let body = {}; try { body = await request.json(); } catch { /* empty */ }
  if (body.action === 'refresh') {
    try { const d = await refreshSpx(env, 'manual'); return json({ ok: true, asOf: d.asOf, count: d.count }); }
    catch (e) { await kv.put('spx-status', JSON.stringify({ ok: false, at: new Date().toISOString(), error: String(e.message || e) })); return json({ error: String(e.message || e) }, 502); }
  }
  const d = body.data;
  if (!d || !Array.isArray(d.constituents) || d.constituents.length < 400 || !d.sectorWeights) return json({ error: 'Expected about 500 constituents with weights' }, 400);
  const clean = d.constituents.map((x) => ({ ticker: String(x.ticker).slice(0, 10), name: String(x.name || '').slice(0, 80), weight: +x.weight || 0, sector: String(x.sector || '').slice(0, 40) })).filter((x) => x.weight > 0);
  const doc = { asOf: d.asOf || null, constituents: clean, sectorWeights: d.sectorWeights, count: clean.length, source: String(body.source || 'Uploaded file').slice(0, 80), fetchedAt: new Date().toISOString(), how: 'upload' };
  await kv.put('spx-weights', JSON.stringify(doc));
  await kv.put('spx-status', JSON.stringify({ ok: true, at: doc.fetchedAt, asOf: doc.asOf, count: doc.count, how: 'upload' }));
  return json({ ok: true, count: doc.count, asOf: doc.asOf });
}
