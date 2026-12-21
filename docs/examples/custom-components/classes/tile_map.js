// PROTOTYPE, the class form of ../components/tile_map.js (docs/proto/classes-vs-objects.md).
// <my-tile-map measure="revenue" by="country">: the countries coloured by a measure, over the tiles of a map
// (OpenStreetMap by default), that one pans and zooms. Leaflet (BSD-2-Clause) builds its own DOM and keeps it from one
// answer to the next: update builds the map on its first call and changes it at each answer, unmount removes it.
// What it keeps lives in a #private field of the element: the internals of the base never see it, nor clash with it.
import LEAFLET_CSS from '../vendor/leaflet-css.js';
import { isNumber, namesOf, shapeOf } from '../components/geo.js';

const OSM = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';

const CSS = `
  .tiles { height: var(--map-height, 420px); border-radius: var(--bic-radius, .25rem); background: color-mix(in srgb, currentColor 6%, transparent); }
  .leaflet-container { font: inherit; font-size: .75rem; }
  .leaflet-interactive:focus { outline: none; }
  .legend { display: flex; align-items: center; gap: .5rem; margin-top: .5rem; font-size: .8125rem; color: var(--bic-muted, inherit); }
  .ramp { flex: 0 1 12rem; height: .5rem; border-radius: 1rem; background: linear-gradient(90deg, color-mix(in srgb, var(--bic-primary, #0e7490) 20%, #fff), var(--bic-primary, #0e7490)); }
`;

export default ({ Element }) => class MyTileMap extends Element {
  static tag = 'my-tile-map';
  static summary = 'The countries coloured by a measure over the tiles of a map (OpenStreetMap), to pan and zoom. A click on a country filters the page.';
  static attributes = {
    measure: { required: true },
    by: { required: true, description: 'The dimension that names the countries, in English (France, Czechia, United Kingdom).' },
    names: { description: 'Values of by that are not English names of countries: names="Deutschland:Germany".' },
    tiles: { default: OSM, description: 'The address of the tiles, {z}/{x}/{y} (OpenStreetMap by default), or tiles="none" for the shapes alone.' },
    attribution: { default: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors', description: 'The credit of the tiles, shown on the map.' },
    height: { type: 'css-length', default: '420px', description: 'The height of the map.' },
  };
  static check = [{
    if: { tiles: ['count>0', 'not matches ^none$', 'not matches ^https://[^\\s"\'<>]+\\{z\\}[^\\s"\'<>]*\\{x\\}[^\\s"\'<>]*\\{y\\}'] },
    code: 'invalid-value',
    message: `<my-tile-map>: tiles is an https address with {z}, {x} and {y}, or "none": tiles="${OSM}".`,
  }];
  static css = `${LEAFLET_CSS}\n${CSS}`;

  // The outputs cannot pan tiles: a table of its values in the messages and the email, no PNG
  static outputs = {
    verdicts: {
      email: { simplified: 'is written as a table of its values in an email' },
      '*': { simplified: 'is written as a table of its values in {channel}' },
      xlsx: 'pass',
      png: { refused: 'is drawn by the live page only: <output-png> cannot draw it, <my-choropleth-map> can' },
    },
  };

  // What the element keeps from one answer to the next, per box it drew in: its own, invisible to the base and to the
  // page. (Per box, not per element: unmount(el) of the box it left may come after the first update of the next box.)
  #boxes = new WeakMap();

  // this: the element; el: the box of its shadow root it draws in (a new one after it left the page)
  async update(el, { rows, measure, by, attrs }, { format, label, escape, mix, stateOf, selection }) {
    // The first time in this box: the map. Leaflet reads window when it loads: imported here, in the page only
    let box = this.#boxes.get(el);
    if (!box) {
      const L = await import('../vendor/leaflet.js');
      el.innerHTML = '<div class="tiles"></div><div class="legend"></div>';
      const map = L.map(el.querySelector('.tiles'), { scrollWheelZoom: false, zoomSnap: 0.25 });
      if (attrs.tiles !== 'none') {
        L.tileLayer(attrs.tiles, { maxZoom: 18, attribution: attrs.attribution }).addTo(map);
      }
      const resizing = new ResizeObserver(() => map.invalidateSize());
      resizing.observe(el.querySelector('.tiles'));
      box = { L, map, resizing, layer: null, fitted: false };
      this.#boxes.set(el, box);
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
    box.layer?.remove();
    box.layer = box.L.geoJSON({ type: 'FeatureCollection', features: placed.map((row) => ({ ...shapeOf(row[by], names), properties: row })) }, {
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
    }).addTo(box.map);
    // Fitted to the values once: then it stays where the viewer moved it
    if (!box.fitted && placed.length) {
      box.map.fitBounds(box.layer.getBounds(), { padding: [12, 12] });
      box.fitted = true;
    }
    legend.innerHTML = placed.length
      ? `<span>${escape(format(min, { compact: true }))}</span><span class="ramp"></span><span>${escape(format(max, { compact: true }))}</span><span>${escape(label(measure))}</span>`
      : '';
  }

  // When it leaves the page: what update built in that box
  unmount(el) {
    const box = this.#boxes.get(el);
    box?.resizing.disconnect();
    box?.map.remove();
    this.#boxes.delete(el);
  }
};
