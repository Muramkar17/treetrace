/* Plot & Survival QC engine. Pure functions, runs in browser (window.QC) and node (module.exports).
   Needs turf (window.turf or require('@turf/turf')). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('@turf/turf'));
  else root.QC = factory(root.turf);
})(typeof self !== 'undefined' ? self : this, function (turf) {
  'use strict';

  const DEFAULTS = {
    survivalMin: 85,        // % below this is flagged
    survivalCritical: 50,   // % below this is high severity
    areaTolPct: 20,         // declared vs map area
    areaTolHa: 0.1,
    maxPlotHa: 20,          // bigger than this is unusual for smallholder ARR
    maxTreesPerHa: 2000,    // planting density above this is unusual (check area or count)
    surveyMaxMonths: 12,
    overlapMinM2: 100,
    gpsTolM: 50,            // list GPS point distance outside own polygon
    surveyGpsTolM: 100,
    nameSimilarity: 0.85,
    asOf: null              // 'YYYY-MM-DD', default today
  };

  /* ---------- column detection ---------- */
  const SYN = {
    plot_id: ['plot id', 'plot_id', 'plotid', 'plot no', 'plot number', 'plot code', 'parcel id', 'unique id', 'uid', 'plot', 'id'],
    farmer: ['farmer', 'farmer name', 'name of farmer', 'farmer_name', 'farmer nam', 'name of fa', 'beneficiary', 'owner', 'name'],
    village: ['village', 'name of village', 'gram', 'village name', 'block', 'taluka', 'tehsil'],
    area_ha: ['area ha', 'area (ha)', 'area_ha', 'area in ha', 'declared area', 'area', 'calculated', 'area hectare'],
    land_total: ['total land ha', 'total land', 'land holding', 'landholding', 'total land area'],
    species: ['species', 'specie', 'species name', 'tree species', 'species_name'],
    planting_date: ['planting date', 'date of planting', 'plantation date', 'planting_date', 'year of plantation', 'date planted', 'year spp', 'plantation year', 'year planted'],
    trees_planted: ['trees planted', 'no of trees', 'number of trees', 'trees_planted', 'saplings planted', 'tree count', 'trees'],
    lat: ['lat', 'latitude', 'gps lat', 'y'],
    lon: ['lon', 'long', 'longitude', 'lng', 'gps long', 'x'],
    survey_date: ['survey date', 'survey_date', 'date of survey', 'monitoring date', 'date', 'today', 'start'],
    trees_checked: ['trees checked', 'trees_checked', 'trees counted', 'sampled trees', 'trees surveyed', 'total checked'],
    trees_alive: ['trees alive', 'trees_alive', 'alive', 'surviving trees', 'alive trees', 'live trees'],
    surveyor: ['surveyor', 'enumerator', 'surveyed by', 'username']
  };
  const norm = s => String(s == null ? '' : s).toLowerCase().replace(/^.*\//, '').replace(/[_\-.]+/g, ' ').replace(/[^a-z0-9() ]/g, '').replace(/\s+/g, ' ').trim();
  function detectColumns(headers, fields) {
    const map = {}, used = new Set();
    const hs = headers.map(h => ({ h, n: norm(h) }));
    for (const f of fields) {
      const syn = SYN[f] || [f];
      let hit = null;
      for (const s of syn) { hit = hs.find(x => !used.has(x.h) && x.n === s); if (hit) break; }
      if (!hit) for (const s of syn) { if (s.length < 4) continue; hit = hs.find(x => !used.has(x.h) && x.n.includes(s) && !(f === 'farmer' && /\b(id|code|no|uid)$/.test(x.n))); if (hit) break; } // 'Farmer_ID' is not the farmer's name
      if (hit) { map[f] = hit.h; used.add(hit.h); }
    }
    return map;
  }

  const PLOT_FIELDS = ['plot_id', 'farmer', 'village', 'land_total', 'area_ha', 'species', 'planting_date', 'trees_planted', 'lat', 'lon'];
  const SURVEY_FIELDS = ['plot_id', 'survey_date', 'trees_checked', 'trees_alive', 'species', 'lat', 'lon', 'surveyor'];
  // user's answers from the "quick check" popup: {field: header} picks a column, {field: null} means "not in this file"
  function applyMap(map, over, headers) {
    if (!over) return map;
    const out = Object.assign({}, map);
    for (const [f, h] of Object.entries(over)) {
      if (h === null) { delete out[f]; continue; }
      if (!headers.includes(h)) continue;
      for (const k of Object.keys(out)) if (out[k] === h && k !== f) delete out[k];
      out[f] = h;
    }
    return out;
  }
  /* Which columns is the auto-detect NOT sure about? Returns a short list of questions (empty = all clear).
     Only for uploaded tables (never for a KML alone), only key fields, and only when there is a real choice to make. */
  const ASK = {
    plots: [['plot_id', 'Which column is the plot ID?', 'Every check links plots by this ID.', true], ['area_ha', 'Which column has the plot area?', 'Used to compare paper area with map area.', true], ['farmer', 'Which column has the farmer name?', 'Used to find duplicate farmers.', false], ['village', 'Which column has the village?', 'Used for village-wise survival and duplicate checks.', false], ['species', 'Which column has the species?', 'Used for species-wise survival.', false], ['trees_planted', 'Which column has the number of trees planted?', 'Used to estimate trees to replant.', false]],
    survey: [['plot_id', 'Which column is the plot ID in the survey?', 'Each survey row is matched to a plot by this.', true], ['trees_alive', 'Which column has the trees alive?', 'Survival = alive ÷ checked.', true], ['trees_checked', 'Which column has the trees checked (counted)?', 'Without it, trees planted is used instead.', false], ['survey_date', 'Which column has the survey date?', 'Used to find old surveys.', false]]
  };
  // everyday Hindi / field words people use as column names
  const ALIAS = { plot_id: /plot|khasra|survey no|parcel|uid|code/i, area_ha: /area|kshetra|rakba|acre|hect/i, farmer: /kisan|kisaan|naam|name|beneficiar|owner/i, village: /gaon|gram|vill|panchayat/i, species: /prajati|species|spp|ped ka|tree type|crop/i, trees_planted: /paudh|sapling|planted|no.? of trees|tree count/i, trees_alive: /jeevit|zinda|alive|live|surviv/i, trees_checked: /count|checked|ginti|total trees|sampled/i, survey_date: /date|tarikh|visit|day/i };
  const SYN_ALL = f => (SYN[f] || [f]);
  function hits(headers, f) { return headers.filter(h => { const n = norm(h); return SYN_ALL(f).some(s => n === s || (s.length >= 4 && n.includes(s))); }); }
  function sampleVals(rows, h) { const out = []; for (const r of rows) { const v = String(r[h] == null ? '' : r[h]).trim(); if (v && !out.includes(v)) out.push(v); if (out.length >= 3) break; } return out; }
  function reviewColumns(input) {
    const qs = [];
    for (const kind of ['plots', 'survey']) {
      const rows = input[kind] || []; if (!rows.length) continue;
      const headers = Object.keys(rows[0] || {});
      const map = detectColumns(headers, kind === 'plots' ? PLOT_FIELDS : SURVEY_FIELDS);
      const used = new Set(Object.values(map));
      const free = headers.filter(h => !used.has(h));
      for (const [f, q, why, key] of ASK[kind]) {
        const cand = hits(headers, f);
        let reason = null;
        const like = free.filter(h => hits([h], f).length || (ALIAS[f] && ALIAS[f].test(h)));
        if (!map[f]) { if (key && free.length) reason = 'not found'; else if (!key && like.length) reason = 'not found'; }
        else if (key && cand.filter(h => h !== map[f] && !Object.values(map).includes(h)).length) reason = 'two columns look right';
        if (reason) qs.push({ kind, field: f, question: q, why, reason, guess: map[f] || like[0] || null, options: headers, required: key, samples: Object.fromEntries(headers.map(h => [h, sampleVals(rows, h)])) });
      }
      if (kind === 'plots' && map.area_ha && !/acre|\(ac\)|\bac\b|hect|\bha\b/i.test(norm(map.area_ha) + ' ' + map.area_ha)) {
        const v = rows.map(r => num(r[map.area_ha])).filter(x => isFinite(x) && x > 0).sort((a, b) => a - b);
        const med = v.length ? v[Math.floor(v.length / 2)] : 0;
        if (v.length && (med >= 2.5 || v[v.length - 1] > 20)) qs.push({ kind, field: 'area_unit', question: `Is "${map.area_ha}" in hectares or acres?`, why: `The column name has no unit and the values are fairly large (middle value ${r2(med)}). Acres are converted to hectares.`, reason: 'unit unclear', guess: 'ha', options: ['ha', 'acre'], required: true, samples: {} });
      }
    }
    return qs;
  }

  /* ---------- small helpers ---------- */
  const num = v => { if (v === '' || v == null) return NaN; const n = parseFloat(String(v).replace(/,/g, '')); return n; };
  const key = v => String(v == null ? '' : v).trim().toUpperCase();
  const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  function parseDate(v) {
    if (v == null || v === '') return null;
    if (v instanceof Date) return isNaN(v) ? null : new Date(v.getFullYear(), v.getMonth(), v.getDate());
    const s = String(v).trim();
    let m;
    const mk = (y, mo, d) => { const x = new Date(y, mo, d); return x.getMonth() === mo && x.getDate() === d ? x : null; }; // null for impossible dates like 31-Jun
    if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) return mk(+m[1], m[2] - 1, +m[3]);
    if ((m = s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})$/))) { let y = +m[3]; if (y < 100) y += 2000; return mk(y, m[2] - 1, +m[1]); }
    if ((m = s.match(/^(\d{1,2})[\s\-\/.]([A-Za-z]{3,9})[\s\-\/.,]+(\d{2,4})$/))) { const mo = MONTHS.indexOf(m[2].slice(0, 3).toLowerCase()); if (mo >= 0) { let y = +m[3]; if (y < 100) y += 2000; return mk(y, mo, +m[1]); } }
    if ((m = s.match(/^((?:19|20)\d{2})(?:$|[_\s]+[A-Za-z])/))) return new Date(+m[1], 6, 1); // '2021' or '2021_Oil Palm'
    if (/^\d{5}(\.\d+)?$/.test(s)) { const d = new Date(Date.UTC(1899, 11, 30) + parseFloat(s) * 864e5); return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()); }
    return null;
  }
  const fmtDate = d => d ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` : '';
  function lev(a, b) {
    if (a === b) return 0; const m = a.length, n = b.length; if (!m) return n; if (!n) return m;
    let prev = Array.from({ length: n + 1 }, (_, i) => i), cur = new Array(n + 1);
    for (let i = 1; i <= m; i++) { cur[0] = i; for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); [prev, cur] = [cur, prev]; }
    return prev[n];
  }
  const sim = (a, b) => 1 - lev(a, b) / Math.max(a.length, b.length, 1);
  const phon = s => s.toLowerCase().replace(/[^\p{L}\p{M}]/gu, '') /* keep Hindi letters too */.replace(/oo|ou/g, 'u').replace(/ee|ei/g, 'i').replace(/w/g, 'v').replace(/sh/g, 's').replace(/ph/g, 'f').replace(/(.)\1+/g, '$1');
  const decimals = v => { const s = String(v).trim(); const i = s.indexOf('.'); return i < 0 ? 0 : s.length - i - 1; };
  const r2 = x => Math.round(x * 100) / 100;

  /* ---------- KML parsing (regex based, works without DOM) ---------- */
  const unx = s => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&').trim();
  const ring = txt => txt.trim().split(/\s+/).map(t => t.split(',').map(Number)).filter(c => c.length >= 2 && isFinite(c[0]) && isFinite(c[1])).map(c => [c[0], c[1]]);
  function parseKML(text) {
    const out = [];
    const pms = text.match(/<(?:\w+:)?Placemark[\s\S]*?<\/(?:\w+:)?Placemark>/g) || [];
    for (const pm of pms) {
      const nm = pm.match(/<(?:\w+:)?name>([\s\S]*?)<\/(?:\w+:)?name>/);
      const attrs = {};
      for (const m of pm.matchAll(/<(?:\w+:)?SimpleData\s+name="([^"]*)"\s*>([\s\S]*?)<\/(?:\w+:)?SimpleData>/g)) attrs[m[1]] = unx(m[2]);
      for (const m of pm.matchAll(/<(?:\w+:)?Data\s+name="([^"]*)"\s*>[\s\S]*?<(?:\w+:)?value>([\s\S]*?)<\/(?:\w+:)?value>[\s\S]*?<\/(?:\w+:)?Data>/g)) attrs[m[1]] = unx(m[2]);
      const polys = [];
      for (const pg of pm.matchAll(/<(?:\w+:)?Polygon[\s\S]*?<\/(?:\w+:)?Polygon>/g)) {
        const ob = pg[0].match(/<(?:\w+:)?outerBoundaryIs>[\s\S]*?<(?:\w+:)?coordinates>([\s\S]*?)<\/(?:\w+:)?coordinates>/);
        if (!ob) continue;
        const rings = [ring(ob[1])];
        for (const ib of pg[0].matchAll(/<(?:\w+:)?innerBoundaryIs>[\s\S]*?<(?:\w+:)?coordinates>([\s\S]*?)<\/(?:\w+:)?coordinates>/g)) rings.push(ring(ib[1]));
        polys.push(rings);
      }
      let point = null;
      const pt = pm.match(/<(?:\w+:)?Point[\s\S]*?<(?:\w+:)?coordinates>([\s\S]*?)<\/(?:\w+:)?coordinates>/);
      if (pt) { const c = ring(pt[1])[0]; if (c) point = c; }
      out.push({ name: nm ? unx(nm[1]) : '', attrs, polys, point });
    }
    return out;
  }

  /* ---------- geometry helpers ---------- */
  function toFeature(polys) {
    const clean = polys.map(rs => rs.map(r => { const c = r.slice(); const a = c[0], b = c[c.length - 1]; if (a && b && (a[0] !== b[0] || a[1] !== b[1])) c.push([a[0], a[1]]); return c; })).filter(rs => rs[0].length >= 4);
    if (!clean.length) return null;
    return clean.length === 1 ? turf.polygon(clean[0]) : turf.multiPolygon(clean);
  }
  // distance (m) from point to polygon edge, 0 if inside
  function distToPoly(lon, lat, f) {
    const pt = turf.point([lon, lat]);
    if (turf.booleanPointInPolygon(pt, f)) return 0;
    const k = Math.cos(lat * Math.PI / 180) * 111320, ky = 110540;
    let best = Infinity;
    const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
    for (const rs of polys) for (const r of rs) for (let i = 0; i < r.length - 1; i++) {
      const ax = (r[i][0] - lon) * k, ay = (r[i][1] - lat) * ky, bx = (r[i + 1][0] - lon) * k, by = (r[i + 1][1] - lat) * ky;
      const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
      let t = L ? -(ax * dx + ay * dy) / L : 0; t = Math.max(0, Math.min(1, t));
      best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
    }
    return best;
  }
  const inIndia = (lat, lon) => lat > 6 && lat < 37.5 && lon > 68 && lon < 97.5;

  /* ---------- main ---------- */
  function run(input, opts) {
    const o = Object.assign({}, DEFAULTS, opts || {});
    const today = o.asOf ? parseDate(o.asOf) : (() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), d.getDate()); })();
    const flags = [];
    let kml = input.kml || []; const survey = input.survey || [];
    let plotsIn = input.plots || [];
    const fromKml = !plotsIn.length && kml.length > 0;
    const linkFlags = [];
    let link = null;
    if (fromKml) {
      const polyPms = kml.filter(pm => pm.polys.length), ptPms = kml.filter(pm => !pm.polys.length && pm.point && Object.keys(pm.attrs).length);
      const bare = polyPms.filter(pm => !Object.keys(pm.attrs).length).length;
      // farmer data on separate points (VCS 3572 style): join each point to the polygon it sits in
      if (ptPms.length && bare >= polyPms.length / 2) {
        const pf = polyPms.map(pm => { const f = toFeature(pm.polys); return { pm, f, bb: f ? turf.bbox(f) : null, pts: [] }; }).filter(x => x.f);
        let nOut = 0;
        for (const pt of ptPms) {
          const [lon, lat] = pt.point; let best = null, bd = Infinity;
          for (const x of pf) { const b = x.bb, pad = 0.001; if (lon < b[0] - pad || lon > b[2] + pad || lat < b[1] - pad || lat > b[3] + pad) continue; const d = distToPoly(lon, lat, x.f); if (d < bd) { bd = d; best = x; } if (d === 0) break; }
          if (best && bd <= o.gpsTolM) best.pts.push(pt); else { nOut++; linkFlags.push(['med', 'Map vs list', { rawId: pt.name || 'point', farmer: pt.name || '', village: '' }, 'Farmer point not on any plot', `Point with farmer data is ${best ? Math.round(bd) + ' m' : 'far'} from the nearest polygon`, 'Check point location or add the missing boundary']); }
        }
        const kmlOut = kml.filter(pm => !pm.polys.length && !(pm.point && Object.keys(pm.attrs).length));
        pf.forEach((x, i) => {
          const id = `PLOT-${String(i + 1).padStart(4, '0')}`;
          const attrs = x.pts.length ? Object.assign({}, x.pts[0].attrs) : {};
          if (x.pts.length > 1) {
            const fk = Object.keys(attrs).find(k => /farmer|name of fa/i.test(k));
            const names = [...new Set(x.pts.map(p => String(fk ? p.attrs[fk] : p.name).trim()))];
            const ak = Object.keys(attrs).find(k => /area/i.test(k));
            if (ak) attrs[ak] = String(x.pts.reduce((s, p) => s + (num(p.attrs[ak]) || 0), 0));
            linkFlags.push(['med', 'Map vs list', { rawId: id, farmer: names[0], village: '' }, 'Several farmer points in one plot', `${x.pts.length} points inside one polygon (${names.join(', ')})`, 'Split the boundary per farmer plot, or merge the records']);
          }
          if (!x.pts.length) linkFlags.push(['med', 'Map vs list', { rawId: id, farmer: x.pm.name || '', village: '' }, 'Plot has no farmer data', `Polygon "${x.pm.name || id}" (${r2(turf.area(x.f) / 1e4)} ha) has no farmer point inside`, 'Add farmer, area and species for this plot']);
          kmlOut.push({ name: id, attrs: Object.assign({ 'Plot ID': id, 'Map name': x.pm.name }, attrs), polys: x.pm.polys, point: null, _noData: !x.pts.length });
        });
        link = { points: ptPms.length, polygons: pf.length, linked: ptPms.length - nOut, unlinked: nOut, emptyPolygons: pf.filter(x => !x.pts.length).length };
        kml = kmlOut;
      }
    }
    // placemark name that is a person's name (no digits, has a space) is not a plot ID
    const personName = n => /^[^\d]+\s+[^\d]+$/.test(String(n).trim());
    if (fromKml && !link) {
      const counts = new Map(); kml.forEach(pm => { if (pm.polys.length) counts.set(pm.name, (counts.get(pm.name) || 0) + 1); });
      const hasIdAttr = kml.some(pm => Object.keys(pm.attrs).some(k => /plot|parcel|uid|unique/i.test(k)));
      const manyPersons = kml.filter(pm => pm.polys.length && personName(pm.name)).length > kml.filter(pm => pm.polys.length).length / 2;
      if (!hasIdAttr && manyPersons) { let i = 0; kml = kml.map(pm => { if (!pm.polys.length) return pm; i++; const id = `PLOT-${String(i).padStart(4, '0')}`; const a = Object.assign({ 'Plot ID': id }, pm.attrs); if (!Object.keys(pm.attrs).some(k => /farmer|name of fa|owner|beneficiary/i.test(k))) a['Farmer'] = pm.name; return Object.assign({}, pm, { name: id, attrs: a }); }); }
    }
    if (fromKml) plotsIn = kml.map((pm, i) => pm.polys.length ? Object.assign({ 'Plot ID': pm.name || `KML#${i + 1}` }, pm.attrs) : null).filter(Boolean);
    const pc = applyMap(detectColumns(Object.keys(plotsIn[0] || {}), PLOT_FIELDS), o.colMap && !fromKml ? o.colMap.plots : null, Object.keys(plotsIn[0] || {}));
    // area in acres? (header says acre) -> convert to ha
    const acre = h => !!h && /acre|\(ac\)|\bac\b/i.test(h) && !/hect|\bha\b/i.test(h);
    const areaK = (o.areaUnit && !fromKml ? o.areaUnit === 'acre' : acre(pc.area_ha)) ? 0.404686 : 1, landK = acre(pc.land_total) ? 0.404686 : 1;
    const units = { area: areaK === 1 ? 'ha' : 'acre (converted to ha)', land: landK === 1 ? 'ha' : 'acre (converted to ha)' };
    const sc = applyMap(detectColumns(Object.keys(survey[0] || {}), SURVEY_FIELDS), o.colMap ? o.colMap.survey : null, Object.keys(survey[0] || {}));
    const g = (row, map, f) => map[f] ? row[map[f]] : '';

    const plots = plotsIn.map((r, i) => ({
      row: i + 2, id: key(g(r, pc, 'plot_id')), rawId: String(g(r, pc, 'plot_id') || '').trim(), farmer: String(g(r, pc, 'farmer') || '').trim(), village: String(g(r, pc, 'village') || '').trim(),
      area: num(g(r, pc, 'area_ha')) * areaK, land: num(g(r, pc, 'land_total')) * landK, species: String(g(r, pc, 'species') || '').trim(), pdRaw: g(r, pc, 'planting_date'), pd: parseDate(g(r, pc, 'planting_date')),
      planted: num(g(r, pc, 'trees_planted')), latRaw: g(r, pc, 'lat'), lonRaw: g(r, pc, 'lon'), lat: num(g(r, pc, 'lat')), lon: num(g(r, pc, 'lon'))
    }));
    const byId = new Map();
    for (const p of plots) { if (!p.id) continue; if (!byId.has(p.id)) byId.set(p.id, []); byId.get(p.id).push(p); }
    const first = id => (byId.get(id) || [])[0];
    const add = (sev, cat, p, check, detail, fix) => flags.push({ sev, cat, plot: p ? p.rawId || p.id : '', farmer: p ? p.farmer || '' : '', village: p ? p.village || '' : '', check, detail, fix });

    for (const lf of linkFlags) add(...lf);
    const noData = new Set(kml.filter(pm => pm._noData).map(pm => key(pm.name)));
    /* --- Records --- */
    const need = ['plot_id', 'farmer', 'village', 'area_ha', 'species', 'planting_date'];
    const missingCols = need.filter(f => !pc[f]);
    for (const p of plots) {
      if (!p.id) { add('high', 'Records', { rawId: `row ${p.row}`, farmer: p.farmer, village: p.village }, 'Plot ID missing', `Row ${p.row} has no plot ID`, 'Give every plot a unique ID before mapping and survey'); continue; }
      const miss = [];
      if (pc.farmer && !p.farmer) miss.push('farmer'); if (pc.village && !p.village) miss.push('village');
      if (pc.area_ha && !isFinite(p.area)) miss.push('area'); if (pc.species && !p.species) miss.push('species');
      if (pc.planting_date && !p.pd) miss.push('planting date');
      if (miss.length && !noData.has(p.id)) add('med', 'Records', p, 'Missing fields', `Empty or unreadable: ${miss.join(', ')}`, 'Fill from farmer register / planting log');
      if (isFinite(p.area) && p.area <= 0) add('high', 'Records', p, 'Area zero or negative', `Declared area ${p.area} ha`, 'Re-measure plot');
      else if (isFinite(p.area) && p.area > o.maxPlotHa) add('med', 'Records', p, 'Unusually large plot', `${p.area} ha is above ${o.maxPlotHa} ha`, 'Check for unit error (acre / ha) or merged plots');
      if (isFinite(p.area) && isFinite(p.land) && p.area > p.land * 1.001) add('high', 'Records', p, 'Plot bigger than farmer land', `Project area ${r2(p.area)} ha but total land ${r2(p.land)} ha`, 'Check land record; correct project area');
      if (isFinite(p.area) && p.area > 0 && isFinite(p.planted) && p.planted / p.area > o.maxTreesPerHa) add('med', 'Records', p, 'Very high planting density', `${Math.round(p.planted / p.area)} trees/ha (${p.planted} trees on ${r2(p.area)} ha)`, 'Check tree count or plot area');
      if (p.pd && p.pd > today) add('med', 'Records', p, 'Planting date in future', fmtDate(p.pd), 'Correct planting date');
      if (isFinite(p.lat) && isFinite(p.lon)) {
        if (!inIndia(p.lat, p.lon)) add('high', 'Records', p, 'GPS outside India', inIndia(p.lon, p.lat) ? `${p.lat}, ${p.lon} looks like lat/long swapped` : `${p.lat}, ${p.lon}`, 'Fix lat/long columns');
        else if (Math.min(decimals(p.latRaw), decimals(p.lonRaw)) < 4) add('low', 'Records', p, 'Low GPS precision', `Only ${Math.min(decimals(p.latRaw), decimals(p.lonRaw))} decimals (±${Math.min(decimals(p.latRaw), decimals(p.lonRaw)) <= 3 ? '100' : '10'} m or worse)`, 'Record at least 5 decimals');
      }
    }
    for (const [id, arr] of byId) if (arr.length > 1) add('high', 'Records', arr[0], 'Duplicate plot ID', `${arr.length} rows (rows ${arr.map(a => a.row).join(', ')})${new Set(arr.map(a => a.farmer.toLowerCase())).size > 1 ? ' with different farmers' : ''}`, 'Keep one row per plot; give new IDs to different plots');
    // same coordinates for different plots
    const co = new Map();
    for (const p of plots) if (isFinite(p.lat) && isFinite(p.lon)) { const k = `${p.lat.toFixed(5)},${p.lon.toFixed(5)}`; if (!co.has(k)) co.set(k, []); co.get(k).push(p); }
    for (const arr of co.values()) { const ids = [...new Set(arr.map(a => a.id))]; if (ids.length > 1) add('med', 'Records', arr[0], 'Same GPS for different plots', `Plots ${ids.join(', ')} share one coordinate`, 'Re-take GPS at each plot'); }
    // names with non-printable characters (copy-paste / encoding damage)
    for (const p of plots) if (p.farmer && /[\u0000-\u001f\u007f-\u009f\ufffd]/.test(p.farmer)) add('low', 'Records', p, 'Hidden characters in name', `Farmer name has non-printable characters ("${p.farmer.replace(/[\u0000-\u001f\u007f-\u009f\ufffd]/g, '?')}")`, 'Retype the name from the farmer register');
    // similar farmer names within a village (skip code-like names such as farmer_12 / F-0034)
    const codeLike = n => /[\d_]/.test(n);
    const byV = new Map();
    for (const p of plots) { if (!p.farmer || !p.village) continue; const v = p.village.toLowerCase(); if (!byV.has(v)) byV.set(v, new Map()); byV.get(v).set(p.farmer.toLowerCase().replace(/\s+/g, ' '), p); }
    for (const m of byV.values()) {
      // precompute phonetic forms once and sort by length: pairs whose length differs too much can never reach the similarity bar (fast for 20k+ plots)
      const L = [...m.keys()].map(n => ({ n, ph: phon(n), f: phon(n.split(' ')[0]), code: codeLike(n) })).sort((a, b) => a.ph.length - b.ph.length);
      for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) {
        const A = L[i], B = L[j];
        if (1 - (B.ph.length - A.ph.length) / Math.max(B.ph.length, 1) < o.nameSimilarity) break;
        if (A.code && B.code) continue;
        if (Math.abs(A.f.length - B.f.length) / Math.max(A.f.length, B.f.length, 1) > 0.2 || sim(A.f, B.f) < 0.8) continue;
        if (sim(A.ph, B.ph) >= o.nameSimilarity) { const a = m.get(A.n), b = m.get(B.n); add('med', 'Records', b, 'Possible duplicate farmer', `"${a.farmer}" (${a.rawId}) and "${b.farmer}" (${b.rawId}) in same village`, 'Confirm with land record / Aadhaar-linked ID; merge if same person'); }
      }
    }
    // species spelling variants
    const spCount = new Map();
    for (const p of plots) if (p.species) for (const s of p.species.split(/[;,+\/]/).map(x => x.trim()).filter(Boolean)) spCount.set(s, (spCount.get(s) || 0) + 1);
    const spNames = [...spCount.keys()].sort((a, b) => spCount.get(b) - spCount.get(a));
    const canon = new Map(); const groups = [];
    for (const s of spNames) {
      const k = s.toLowerCase().replace(/[^a-z]/g, '');
      const gIdx = groups.findIndex(gr => { const ck = gr[0].toLowerCase().replace(/[^a-z]/g, ''); return ck === k || (Math.min(ck.length, k.length) >= 4 && sim(ck, k) >= 0.7); });
      if (gIdx < 0) { groups.push([s]); canon.set(s, s); } else { groups[gIdx].push(s); canon.set(s, groups[gIdx][0]); }
    }
    const spellGroups = groups.filter(gr => gr.length > 1).map(gr => ({ canonical: gr[0], variants: gr.slice(1).map(v => ({ name: v, rows: spCount.get(v) })) }));
    for (const gr of spellGroups) for (const v of gr.variants) add('low', 'Records', null, 'Species spelling variant', `"${v.name}" (${v.rows} rows) looks like "${gr.canonical}"`, `Use one spelling: ${gr.canonical}`);

    /* --- Map vs list --- */
    const feats = [];
    const idSet = new Set(byId.keys());
    kml.forEach((pm, i) => {
      if (!pm.polys.length) return;
      let id = '';
      const cands = [pm.name, ...Object.values(pm.attrs)].map(key);
      id = cands.find(c => idSet.has(c)) || '';
      if (!id) { const ak = Object.keys(pm.attrs).find(k => /plot|parcel|uid|unique/i.test(k)); id = key(ak ? pm.attrs[ak] : pm.name) || key(`KML#${i + 1}`); }
      const f = toFeature(pm.polys);
      if (!f) return;
      let kinks = 0; try { for (const rs of (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates)) for (const r of rs) kinks += turf.kinks(turf.polygon([r])).features.length; } catch (e) { } // per ring: touching parts/holes of one plot are not a broken shape
      const area = turf.area(f) / 1e4;
      feats.push({ id, f, area, kinks, bbox: turf.bbox(f), name: pm.name, attrs: pm.attrs });
    });
    const fById = new Map();
    for (const ft of feats) { if (!fById.has(ft.id)) fById.set(ft.id, []); fById.get(ft.id).push(ft); }
    if (kml.length) {
      for (const [id] of byId) if (!fById.has(id)) add('high', 'Map vs list', first(id), 'Plot not on map', 'In plot list but no polygon in KML', 'Walk the boundary with GPS and add polygon');
      for (const [id, arr] of fById) {
        if (!byId.has(id)) add('med', 'Map vs list', { rawId: id, farmer: arr[0].attrs[Object.keys(arr[0].attrs).find(k => /farmer|name of fa/i.test(k))] || '', village: '' }, 'Polygon not in plot list', `KML polygon "${arr[0].name || id}" (${r2(arr[0].area)} ha) has no row in list`, 'Add to plot list or remove from map');
        if (arr.length > 1) add('high', 'Map vs list', first(id) || { rawId: id }, 'Plot mapped twice', `${arr.length} polygons carry ID ${id}`, 'Keep one boundary per plot');
        for (const ft of arr) if (ft.kinks) add('med', 'Map vs list', first(id) || { rawId: id }, 'Broken polygon shape', `Boundary crosses itself at ${ft.kinks} point(s); area is unreliable`, 'Redraw boundary in order around the plot');
        const p = first(id);
        if (p && isFinite(p.area) && p.area > 0) {
          const mapA = arr.reduce((s, x) => s + x.area, 0), d = mapA - p.area;
          if (Math.abs(d) > o.areaTolHa && Math.abs(d) / p.area * 100 > o.areaTolPct) add(Math.abs(d) / p.area > 0.5 ? 'high' : 'med', 'Map vs list', p, 'Area mismatch', `Declared ${r2(p.area)} ha, map ${r2(mapA)} ha (${d > 0 ? '+' : ''}${Math.round(d / p.area * 100)}%)`, 'Re-survey boundary or correct declared area');
        }
        if (p && isFinite(p.lat) && isFinite(p.lon) && inIndia(p.lat, p.lon)) {
          const dist = Math.min(...arr.map(x => distToPoly(p.lon, p.lat, x.f)));
          if (dist > o.gpsTolM) add(dist > 1000 ? 'high' : 'med', 'Map vs list', p, 'GPS point outside own plot', `List GPS is ${dist > 1000 ? r2(dist / 1000) + ' km' : Math.round(dist) + ' m'} from its polygon`, 'Check if point and polygon belong to same plot');
        }
      }
      // overlaps: sweep on minX
      const sorted = feats.slice().sort((a, b) => a.bbox[0] - b.bbox[0]);
      for (let i = 0; i < sorted.length; i++) {
        const A = sorted[i];
        for (let j = i + 1; j < sorted.length && sorted[j].bbox[0] <= A.bbox[2]; j++) {
          const B = sorted[j];
          if (B.bbox[1] > A.bbox[3] || B.bbox[3] < A.bbox[1] || A.id === B.id) continue;
          let ov = 0; try { const x = turf.intersect(A.f, B.f); if (x) ov = turf.area(x); } catch (e) { }
          if (ov > o.overlapMinM2) {
            const pct = Math.round(ov / 1e4 / Math.min(A.area, B.area) * 100);
            add(pct > 90 ? 'high' : 'high', 'Map vs list', first(A.id) || { rawId: A.id }, pct > 90 ? 'Duplicate polygon' : 'Overlapping plots', `${A.id} and ${B.id} overlap ${r2(ov / 1e4)} ha (${pct}% of smaller plot)`, 'Same land cannot earn credits twice: fix boundaries');
          }
        }
      }
    }

    /* --- Survival --- */
    const surveyByPlot = new Map();
    survey.forEach((r, i) => {
      const id = key(g(r, sc, 'plot_id')); const d = parseDate(g(r, sc, 'survey_date'));
      const s = { row: i + 2, id, d, checked: num(g(r, sc, 'trees_checked')), alive: num(g(r, sc, 'trees_alive')), species: String(g(r, sc, 'species') || '').trim(), lat: num(g(r, sc, 'lat')), lon: num(g(r, sc, 'lon')), surveyor: String(g(r, sc, 'surveyor') || '').trim() };
      if (!id) return;
      if (!surveyByPlot.has(id)) surveyByPlot.set(id, []); surveyByPlot.get(id).push(s);
    });
    const plotStats = [];
    for (const [id, arr] of byId) {
      const p = arr[0];
      const st = { id: p.rawId, farmer: p.farmer, village: p.village, species: canon.get(p.species) || p.species, area: p.area, mapArea: fById.has(id) ? r2(fById.get(id).reduce((s, x) => s + x.area, 0)) : null, planted: p.planted, land: p.land, plantingDate: p.pd ? fmtDate(p.pd) : String(p.pdRaw || ''), lat: p.lat, lon: p.lon, rows: arr.map(a => a.row), surveys: (surveyByPlot.get(id) || []).map(s => ({ date: s.d ? fmtDate(s.d) : '', checked: s.checked, alive: s.alive, surveyor: s.surveyor, lat: s.lat, lon: s.lon, row: s.row })).sort((a, b) => a.date.localeCompare(b.date)), lastSurvey: null, checked: null, alive: null, survival: null, replant: null };
      const ss = surveyByPlot.get(id);
      if (survey.length) {
        if (!ss) add('high', 'Survival', p, 'Never surveyed', 'No survival survey row for this plot', 'Add to next monitoring round');
        else {
          const last = ss.reduce((a, b) => (b.d && (!a || b.d > a) ? b.d : a), null);
          const cur = ss.filter(s => !last || (s.d && s.d.getTime() === last.getTime()));
          let ch = cur.reduce((a, s) => a + (isFinite(s.checked) ? s.checked : 0), 0), al = cur.reduce((a, s) => a + (isFinite(s.alive) ? s.alive : 0), 0);
          if (!ch && isFinite(p.planted)) ch = p.planted;
          st.lastSurvey = fmtDate(last); st.checked = ch; st.alive = al;
          if (al > ch) add('high', 'Survival', p, 'Alive more than counted', `${al} alive but only ${ch} checked`, 'Re-check survey form entry');
          else if (isFinite(p.planted) && ch > p.planted * 1.05) add('med', 'Survival', p, 'Counted more than planted', `${ch} checked vs ${p.planted} planted`, 'Check planting record or survey entry');
          if (ch > 0 && al <= ch) {
            st.survival = Math.round(al / ch * 1000) / 10;
            if (isFinite(p.planted)) st.replant = Math.max(0, Math.round(p.planted * (1 - al / ch)));
            if (st.survival < o.survivalMin) add(st.survival < o.survivalCritical ? 'high' : 'med', 'Survival', p, 'Low survival', `${st.survival}% alive (${al}/${ch})${st.replant != null ? `, about ${st.replant} trees to replant` : ''}`, st.survival < o.survivalCritical ? 'Visit plot, find cause, replant before verification' : 'Gap-fill in next planting season');
          }
          if (last && p.pd && last < p.pd) add('high', 'Survival', p, 'Survey before planting', `Survey ${fmtDate(last)} but planted ${fmtDate(p.pd)}`, 'Check dates on survey or planting log');
          if (last) { const months = (today - last) / (30.44 * 864e5); if (months > o.surveyMaxMonths) add('med', 'Survival', p, 'Survey too old', `Last survey ${fmtDate(last)} (${Math.round(months)} months ago)`, 'Re-survey before verification'); }
          if (fById.has(id)) for (const s of cur) if (isFinite(s.lat) && isFinite(s.lon)) { const dd = Math.min(...fById.get(id).map(x => distToPoly(s.lon, s.lat, x.f))); if (dd > o.surveyGpsTolM) { add('med', 'Survival', p, 'Survey GPS away from plot', `Survey taken ${dd > 1000 ? r2(dd / 1000) + ' km' : Math.round(dd) + ' m'} from plot boundary`, 'Confirm surveyor visited this plot'); break; } }
        }
      }
      plotStats.push(st);
    }
    for (const [id, ss] of surveyByPlot) if (!byId.has(id)) add('med', 'Survival', { rawId: ss[0].id }, 'Survey for unknown plot', `Survey row ${ss[0].row} names a plot not in list`, 'Fix plot ID on survey form');

    // group survival
    const groupBy = k => { const m = new Map(); for (const s of plotStats) { if (s.survival == null) continue; const kk = s[k] || '(blank)'; if (!m.has(kk)) m.set(kk, { name: kk, plots: 0, checked: 0, alive: 0, replant: 0 }); const x = m.get(kk); x.plots++; x.checked += s.checked; x.alive += s.alive; x.replant += s.replant || 0; } return [...m.values()].map(x => Object.assign(x, { survival: Math.round(x.alive / x.checked * 1000) / 10 })).sort((a, b) => a.survival - b.survival); };

    // hotspots: village x species with low survival
    const hs = new Map();
    for (const st of plotStats) { if (st.survival == null) continue; const k = (st.village || '(blank)') + '|' + (st.species || '(blank)'); if (!hs.has(k)) hs.set(k, { village: st.village, species: st.species, plots: 0, checked: 0, alive: 0, replant: 0 }); const x = hs.get(k); x.plots++; x.checked += st.checked; x.alive += st.alive; x.replant += st.replant || 0; }
    const hotspots = [...hs.values()].map(x => Object.assign(x, { survival: Math.round(x.alive / x.checked * 1000) / 10 })).filter(x => x.plots >= 2 && x.survival < o.survivalMin).sort((a, b) => a.survival - b.survival);
    const sevRank = { high: 0, med: 1, low: 2 };
    flags.sort((a, b) => sevRank[a.sev] - sevRank[b.sev] || a.cat.localeCompare(b.cat) || String(a.plot).localeCompare(String(b.plot), undefined, { numeric: true }));
    const highPlots = new Set(flags.filter(f => f.sev === 'high').map(f => key(f.plot)));
    const nPlots = byId.size;
    const clean = [...byId.keys()].filter(id => !highPlots.has(id)).length;
    const surveyed = plotStats.filter(s => s.survival != null);
    const totals = {
      plots: nPlots, rows: plots.length, polygons: feats.length,
      declaredHa: r2(plots.reduce((s, p) => s + (isFinite(p.area) ? p.area : 0), 0)),
      mapHa: r2(feats.reduce((s, f) => s + f.area, 0)),
      planted: plots.reduce((s, p) => s + (isFinite(p.planted) ? p.planted : 0), 0),
      surveyedPlots: surveyed.length,
      survival: surveyed.length ? Math.round(surveyed.reduce((s, x) => s + x.alive, 0) / surveyed.reduce((s, x) => s + x.checked, 0) * 1000) / 10 : null,
      replant: surveyed.reduce((s, x) => s + (x.replant || 0), 0),
      readiness: nPlots ? Math.round(clean / nPlots * 100) : 0, cleanPlots: clean,
      high: flags.filter(f => f.sev === 'high').length, med: flags.filter(f => f.sev === 'med').length, low: flags.filter(f => f.sev === 'low').length
    };
    return { flags, totals, plotStats, bySpecies: groupBy('species'), hotspots, fromKml, byVillage: groupBy('village'), spellGroups, features: feats.map(f => ({ id: f.id, geometry: f.f.geometry, area: f.area, inList: byId.has(f.id) })), link, columns: { plots: pc, survey: sc, missingPlotCols: missingCols, units }, settings: o, asOf: fmtDate(today) };
  }

  return { run, reviewColumns, parseKML, detectColumns, parseDate, DEFAULTS };
});
