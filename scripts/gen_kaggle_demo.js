/* Builds the Kaggle demo inputs.
   REAL:      q1_agroforestry_farmer_RAW.csv (Kaggle sarty077/agroforestry-farmer, MIT), untouched.
   DERIVED:   kaggle_plot_list.csv  = same real values, renamed to app columns, acre -> ha, main species picked from the 38 species columns.
   SYNTHETIC: kaggle_boundaries_SYNTHETIC.kml and kaggle_survival_SYNTHETIC.csv = made up to match the real plot IDs, areas, species and dates.
              The real dataset has no GPS, no boundaries and no survival data. Locations are invented (Maharashtra-like coordinates).
   Run: node gen_kaggle_demo.js   (needs @turf/turf 6.5.0) */
const fs = require('fs'), path = require('path'), turf = require('@turf/turf');
const dir = path.join(__dirname, '..', 'data', 'kaggle-real-plus-synthetic');
let seed = 20231005; const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const gauss = () => { let u = 0, v = 0; while (!u) u = rnd(); while (!v) v = rnd(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
const AC = 0.404686;
const csv = fs.readFileSync(path.join(dir, 'q1_agroforestry_farmer_RAW.csv'), 'utf8').split(/\r?\n/).filter(Boolean).map(l => l.split(','));
const H = csv[0], R = csv.slice(1);
const c = n => H.indexOf(n), sp0 = c('mango_native'), spCols = H.slice(sp0);
const pretty = s => s.replace(/ _/g, '_').split('_').map(w => w[0].toUpperCase() + w.slice(1)).join(' ').replace(/^(\w+) (.+)$/, '$1 ($2)');
const q = v => /[",]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;

/* ---- derived plot list (real values) ---- */
const plots = R.map(r => {
  const counts = r.slice(sp0).map(Number);
  const top = counts.indexOf(Math.max(...counts));
  return {
    plot_id: r[c('uid')], farmer_name: r[c('farmer_name')], village: 'Block ' + r[c('Block')].toUpperCase(), district: 'District ' + r[c('District')],
    plantation_type: r[c('plantation_type_dense_fruit')], program_year: r[c('program_year')],
    area_ha: +(+r[c('area_f4f_acre')] * AC).toFixed(3), total_land_ha: +(+r[c('total_land_area_acre')] * AC).toFixed(3),
    species: pretty(spCols[top]), species_count: counts.filter(x => x > 0).length,
    planting_date: r[c('plantation_date')], trees_planted: r[c('trees_planted')], species_sum: counts.reduce((a, b) => a + b, 0),
    kml_uploaded: r[c('kml_uploaded')], contract_date: r[c('contract_date')]
  };
});
const cols = Object.keys(plots[0]);
fs.writeFileSync(path.join(dir, 'kaggle_plot_list.csv'), [cols.join(','), ...plots.map(p => cols.map(k => q(String(p[k]))).join(','))].join('\n') + '\n');

/* ---- synthetic boundaries ---- */
const centres = { 'District A|Block P': [75.32, 19.86], 'District A|Block Q': [75.37, 19.90], 'District B|Block R': [75.58, 20.03], 'District B|Block S': [75.63, 20.07] };
const placed = {}; const feats = [];
const INJ = { missing: plots.filter(p => p.kml_uploaded !== 'Yes').map(p => p.plot_id), selfCross: 'id_12', overlap: ['id_40', 'id_41'], extra: 'id_56' };
function rect(cx, cy, ha) {
  const m2 = ha * 1e4, ratio = 1.2 + rnd() * 1.3, w = Math.sqrt(m2 / ratio), h = m2 / w;
  const kx = 1 / (111320 * Math.cos(cy * Math.PI / 180)), ky = 1 / 110540, j = () => (rnd() - 0.5) * 0.06;
  const pts = [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]].map(([x, y]) => [cx + x * kx * (1 + j()), cy + y * ky * (1 + j())]);
  const f = turf.polygon([[...pts, pts[0]]]); const s = Math.sqrt(m2 / turf.area(f));
  return turf.transformScale(f, s);
}
for (const p of plots) {
  const k = p.district + '|' + p.village, n = (placed[k] = (placed[k] || 0) + 1);
  const [lx, ly] = centres[k], col = (n - 1) % 6, row = Math.floor((n - 1) / 6);
  const cx = lx + col * 0.0035 + (rnd() - 0.5) * 0.0006, cy = ly + row * 0.0035 + (rnd() - 0.5) * 0.0006;
  p._c = [cx, cy];
  if (INJ.missing.includes(p.plot_id)) continue;                       // real field: kml_uploaded = No
  const mapHa = Math.min(p.area_ha, p.total_land_ha) * (1 + gauss() * 0.04); // assumption: boundary walked on the farmer's real land
  let f = rect(cx, cy, Math.max(mapHa, 0.05));
  if (p.plot_id === INJ.selfCross) { const r = f.geometry.coordinates[0]; [r[1], r[2]] = [r[2], r[1]]; }
  feats.push({ id: p.plot_id, farmer: p.farmer_name, f });
}
// overlap: move id_41 onto the edge of id_40
const a = feats.find(x => x.id === INJ.overlap[0]), b = feats.find(x => x.id === INJ.overlap[1]);
if (a && b) { const ca = turf.centroid(a.f).geometry.coordinates, cb = turf.centroid(b.f).geometry.coordinates; b.f = turf.transformTranslate(b.f, turf.distance(cb, ca, { units: 'kilometers' }) - 0.045, turf.bearing(cb, ca)); plots.find(p => p.plot_id === b.id)._c = turf.centroid(b.f).geometry.coordinates; }
// extra polygon not in the plot list
feats.push({ id: INJ.extra, farmer: '', f: rect(75.635, 20.09, 0.6) });
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/g, '?');
const kml = `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>SYNTHETIC boundaries for Kaggle agroforestry plots (not real locations)</name>\n` +
  feats.map(x => `<Placemark><name>${x.id}</name><ExtendedData><SchemaData><SimpleData name="Plot_ID">${x.id}</SimpleData><SimpleData name="Farmer">${esc(x.farmer)}</SimpleData><SimpleData name="Data">SYNTHETIC</SimpleData></SchemaData></ExtendedData><Polygon><outerBoundaryIs><LinearRing><coordinates>${x.f.geometry.coordinates[0].map(p => p[0].toFixed(7) + ',' + p[1].toFixed(7) + ',0').join(' ')}</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark>`).join('\n') + '\n</Document></kml>\n';
fs.writeFileSync(path.join(dir, 'kaggle_boundaries_SYNTHETIC.kml'), kml);

/* ---- synthetic survival survey (round Oct-Nov 2026) ---- */
const base = { Bamboo: 0.9 }; const SURV = ['Surveyor 1', 'Surveyor 2', 'Surveyor 3', 'Surveyor 4'];
const INJS = { never: 'id_29', far: 'id_17', alivePlus: 'id_47', low: ['id_11', 'id_44', 'id_45'] };
const rows = [];
for (const p of plots) {
  if (p.plot_id === INJS.never) continue;
  const planted = +p.trees_planted, checked = Math.min(planted, 100);
  let rate = (base[p.species] || 0.84) + gauss() * 0.05; if (INJS.low.includes(p.plot_id)) rate = 0.45 + rnd() * 0.2;
  rate = Math.max(0.3, Math.min(0.99, rate));
  let alive = Math.round(checked * rate); if (p.plot_id === INJS.alivePlus) alive = checked + 5;
  const d = new Date(2026, 9, 12 + Math.floor(rnd() * 45)), ds = d.toISOString().slice(0, 10);
  let [lon, lat] = p._c; lon += (rnd() - 0.5) * 0.0002; lat += (rnd() - 0.5) * 0.0002;
  if (p.plot_id === INJS.far) lat += 0.006;
  rows.push([p.plot_id, ds, SURV[Math.floor(rnd() * 4)], p.species, checked, alive, lat.toFixed(6), lon.toFixed(6), 'SYNTHETIC']);
}
fs.writeFileSync(path.join(dir, 'kaggle_survival_SYNTHETIC.csv'), ['plot_id,survey_date,surveyor,species,trees_checked,trees_alive,latitude,longitude,data'].concat(rows.map(r => r.join(','))).join('\n') + '\n');
console.log(JSON.stringify({ plots: plots.length, polygons: feats.length, surveyRows: rows.length, injectedMap: INJ, injectedSurvey: INJS }));
