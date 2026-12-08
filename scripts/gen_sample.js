// Generates a SAMPLE (made-up) ARR dataset with planted errors.
const fs = require('fs'), turf = require('@turf/turf');
let seed = 42; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
const villages = [['Rampur Kalan', 24.452, 83.031], ['Bhaluhi', 24.471, 83.074], ['Ghorawal Khurd', 24.433, 83.102], ['Patwadh', 24.498, 83.045], ['Karma', 24.419, 83.058]];
const first = ['Ramesh', 'Suresh', 'Sita', 'Kamla', 'Rajendra', 'Shivnath', 'Phoolmati', 'Bhola', 'Ramdulari', 'Jagdish', 'Munni', 'Lallan', 'Chandrika', 'Basanti', 'Hiralal', 'Geeta', 'Rambali', 'Sukhdei'];
const last = ['Yadav', 'Kol', 'Gond', 'Maurya', 'Patel', 'Kharwar', 'Bind', 'Prajapati', 'Kushwaha', 'Chero'];
const species = ['Mahogany', 'Teak', 'Melia dubia', 'Mango', 'Amla', 'Eucalyptus'];
const plots = [], polys = [], surveys = [];
let n = 0;
for (const [v, la, lo] of villages) {
  for (let k = 0; k < 12; k++) {
    n++;
    const id = 'SB-' + String(n).padStart(3, '0');
    const area = Math.round((0.25 + rnd() * 1.6) * 100) / 100;
    const cx = lo + (k % 4) * 0.006 + rnd() * 0.001, cy = la + Math.floor(k / 4) * 0.006 + rnd() * 0.001;
    const side = Math.sqrt(area * 1e4); const ar = 0.7 + rnd() * 0.6;
    const w = side * ar / 2 / (111320 * Math.cos(cy * Math.PI / 180)), h = side / ar / 2 / 110540;
    const ring = [[cx - w, cy - h], [cx + w * 1.02, cy - h * 0.98], [cx + w, cy + h], [cx - w * 0.98, cy + h * 1.01], [cx - w, cy - h]];
    const sp = species[Math.floor(rnd() * species.length)];
    const planted = Math.round(area * (400 + rnd() * 300));
    const y = rnd() < 0.5 ? 2023 : 2024, m = 6 + Math.floor(rnd() * 3), d = 1 + Math.floor(rnd() * 27);
    plots.push({ plot_id: id, farmer_name: first[Math.floor(rnd() * first.length)] + ' ' + last[Math.floor(rnd() * last.length)], village: v, area_ha: area, species: sp, planting_date: `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`, trees_planted: planted, latitude: cy.toFixed(6), longitude: cx.toFixed(6) });
    polys.push({ id, ring, farmer: plots[plots.length - 1].farmer_name });
  }
}
const P = id => plots.find(p => p.plot_id === id), G = id => polys.find(p => p.id === id);
const scale = (id, f) => { const g = G(id); const c = turf.centroid(turf.polygon([g.ring])).geometry.coordinates; g.ring = g.ring.map(([x, y]) => [c[0] + (x - c[0]) * f, c[1] + (y - c[1]) * f]); };
// --- planted errors ---
scale('SB-004', 1.45); scale('SB-017', 0.6); scale('SB-033', 1.6); scale('SB-050', 1.3);           // area mismatch (2.1x, 0.36x, 2.56x, 1.69x)
polys.splice(polys.findIndex(p => p.id === 'SB-009'), 1); polys.splice(polys.findIndex(p => p.id === 'SB-041'), 1); // not on map
{ const g = G('SB-022'); polys.push({ id: 'SB-061', farmer: 'Rambali Bind', ring: g.ring.map(([x, y]) => [x + 0.0011, y + 0.0003]) }); } // extra polygon overlapping 022, not in list
{ const a = G('SB-026'), b = G('SB-027'); const dx = (b.ring[0][0] - a.ring[1][0]) + 0.0004; b.ring = b.ring.map(([x, y]) => [x - dx, y]); } // overlap 026/027
{ const g = G('SB-045'); const r = g.ring; g.ring = [r[0], r[2], r[1], r[3], r[0]]; } // bow-tie self intersection
P('SB-014').plot_id = 'SB-013'; P('SB-013').farmer_name = 'Kamla Kol';                       // duplicate plot ID (014 row reuses 013)
const dupIdx = plots.findIndex(p => p.plot_id === 'SB-013' && p.farmer_name !== 'Kamla Kol'); polys.splice(polys.findIndex(p => p.id === 'SB-014'), 1);
P('SB-002').farmer_name = 'Ramesh Yadav'; P('SB-003').farmer_name = 'Ramesh Yadaw';           // near-duplicate farmer
P('SB-029').farmer_name = 'Phoolmati Gond'; P('SB-031').farmer_name = 'Phulmati Gond';
['SB-006', 'SB-019'].forEach(id => P(id).species = 'Mahogni'); P('SB-038').species = 'mahagony'; P('SB-052').species = 'Teek'; P('SB-057').species = 'Melia Dubia ';
{ const p = P('SB-035'); [p.latitude, p.longitude] = [p.longitude, p.latitude]; }            // lat/long swapped
['SB-011', 'SB-047'].forEach(id => { const p = P(id); p.latitude = (+p.latitude).toFixed(3); p.longitude = (+p.longitude).toFixed(3); });
{ const p = P('SB-020'), q = P('SB-021'); q.latitude = p.latitude; q.longitude = p.longitude; } // same GPS
{ const p = P('SB-055'); p.latitude = (+p.latitude + 0.012).toFixed(6); }                       // GPS 1.3 km away
P('SB-058').area_ha = 24.5;                                                                       // acre/ha style error
P('SB-059').species = '';
// --- survival survey ---
const notSurveyed = new Set(['SB-007', 'SB-024', 'SB-036', 'SB-048', 'SB-060']);
for (const p of plots) {
  if (notSurveyed.has(p.plot_id) || (p.plot_id === 'SB-013' && p.farmer_name !== 'Kamla Kol')) continue;
  let base = 0.86 + rnd() * 0.12;
  const sp = p.species.toLowerCase();
  if (p.village === 'Bhaluhi' && /mah/.test(sp)) base = 0.15 + rnd() * 0.3;   // mahogany die-off hotspot
  else if (/mah/.test(sp)) base = 0.62 + rnd() * 0.15;
  if (p.village === 'Karma' && rnd() < 0.4) base = 0.7 + rnd() * 0.1;
  const checked = Math.min(p.trees_planted, 100); const alive = Math.round(checked * base);
  const g = G(p.plot_id); let la = +p.latitude, lo = +p.longitude;
  if (g) { const c = turf.centroid(turf.polygon([g.ring])).geometry.coordinates; lo = c[0] + (rnd() - 0.5) * 0.0004; la = c[1] + (rnd() - 0.5) * 0.0004; }
  const date = p.plot_id === 'SB-016' ? '2025-01-10' : `2026-${String(9 + Math.floor(rnd() * 3)).padStart(2, '0')}-${String(1 + Math.floor(rnd() * 27)).padStart(2, '0')}`;
  surveys.push({ plot_id: p.plot_id, survey_date: date, surveyor: ['Anil', 'Pooja', 'Ravi'][Math.floor(rnd() * 3)], trees_checked: checked, trees_alive: alive, latitude: la.toFixed(6), longitude: lo.toFixed(6) });
}
{ const s = surveys.find(s => s.plot_id === 'SB-028'); s.trees_alive = s.trees_checked + 12; }        // impossible
{ const s = surveys.find(s => s.plot_id === 'SB-042'); s.survey_date = '2023-03-14'; }                // before planting? check planting
{ const s = surveys.find(s => s.plot_id === 'SB-051'); s.latitude = (+s.latitude + 0.02).toFixed(6); } // surveyed far away
surveys.push({ plot_id: 'SB-099', survey_date: '2026-10-05', surveyor: 'Ravi', trees_checked: 80, trees_alive: 71, latitude: '24.4602', longitude: '83.0410' });
// planting date for 042 after survey
P('SB-042').planting_date = '2023-07-20';
const csv = rows => { const h = Object.keys(rows[0]); return [h.join(','), ...rows.map(r => h.map(k => /[",]/.test(String(r[k])) ? `"${String(r[k]).replace(/"/g, '""')}"` : r[k]).join(','))].join('\n') + '\n'; };
const kml = `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>Sample ARR plots (made-up)</name>\n` + polys.map(p => `<Placemark><name>${p.id}</name><ExtendedData><SchemaData><SimpleData name="Plot_ID">${p.id}</SimpleData><SimpleData name="Farmer">${p.farmer}</SimpleData></SchemaData></ExtendedData><Polygon><outerBoundaryIs><LinearRing><coordinates>${p.ring.map(c => c[0].toFixed(7) + ',' + c[1].toFixed(7) + ',0').join(' ')}</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark>`).join('\n') + '\n</Document></kml>\n';
const out = process.argv[2]; fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(out + '/sample_plot_list.csv', csv(plots)); fs.writeFileSync(out + '/sample_boundaries.kml', kml); fs.writeFileSync(out + '/sample_survival_survey.csv', csv(surveys));
fs.writeFileSync(out + '/sample.js', '/* Made-up sample data with planted errors */\nwindow.SAMPLE=' + JSON.stringify({ plots: csv(plots), kml, survey: csv(surveys) }).replace(/</g, '\\u003c') + ';\n');
console.log(plots.length, polys.length, surveys.length);
