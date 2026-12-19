// Writes europe.js from world-atlas (vendor/README.md): node make-europe.mjs <path of europe.js>, run in a folder
// where world-atlas and topojson-client are installed.
import { readFileSync, writeFileSync } from 'node:fs';
import { feature } from 'topojson-client';
const topo = JSON.parse(readFileSync('node_modules/world-atlas/countries-50m.json', 'utf8'));
const all = feature(topo, topo.objects.countries).features;
const EUROPE = ['Albania','Austria','Belarus','Belgium','Bosnia and Herz.','Bulgaria','Croatia','Cyprus','Czechia','Denmark','Estonia','Finland','France','Germany','Greece','Hungary','Iceland','Ireland','Italy','Kosovo','Latvia','Lithuania','Luxembourg','Malta','Moldova','Montenegro','Netherlands','Macedonia','North Macedonia','Norway','Poland','Portugal','Romania','Serbia','Slovakia','Slovenia','Spain','Sweden','Switzerland','Ukraine','United Kingdom','Andorra','Liechtenstein','Monaco','San Marino','Turkey','Morocco','Algeria','Tunisia','Russia'];
const inBox = (ring) => ring.every(([x, y]) => x > -25 && x < 45 && y > 30 && y < 72);
const round = (ring) => ring.map(([x, y]) => [Math.round(x * 100) / 100, Math.round(y * 100) / 100]).filter((p, i, a) => i === 0 || p[0] !== a[i - 1][0] || p[1] !== a[i - 1][1]);
const out = [];
for (const f of all) {
  const name = f.properties.name;
  if (!EUROPE.includes(name)) continue;
  const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
  const kept = polys.filter((p) => inBox(p[0])).map((p) => p.map(round)).filter((p) => p[0].length >= 4);
  if (!kept.length) continue;
  out.push({ type: 'Feature', properties: { name }, geometry: { type: 'MultiPolygon', coordinates: kept } });
}
console.log(out.length, out.map(f=>f.properties.name).join(', '));
writeFileSync(process.argv[2], `// The countries of Europe and around, from Natural Earth 1:50m (public domain) as redistributed by world-atlas 2.0.2
// (ISC): countries-50m.json, read with topojson-client; the polygons not wholly within 25°W-45°E, 30°N-72°N left out (French
// Guiana, mainland Russia, North Africa), coordinates rounded to 0.01 degree. Made as vendor/README.md says.
export default ${JSON.stringify({ type: 'FeatureCollection', features: out })};
`);
