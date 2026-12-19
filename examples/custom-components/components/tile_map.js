// <my-tile-map measure="revenue" by="country">: the countries coloured by a measure, over the tiles of a map
// (OpenStreetMap by default), that one pans and zooms. Leaflet (BSD-2-Clause) keeps a map in the element from one
// answer to the next: what the level html cannot (it writes its HTML again each time), so this is the level element
// of BIComponents.define, a class that extends BIComponents.Component. The library asks its query (the `query`
// below, as for the other levels), shows its states; the class draws in this.contentElement, and this.select(value,
// event) filters the page on a click, as the other components do.
//
// tiles="none": the shapes alone, no request out (a sandboxed frame without `images`). In a sandboxed frame of
// embedDashboard, the Host allows the tiles with images: ['https://tile.openstreetmap.org/'].
import LEAFLET_CSS from '../vendor/leaflet-css.js';
import { isNumber, namesOf, shapeOf } from './geo.js';

const OSM = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const OSM_ATTRIBUTION = '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

const CSS = `
  .tiles { height: var(--map-height, 420px); border-radius: var(--bic-radius, .25rem); background: color-mix(in srgb, currentColor 6%, transparent); }
  .leaflet-container { font: inherit; font-size: .75rem; }
  .leaflet-interactive:focus { outline: none; }
  .legend { display: flex; align-items: center; gap: .5rem; margin-top: .5rem; font-size: .8125rem; color: var(--bic-muted, inherit); }
  .ramp { flex: 0 1 12rem; height: .5rem; border-radius: 1rem; background: linear-gradient(90deg, color-mix(in srgb, var(--bic-primary, #0e7490) 20%, #fff), var(--bic-primary, #0e7490)); }
`;

export default ({ attributes, Component }) => ({
  tag: 'my-tile-map',
  manifest: {
    kind: 'chart',
    summary: 'The countries coloured by a measure over the tiles of a map (OpenStreetMap), to pan and zoom. A click on a country filters the page.',
    example: '<my-tile-map measure="revenue" by="country"></my-tile-map>',
    requires: [['measure'], ['by']],
    attributes: {
      ...attributes.SHAPE_QUERY,
      by: { type: 'dimension', description: 'The dimension that names the countries, in English (France, Czechia, United Kingdom).' },
      names: { type: 'text', description: 'Values of by that are not English names of countries: names="Deutschland:Germany".' },
      tiles: { type: 'text', description: 'The address of the tiles, {z}/{x}/{y} (OpenStreetMap by default), or tiles="none" for the shapes alone.' },
      attribution: { type: 'text', description: 'The credit of the tiles, shown on the map (© OpenStreetMap contributors by default).' },
      height: attributes.height,
    },
  },
  query: {
    check(attrs) {
      const tiles = attrs.tiles;
      if (tiles && tiles !== 'none' && !/^https:\/\/[^\s"'<>]+\{z\}[^\s"'<>]*\{x\}[^\s"'<>]*\{y\}/.test(tiles)) {
        throw Object.assign(new Error(`<my-tile-map>: tiles is an https address with {z}, {x} and {y}, or "none": tiles="${OSM}".`), { code: 'invalid-value' });
      }
    },
  },
  element: class TileMap extends Component {
    get css() {
      return `${LEAFLET_CSS}\n${CSS}`;
    }

    async generate_html(answer, spec) {
      // Leaflet reads window when it loads: imported here, in the page only (the definition loads in Node too)
      const L = await import('../vendor/leaflet.js');
      const ctx = this.context(answer, spec);
      const measure = spec.measures[0];
      const format = ctx.formatOf(measure);
      if (!this.map) {
        this.contentElement.innerHTML = '<div class="tiles"></div><div class="legend"></div>';
        const element = this.contentElement.querySelector('.tiles');
        this.map = L.map(element, { scrollWheelZoom: false, zoomSnap: 0.25, attributionControl: true });
        const tiles = this.getAttribute('tiles') || OSM;
        if (tiles !== 'none') {
          L.tileLayer(tiles, { maxZoom: 18, attribution: this.getAttribute('attribution') || OSM_ATTRIBUTION }).addTo(this.map);
        }
        this.resizing = new ResizeObserver(() => this.map.invalidateSize());
      }
      // (again after the element was moved: observing twice is once)
      this.resizing.observe(this.contentElement.querySelector('.tiles'));
      this.style.setProperty('--map-height', this.getAttribute('height') || '420px');
      // The colour of the theme, as a value: Leaflet writes it in an attribute, where var() and light-dark() do not
      // work. The legend resolves it: its computed colour is rgb(...)
      const legend = this.contentElement.querySelector('.legend');
      legend.style.color = 'var(--bic-primary, #0e7490)';
      const primary = getComputedStyle(legend).color;
      legend.style.color = '';
      const names = namesOf(this.getAttribute('names'));
      const placed = (answer.rows || []).filter((row) => isNumber(row[measure])).map((row) => ({ value: row[ctx.by], number: row[measure], shape: shapeOf(row[ctx.by], names) })).filter((one) => one.shape);
      const numbers = placed.map((one) => one.number);
      const [min, max] = [Math.min(...numbers), Math.max(...numbers)];
      const share = (number) => (max > min ? (number - min) / (max - min) : 1);
      const selected = ctx.selection.length > 0;
      this.layer?.remove();
      this.layer = L.geoJSON({ type: 'FeatureCollection', features: placed.map((one) => ({ ...one.shape, properties: one })) }, {
        style: ({ properties: one }) => {
          const state = this.stateOf(one.value);
          return {
            fillColor: ctx.mix(0.2 + 0.8 * share(one.number), '#ffffff', primary),
            fillOpacity: state.excluded && selected ? 0.2 : 0.75,
            color: state.checked ? '#141413' : '#ffffff',
            weight: state.checked ? 3 : 1,
          };
        },
        onEachFeature: ({ properties: one }, layer) => {
          layer.bindTooltip(`${ctx.escape(String(one.value))}: ${ctx.escape(ctx.format(one.number, format))}`, { sticky: true });
          layer.on('click', (event) => this.select(one.value, event.originalEvent));
          layer.on('add', () => layer.getElement()?.setAttribute('data-value', JSON.stringify(one.value)));
        },
      }).addTo(this.map);
      // The view is fitted to the values once: then it stays where the viewer moved it
      if (!this.fitted && placed.length) {
        this.map.fitBounds(this.layer.getBounds(), { padding: [12, 12] });
        this.fitted = true;
      }
      legend.innerHTML = placed.length
        ? `<span>${ctx.escape(ctx.format(min, format, { compact: true }))}</span><span class="ramp"></span><span>${ctx.escape(ctx.format(max, format, { compact: true }))}</span><span>${ctx.escape(ctx.label(measure))}</span>`
        : '';
    }

    disconnectedCallback() {
      super.disconnectedCallback?.();
      this.resizing?.disconnect();
    }
  },
  // The outputs cannot pan tiles: a table of its values in the messages and the email, no PNG
  outputs: {
    verdicts: (attrs, { pass, simplified, refused }) => ({
      email: simplified('is written as a table of its values in an email'),
      teams: simplified('is written as a table of its values in Teams'),
      slack: simplified('is written as a table of its values in Slack'),
      google_chat: simplified('is written as a table of its values in Google Chat'),
      xlsx: pass,
      png: refused('is drawn by the live page only: <output-png> cannot draw it, <my-choropleth-map> can'),
    }),
  },
});
