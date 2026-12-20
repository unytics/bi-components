// <my-tile-map measure="revenue" by="country">: the countries coloured by a measure, over the tiles of a map
// (OpenStreetMap by default), that one pans and zooms. Leaflet (BSD-2-Clause) builds its own DOM and keeps it from one
// answer to the next: update builds the map on its first call and changes it at each answer, unmount removes it.
//
// tiles="none": the shapes alone, no request out (a sandboxed frame without `images`). In a sandboxed frame of
// embedDashboard, the Host allows the tiles with images: ['https://tile.openstreetmap.org/'].
import LEAFLET_CSS from '../vendor/leaflet-css.js';
import { isNumber, namesOf, shapeOf } from './geo.js';

const OSM = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';

const CSS = `
  .tiles { height: var(--map-height, 420px); border-radius: var(--bic-radius, .25rem); background: color-mix(in srgb, currentColor 6%, transparent); }
  .leaflet-container { font: inherit; font-size: .75rem; }
  .leaflet-interactive:focus { outline: none; }
  .legend { display: flex; align-items: center; gap: .5rem; margin-top: .5rem; font-size: .8125rem; color: var(--bic-muted, inherit); }
  .ramp { flex: 0 1 12rem; height: .5rem; border-radius: 1rem; background: linear-gradient(90deg, color-mix(in srgb, var(--bic-primary, #0e7490) 20%, #fff), var(--bic-primary, #0e7490)); }
`;

export default () => ({
  tag: 'my-tile-map',
  type: 'element',
  summary: 'The countries coloured by a measure over the tiles of a map (OpenStreetMap), to pan and zoom. A click on a country filters the page.',
  attributes: {
    measure: { required: true },
    by: { required: true, description: 'The dimension that names the countries, in English (France, Czechia, United Kingdom).' },
    names: { description: 'Values of by that are not English names of countries: names="Deutschland:Germany".' },
    tiles: { default: OSM, description: 'The address of the tiles, {z}/{x}/{y} (OpenStreetMap by default), or tiles="none" for the shapes alone.' },
    attribution: { default: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors', description: 'The credit of the tiles, shown on the map.' },
    height: { type: 'css-length', default: '420px', description: 'The height of the map.' },
  },
  check: [{
    if: { tiles: ['count>0', 'not matches ^none$', 'not matches ^https://[^\\s"\'<>]+\\{z\\}[^\\s"\'<>]*\\{x\\}[^\\s"\'<>]*\\{y\\}'] },
    code: 'invalid-value',
    message: `<my-tile-map>: tiles is an https address with {z}, {x} and {y}, or "none": tiles="${OSM}".`,
  }],
  css: `${LEAFLET_CSS}\n${CSS}`,

  async update(el, { rows, measure, by, attrs }, { format, label, escape, mix, stateOf, selection }) {
    // The first time: the map. Leaflet reads window when it loads: imported here, in the page only (the definition
    // loads in Node too)
    if (!el.map) {
      el.L = await import('../vendor/leaflet.js');
      el.innerHTML = '<div class="tiles"></div><div class="legend"></div>';
      el.map = el.L.map(el.querySelector('.tiles'), { scrollWheelZoom: false, zoomSnap: 0.25 });
      if (attrs.tiles !== 'none') {
        el.L.tileLayer(attrs.tiles, { maxZoom: 18, attribution: attrs.attribution }).addTo(el.map);
      }
      el.resizing = new ResizeObserver(() => el.map.invalidateSize());
      el.resizing.observe(el.querySelector('.tiles'));
    }
    el.style.setProperty('--map-height', attrs.height);
    // The colour of the theme, as a value: Leaflet writes it in an attribute, where var() does not work
    const legend = el.querySelector('.legend');
    legend.style.color = 'var(--bic-primary, #0e7490)';
    const primary = getComputedStyle(legend).color;
    legend.style.color = '';
    const names = namesOf(attrs.names);
    const placed = rows.filter((row) => isNumber(row[measure]) && shapeOf(row[by], names));
    const values = placed.map((row) => row[measure]);
    const [min, max] = [Math.min(...values), Math.max(...values)];
    el.layer?.remove();
    el.layer = el.L.geoJSON({ type: 'FeatureCollection', features: placed.map((row) => ({ ...shapeOf(row[by], names), properties: row })) }, {
      style: ({ properties: row }) => {
        const state = stateOf(row[by]);
        const share = max > min ? (row[measure] - min) / (max - min) : 1;
        return {
          fillColor: mix(0.2 + 0.8 * share, '#ffffff', primary),
          fillOpacity: state.excluded && selection.length ? 0.2 : 0.75,
          color: state.checked ? '#141413' : '#ffffff',
          weight: state.checked ? 3 : 1,
        };
      },
      onEachFeature: ({ properties: row }, layer) => {
        layer.bindTooltip(`${escape(String(row[by]))}: ${escape(format(row[measure]))}`, { sticky: true });
        // data-value on its path: a click filters the page, as on a row of HTML
        layer.on('add', () => layer.getElement()?.setAttribute('data-value', JSON.stringify(row[by])));
      },
    }).addTo(el.map);
    // Fitted to the values once: then it stays where the viewer moved it
    if (!el.fitted && placed.length) {
      el.map.fitBounds(el.layer.getBounds(), { padding: [12, 12] });
      el.fitted = true;
    }
    legend.innerHTML = placed.length
      ? `<span>${escape(format(min, { compact: true }))}</span><span class="ramp"></span><span>${escape(format(max, { compact: true }))}</span><span>${escape(label(measure))}</span>`
      : '';
  },

  // When it leaves the page (the next update gets a new el)
  unmount(el) {
    el.resizing.disconnect();
    el.map.remove();
  },

  // The outputs cannot pan tiles: a table of its values in the messages and the email, no PNG
  outputs: {
    verdicts: {
      email: { simplified: 'is written as a table of its values in an email' },
      '*': { simplified: 'is written as a table of its values in {channel}' },
      xlsx: 'pass',
      png: { refused: 'is drawn by the live page only: <output-png> cannot draw it, <my-choropleth-map> can' },
    },
  },
});
