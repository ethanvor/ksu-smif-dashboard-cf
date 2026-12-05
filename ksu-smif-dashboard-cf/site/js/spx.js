// S&P 500 constituent weights from a holdings file: State Street's daily SPY holdings export (the SPDR S&P 500 ETF,
// which tracks the index), or a Bloomberg export of SPX Index members (ticker, weight, GICS sector).
// Pure function, shared by the Worker (daily refresh) and the browser (manual upload).
export const GICS11 = ['Information Technology', 'Financials', 'Health Care', 'Consumer Discretionary', 'Communication Services', 'Industrials', 'Consumer Staples', 'Energy', 'Real Estate', 'Materials', 'Utilities'];
const SECTOR_ALIASES = { 'telecommunication services': 'Communication Services', 'communication': 'Communication Services', 'communications': 'Communication Services', 'information tech': 'Information Technology', 'technology': 'Information Technology', 'it': 'Information Technology', 'health care': 'Health Care', 'healthcare': 'Health Care', 'consumer disc': 'Consumer Discretionary', 'consumer cyclical': 'Consumer Discretionary', 'consumer defensive': 'Consumer Staples', 'financial': 'Financials', 'financial services': 'Financials', 'basic materials': 'Materials', 'real estate': 'Real Estate' };
export function gicsSectorName(s) {
  const t = String(s || '').trim(); if (!t) return '';
  const hit = GICS11.find((x) => x.toLowerCase() === t.toLowerCase()); if (hit) return hit;
  return SECTOR_ALIASES[t.toLowerCase()] || '';
}
const MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
function findAsOf(rows) {
  for (const r of rows.slice(0, 12)) for (const c of r || []) {
    const s = String(c ?? '');
    let m = s.match(/(\d{1,2})-([A-Za-z]{3})-(\d{4})/); if (m && MON[m[2].toLowerCase()]) return `${m[3]}-${String(MON[m[2].toLowerCase()]).padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    m = s.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/); if (m) return `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`;
    m = s.match(/(\d{4})-(\d{2})-(\d{2})/); if (m) return m[0];
  }
  return null;
}
/**
 * rows: array of arrays (first sheet). Returns { asOf, constituents:[{ticker,name,weight,sector}], sectorWeights, count, totalRaw }.
 * Throws with a plain-English message if it can't find the columns.
 */
export function parseHoldings(rows, prev = []) {
  const norm = (v) => String(v ?? '').toLowerCase().replace(/[^a-z]/g, '');
  const hi = rows.slice(0, 40).findIndex((r) => (r || []).some((c) => ['ticker', 'symbol'].includes(norm(c))) && (r || []).some((c) => /weight/.test(norm(c))));
  if (hi < 0) throw new Error('Couldn\'t find the Ticker and Weight columns. Use State Street\'s SPY daily holdings file or a Bloomberg export with Ticker, Weight and GICS Sector.');
  const H = rows[hi].map(norm);
  const col = (...names) => H.findIndex((h) => names.some((n) => h === n || h.startsWith(n)));
  const cT = col('ticker', 'symbol'), cW = col('weight', 'indexweight', 'indxmweight', 'percentweight'), cN = col('name', 'company', 'security'), cS = col('sector', 'gicssector', 'gicssectorname');
  const prevBy = Object.fromEntries(prev.map((x) => [x.ticker, x]));
  const out = [];
  for (const r of rows.slice(hi + 1)) {
    if (!r) continue;
    let t = String(r[cT] ?? '').trim().toUpperCase().replace(/\s+EQUITY$/, '').replace(/\s+[A-Z]{2}$/, '').replace(/[./]/g, '-');
    const w = typeof r[cW] === 'number' ? r[cW] : parseFloat(String(r[cW] ?? '').replace(/[%,]/g, ''));
    if (!/^[A-Z][A-Z0-9-]{0,7}$/.test(t) || !(w > 0) || /^(CASH|USD|CASH_USD|ESH\d|SPX|SPY)$/.test(t)) continue;
    const name = String(r[cN] ?? '').trim();
    if (/^(us dollar|cash|s&p500 emini|e-mini)/i.test(name)) continue;
    const sector = gicsSectorName(r[cS]) || prevBy[t]?.sector || '';
    out.push({ ticker: t, name: name || prevBy[t]?.name || t, weight: w, sector });
  }
  if (out.length < 400) throw new Error(`Only ${out.length} stocks found — an S&P 500 file should list about 500.`);
  const total = out.reduce((s, x) => s + x.weight, 0); // SPY lists percents (sum ≈ 100), Bloomberg can be either
  out.forEach((x) => { x.weight = +(x.weight / total).toFixed(8); });
  out.sort((a, b) => b.weight - a.weight);
  const sectorWeights = Object.fromEntries(GICS11.map((s) => [s, +out.filter((x) => x.sector === s).reduce((t, x) => t + x.weight, 0).toFixed(8)]));
  return { asOf: findAsOf(rows), constituents: out, sectorWeights, count: out.length, unsectored: out.filter((x) => !x.sector).map((x) => x.ticker) };
}
