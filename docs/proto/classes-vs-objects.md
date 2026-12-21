# Prototype : des classes de Custom Elements à côté de l'objet de `define`

!!! warning "Prototype, branche `claude/proto-classes`"
    Une note pour décider, pas une page du site (exclue de la navigation). Rien de ce qui suit n'est publié ; la
    branche ne sera pas fusionnée telle quelle.

La question : depuis 1.31, un composant est **un objet** donné à `BIComponents.define({ tag, type, summary,
attributes, render })`. Aurait-on pu, comme au début du projet, écrire des **classes de Custom Elements** qui héritent
de classes de base de la bibliothèque, avec une étape de build pour ce qui n'est pas dans le DOM (Node, le Host, les
sorties, Python) ? Et le problème de « toute la surface de la classe de base devient publique » se règle-t-il avec des
membres privés (`#x`) ou une convention (`_x`) ?

Réponse courte : **oui, c'est possible**, le prototype le montre de bout en bout (page, Node, validateurs JS et Python,
sorties PNG/email depuis Node et depuis Python, build par bundle, page écrite par un LLM). **Mais la vie privée ne tient
pas** : `#private` est impossible dans la hiérarchie actuelle, `_` n'est qu'une convention, et le garde-fou qu'on peut
ajouter ne voit que la moitié des collisions. Et pour que les sorties tournent sans élément, les hooks importants
restent **statiques** : la classe est, pour l'essentiel, l'objet d'aujourd'hui avec `static` devant chaque clé.

## L'API telle que prototypée

```js
class AcmeGauge extends BIComponents.EChartsElement {     // ou Element, ou ValueElement (un chiffre clé)
  static tag = 'acme-gauge';
  static summary = 'A measure against its maximum, as a gauge.';
  static attributes = { measure: { required: true }, max: { type: 'integer', default: 100, description: 'The end of the gauge.' } };
  static render({ value, attrs }) {                        // statique : les sorties l'appellent en Node, sans élément
    return { series: [{ type: 'gauge', max: attrs.max, data: [{ value }] }] };
  }
}
BIComponents.define(AcmeGauge);                            // pas customElements.define : voir plus bas
```

- **Trois bases** : `EChartsElement` (`static render` renvoie une option ECharts), `Element` (`static render` renvoie du
  HTML, ou `update(el, data, ctx)` / `unmount(el)` en méthodes d'instance pour un affichage construit par une autre
  bibliothèque), `ValueElement` (un `Element` d'une mesure qui reçoit `value`, `comparison`, `trend` : un chiffre clé).
  Une troisième base est nécessaire parce qu'aujourd'hui la classe qui dessine dépend des **données** de la définition
  (`kind: 'value'` → `KeyFigure`, `inline` → un mixin) ; avec l'héritage, c'est l'auteur qui choisit le parent.
  `inline` n'a pas de base dans le prototype (il en faudrait une quatrième).
- **Les données en champs statiques**, mêmes noms que les clés de l'objet : `tag`, `kind`, `summary`, `example`,
  `attributes`, `check`, `query`, `uses`, `scope`, `describe`, `outputs`, `render`, `click`, `maps`, `css`, `actions`,
  `escape`, `title`, `empty`. Le type vient de la base.
- **`render` est statique, pour les deux types.** Deux raisons, chacune suffisante : (1) les sorties (email, PNG, Slack)
  dessinent l'option ECharts en Node à partir de la réponse, sans élément ni DOM — une méthode d'instance exigerait de
  fabriquer un faux élément ; (2) la classe de base a déjà une méthode d'instance `render()` (elle lance la requête et
  dessine) : un `render(data, ctx)` d'instance l'écraserait. J'ai gardé le nom `render` (plutôt que `option`) pour que
  passer d'une forme à l'autre soit « ajouter `static` ».
- **Les hooks d'instance** sont ceux qui gardent un état propre à l'élément : `update(el, data, ctx)` et `unmount(el)`
  (`this` est l'élément). L'état va dans des champs `#privés` de la classe de l'auteur — là, la vie privée marche
  (voir `classes/tile_map.js`).
- **Enregistrement : `BIComponents.define(Classe)`**, pas `customElements.define`. La bibliothèque doit connaître le
  composant *avant* qu'un élément existe (manifest, validateur, référence du modèle, sorties) et `customElements.define`
  ne prévient personne. `define(Classe)` lit les statiques, fait la même entrée de registre que l'objet, puis appelle
  `customElements.define(tag, Classe)` : **la classe de l'auteur est l'élément de la page**
  (`customElements.get('acme-gauge') === AcmeGauge`, `el instanceof AcmeGauge`). Un `customElements.define` seul donne
  un élément qui refuse de se construire avec le message « registered with BIComponents.define(...) ».
- `define(Classe)` refuse une classe qui réécrit un membre interne de la base (`build_spec`, `connectedCallback`...),
  un `render` d'instance, un `update` sur un `EChartsElement`, un préfixe de la bibliothèque — avec ce qu'il faut écrire.

## Comment c'est branché (ce que le prototype a dû faire)

| Pièce | Ce qui change |
|---|---|
| `src/component_class.js` (nouveau, 167 lignes, sans DOM) | Les trois bases (vides : elles étendent `HTMLElement`, ou une classe vide en Node), `definitionOfClass(Classe)` qui lit les statiques en un objet de `define`, le garde-fou des collisions, `adoptParent` |
| `src/components/echarts.js`, `element.js` | La classe de chaque type ne capture plus la définition dans une fermeture (`chartElement(definition)` renvoyait une classe par définition) : elle la lit sur `this.constructor[DEFINITION]` (un `Symbol`). Une seule classe parente par type, que les bases adoptent |
| `adoptParent` | **Re-parentage à l'exécution** (`Object.setPrototypeOf`) : la base exportée par `component_class.js` existe partout (Node, Host) sans DOM ; dans une page, le module du type lui donne son vrai parent avant qu'aucun élément ne soit construit. C'est ce qui permet à `score-card` (composant de la bibliothèque) d'être une classe qui se charge aussi en Node. Ça marche (Chromium, WebKit), mais c'est une astuce de bas niveau |
| `src/registry.js` | `define` / `defineBuiltin` acceptent une classe *si* `component_class.js` est chargé (un crochet `readClassesWith`, comme `checkShapesWith`) ; une classe est son propre élément |
| `src/components/defined.js` | `BIComponents.EChartsElement`, `.Element`, `.ValueElement` ; une classe + un bloc JSON `data-bi-definition` sont fusionnés comme un objet + un bloc |
| `bin/define_keys.mjs` (+150 lignes) | Le plugin de build lit aussi `defineBuiltin(class X extends ValueElement { static ... })` avec acorn : il retire les statiques que le bundle n'exécute pas (les mêmes clés que pour l'objet, `static outputs = { block }` compris), tous les membres d'instance hors page, et **réécrit la classe en objet** pour le Host et les sorties (sinon `component_class.js` entrerait dans le Host). `strip_texts` ne trouvant que `nom:` après `{` ou `,`, il a fallu une passe de plus pour `static summary = '...'` |
| `bin/components.mjs` (`--components`, `manifest`, le rendu appelé par Python) | Les bases sont injectées dans la fonction du module (`({ define, EChartsElement, Element })`) et posées en global `BIComponents` pendant le chargement. **Pas de shim `HTMLElement` global** : plusieurs modules de la bibliothèque testent `typeof HTMLElement` pour savoir s'ils sont dans une page ; les bases étendent une classe vide en Node, ce qui suffit à évaluer `class extends` |
| Python | **Rien** : il lit le JSON de `bi-components manifest --components`, identique pour les deux formes ; `components=` passe par le même `--components` |
| Bloc JSON d'un LLM | Inchangé pour les validateurs (ils ne lisent que le JSON) ; le script contient la classe au lieu de l'objet (`inline-class.html`) |

### Une contrainte nouvelle : l'ordre de chargement

Un objet n'a besoin de rien pour exister : un fichier exporte `() => ({...})`, chargeable avant la bibliothèque (ressource
d'un cadre sandboxé, `BIComponentsReady`), en Node, dans un bundle. **Une classe a besoin de sa base au moment où elle est
déclarée.** D'où, dans `classes/`, des fichiers qui exportent `({ EChartsElement }) => class MyGauge extends EChartsElement {...}`
— une fabrique, exactement ce que l'on voulait éviter — ou bien un script qui doit s'exécuter *après* la bibliothèque
(`inline-class.html`). Un `import { EChartsElement } from 'bi-components/...'` ne marche que si cet import résout vers la
même instance que la bibliothèque de la page (vrai dans un bundle à soi, faux avec `dist/bi-components.js` en `<script>`).

## Les quatre composants, dans les deux formes
Lignes de code = sans lignes vides ni commentaires. Même code de dessin, même données : la différence est
`static` devant chaque clé, `;` au lieu de `,`, la ligne `class ... extends`, et pour la carte Leaflet l'état gardé
dans un champ `#privé` au lieu de `el.map`.

| Composant | Objet : lignes de code (brutes) | Classe : lignes de code (brutes) |
|---|---|---|
| `<my-gauge>` | 15 (16) | 16 (21) |
| `<my-choropleth-map>` | 37 (42) | 36 (43) |
| `<my-tile-map>` | 86 (105) | 91 (112) |
| `<score-card>` | 122 (145) | 122 (149) |

### `<my-gauge>` — ECharts, dix lignes

**Objet** (`docs/examples/custom-components/components/gauge.js`)

```js
// <my-gauge measure="revenue" max="200000"></my-gauge>: a measure against its maximum, as a gauge of ECharts.
export default () => ({
  tag: 'my-gauge',
  type: 'echarts',
  summary: 'A measure against its maximum, as a gauge.',
  attributes: {
    measure: { required: true },
    max: { type: 'integer', default: 100, description: 'The end of the gauge.' },
  },
  render: ({ value, attrs }, { format }) => ({
    series: [{
      type: 'gauge', max: attrs.max, data: [{ value }], progress: { show: true },
      axisLabel: { formatter: (number) => format(number, { compact: true }) }, detail: { formatter: (number) => format(number) },
    }],
  }),
});
```

**Classe** (`docs/examples/custom-components/classes/gauge.js`)

```js
// PROTOTYPE, the class form of ../components/gauge.js (docs/proto/classes-vs-objects.md).
// <my-gauge measure="revenue" max="200000"></my-gauge>: a measure against its maximum, as a gauge of ECharts.
// A function of the bases, as ../components/ are functions of nothing: a class needs its base when it is declared,
// which a file loaded before the library (BIComponentsReady) or in Node (--components) gets this way.
export default ({ EChartsElement }) => class MyGauge extends EChartsElement {
  static tag = 'my-gauge';
  static summary = 'A measure against its maximum, as a gauge.';
  static attributes = {
    measure: { required: true },
    max: { type: 'integer', default: 100, description: 'The end of the gauge.' },
  };

  static render({ value, attrs }, { format }) {
    return {
      series: [{
        type: 'gauge', max: attrs.max, data: [{ value }], progress: { show: true },
        axisLabel: { formatter: (number) => format(number, { compact: true }) }, detail: { formatter: (number) => format(number) },
      }],
    };
  }
};
```

### `<my-choropleth-map>` — ECharts avec une carte (`maps`)

**Objet** (`docs/examples/custom-components/components/choropleth_map.js`)

```js
// <my-choropleth-map measure="revenue" by="country">: the countries of Europe coloured by a measure, a map of ECharts
// (series map) on the shapes of vendor/europe.js. A click on a country filters the page; the email and the PNG draw the
// same option.
import EUROPE from '../vendor/europe.js';
import { isNumber, namesOf, projectionOf, shapeOf } from './geo.js';

export default () => ({
  tag: 'my-choropleth-map',
  type: 'echarts',
  summary: 'A map of Europe: each country coloured by a measure, from a dimension that names countries (France, Germany...). A click on a country filters the page.',
  attributes: {
    measure: { required: true },
    by: { required: true, description: 'The dimension that names the countries, in English (France, Czechia, United Kingdom).' },
    names: { description: 'Values of by that are not English names of countries: names="Deutschland:Germany, Belgique:Belgium".' },
  },
  check: [{ if: { by: 'matches ,' }, code: 'invalid-value', message: '<my-choropleth-map> colours one dimension: by="country".' }],
  maps: { europe: EUROPE },
  render({ rows, measure, by, attrs }, { format, colors, mix, selected, selection }) {
    const names = namesOf(attrs.names);
    const placed = rows.filter((row) => isNumber(row[measure]) && shapeOf(row[by], names));
    const values = placed.map((row) => row[measure]);
    const [min, max] = [Math.min(...values), Math.max(...values)];
    return {
      tooltip: { formatter: ({ name, value }) => (isNumber(value) ? `${name}: ${format(value)}` : name) },
      visualMap: {
        min, max, calculable: false, orient: 'horizontal', left: 0, bottom: 0, itemHeight: 140,
        text: [format(max, { compact: true }), format(min, { compact: true })],
        inRange: { color: [mix(0.15, '#ffffff', colors.primary), colors.primary] },
      },
      series: [{
        type: 'map', map: 'europe', selectedMode: false, ...projectionOf(placed.map((row) => shapeOf(row[by], names))),
        // The shapes named by the values of by: a click on one filters on its value
        nameMap: Object.fromEntries(placed.map((row) => [shapeOf(row[by], names).properties.name, String(row[by])])),
        data: placed.map((row) => ({ name: String(row[by]), value: row[measure], itemStyle: selection.length && !selected(row[by]) ? { opacity: 0.3 } : {} })),
        labelLayout: { hideOverlap: true },
        label: { show: true, fontWeight: 600, formatter: ({ value }) => (isNumber(value) ? format(value, { compact: true }) : '') },
        itemStyle: { areaColor: mix(0.07, colors.background, colors.text), borderColor: colors.background },
        emphasis: { label: { show: true }, itemStyle: { areaColor: null } },
      }],
    };
  },
});
```

**Classe** (`docs/examples/custom-components/classes/choropleth_map.js`)

```js
// PROTOTYPE, the class form of ../components/choropleth_map.js (docs/proto/classes-vs-objects.md).
// <my-choropleth-map measure="revenue" by="country">: the countries of Europe coloured by a measure, a map of ECharts
// (series map) on the shapes of vendor/europe.js. A click on a country filters the page; the email and the PNG draw the
// same option.
import EUROPE from '../vendor/europe.js';
import { isNumber, namesOf, projectionOf, shapeOf } from '../components/geo.js';

export default ({ EChartsElement }) => class MyChoroplethMap extends EChartsElement {
  static tag = 'my-choropleth-map';
  static summary = 'A map of Europe: each country coloured by a measure, from a dimension that names countries (France, Germany...). A click on a country filters the page.';
  static attributes = {
    measure: { required: true },
    by: { required: true, description: 'The dimension that names the countries, in English (France, Czechia, United Kingdom).' },
    names: { description: 'Values of by that are not English names of countries: names="Deutschland:Germany, Belgique:Belgium".' },
  };
  static check = [{ if: { by: 'matches ,' }, code: 'invalid-value', message: '<my-choropleth-map> colours one dimension: by="country".' }];
  static maps = { europe: EUROPE };

  static render({ rows, measure, by, attrs }, { format, colors, mix, selected, selection }) {
    const names = namesOf(attrs.names);
    const placed = rows.filter((row) => isNumber(row[measure]) && shapeOf(row[by], names));
    const values = placed.map((row) => row[measure]);
    const [min, max] = [Math.min(...values), Math.max(...values)];
    return {
      tooltip: { formatter: ({ name, value }) => (isNumber(value) ? `${name}: ${format(value)}` : name) },
      visualMap: {
        min, max, calculable: false, orient: 'horizontal', left: 0, bottom: 0, itemHeight: 140,
        text: [format(max, { compact: true }), format(min, { compact: true })],
        inRange: { color: [mix(0.15, '#ffffff', colors.primary), colors.primary] },
      },
      series: [{
        type: 'map', map: 'europe', selectedMode: false, ...projectionOf(placed.map((row) => shapeOf(row[by], names))),
        // The shapes named by the values of by: a click on one filters on its value
        nameMap: Object.fromEntries(placed.map((row) => [shapeOf(row[by], names).properties.name, String(row[by])])),
        data: placed.map((row) => ({ name: String(row[by]), value: row[measure], itemStyle: selection.length && !selected(row[by]) ? { opacity: 0.3 } : {} })),
        labelLayout: { hideOverlap: true },
        label: { show: true, fontWeight: 600, formatter: ({ value }) => (isNumber(value) ? format(value, { compact: true }) : '') },
        itemStyle: { areaColor: mix(0.07, colors.background, colors.text), borderColor: colors.background },
        emphasis: { label: { show: true }, itemStyle: { areaColor: null } },
      }],
    };
  }
};
```

### `<my-tile-map>` — Leaflet, `update` et `unmount`

**Objet** (`docs/examples/custom-components/components/tile_map.js`)

```js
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
```

**Classe** (`docs/examples/custom-components/classes/tile_map.js`)

```js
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
```

### `<score-card>` — un composant de la bibliothèque

Les ~95 premières lignes du module (le CSS, `badge`, `sparkline`, `target`) sont identiques dans les deux formes
(`src/components/score-card/index.js`) ; seule la définition change, la voici en entier. La forme classe importe en
plus `ValueElement` de `src/component_class.js`.

**Objet** (`src/components/score-card/index.js sur main`)

```js
export default defineBuiltin({
  tag: 'score-card',
  type: 'element',
  kind: 'value',
  summary: 'A key figure with its title and, on demand, its variation, its trend and its progress to a target.',
  example: '<score-card measure="revenue" compare="year" compare-label="vs last year" sparkline="month" target="1200000:Budget"></score-card>',
  attributes: {
    table: {},
    measure: { required: true },
    by: {},
    title: {},
    compare: {},
    'compare-label': {},
    variation: {},
    good: {},
    sparkline: {},
    target: { type: 'text', description: 'A number to reach, and its name after a colon: target="1200000:Budget". A progress bar and "82% of Budget" under the value.' },
    compact: {},
    'sparkline-compare': {},
    delta: {},
    sets: { type: 'text', description: 'A view value a click writes with the measure of the card: sets="measure", read elsewhere as measure="$measure". The card is tinted while it is the one chosen.' },
    selected: { type: 'boolean', description: 'With sets: the card is the one chosen, whatever the view says (a template writes it on its default).' },
  },

  outputs: {
    verdicts: {
      '*': { simplified: [{ if: 'sparkline', reason: 'loses its sparkline in {channel}' }] },
      xlsx: 'pass',
      png: { refused: 'is not a chart: <output-png> draws charts only' },
    },
    // With table and compare, the same query on the period compared
    queries: previousQuery,
  },

  // What draws it, in the page only
  css: CSS,
  render(data, ctx) {
    const { escape } = ctx;
    return `
      <div class="container" part="card" role="group" aria-labelledby="bic-card-title">
        <p class="title" part="label" id="bic-card-title">${escape(data.title)}</p>
        <p class="value" part="value"><code${data.rule ? ` class="bic-${data.rule}"` : ''}>${escape(data.text)}</code></p>
        ${badge(data.comparison, escape)}
        ${sparkline(data.trend, escape)}
        ${target(data.value, ctx)}
      </div>
    `;
  },
});
```

**Classe** (`src/components/score-card/index.js`)

```js
// PROTOTYPE (docs/proto/classes-vs-objects.md): written as a class of the base ValueElement (src/component_class.js),
// the object form is on main. Its statics are the keys of the object; the build leaves out of each bundle the statics
// it does not run (bin/define_keys.mjs reads a class as it reads an object).
export default defineBuiltin(class ScoreCard extends ValueElement {
  static tag = 'score-card';
  static kind = 'value';
  static summary = 'A key figure with its title and, on demand, its variation, its trend and its progress to a target.';
  static example = '<score-card measure="revenue" compare="year" compare-label="vs last year" sparkline="month" target="1200000:Budget"></score-card>';
  static attributes = {
    table: {},
    measure: { required: true },
    by: {},
    title: {},
    compare: {},
    'compare-label': {},
    variation: {},
    good: {},
    sparkline: {},
    target: { type: 'text', description: 'A number to reach, and its name after a colon: target="1200000:Budget". A progress bar and "82% of Budget" under the value.' },
    compact: {},
    'sparkline-compare': {},
    delta: {},
    sets: { type: 'text', description: 'A view value a click writes with the measure of the card: sets="measure", read elsewhere as measure="$measure". The card is tinted while it is the one chosen.' },
    selected: { type: 'boolean', description: 'With sets: the card is the one chosen, whatever the view says (a template writes it on its default).' },
  };

  static outputs = {
    verdicts: {
      '*': { simplified: [{ if: 'sparkline', reason: 'loses its sparkline in {channel}' }] },
      xlsx: 'pass',
      png: { refused: 'is not a chart: <output-png> draws charts only' },
    },
    // With table and compare, the same query on the period compared
    queries: previousQuery,
  };

  // What draws it, in the page only
  static css = CSS;

  static render(data, ctx) {
    const { escape } = ctx;
    return `
      <div class="container" part="card" role="group" aria-labelledby="bic-card-title">
        <p class="title" part="label" id="bic-card-title">${escape(data.title)}</p>
        <p class="value" part="value"><code${data.rule ? ` class="bic-${data.rule}"` : ''}>${escape(data.text)}</code></p>
        ${badge(data.comparison, escape)}
        ${sparkline(data.trend, escape)}
        ${target(data.value, ctx)}
      </div>
    `;
  }
});
```

### Une page écrite par un modèle (`docs/examples/custom-components/inline-class.html`)

Les données dans le bloc JSON (lu par les validateurs sans exécuter de code), le dessin dans une classe. Le bloc et la
classe sont joints par le tag ; une clé écrite des deux côtés est refusée, comme avec l'objet.

```html
  <script type="application/json" data-bi-definition>
  {
    "tag": "acme-target-gauge",
    "type": "echarts",
    "summary": "A measure against a target, as a gauge whose band turns green past the target.",
    "attributes": {
      "measure": { "required": true },
      "target": { "type": "number", "required": true, "description": "The value to reach: target=\"2000000\"." }
    }
  }
  </script>

  <script src="../../../dist/bi-components.js"></script>
  <script>
    // What draws it: a class of the library's base, its data in the block above (written here, it would be refused)
    class AcmeTargetGauge extends BIComponents.EChartsElement {
      static tag = 'acme-target-gauge';

      static render({ value, attrs }, { format, colors }) {
        const max = Math.max(attrs.target * 1.25, value || 0);
        const reached = value >= attrs.target;
        return {
          series: [{
            type: 'gauge', min: 0, max, data: [{ value }], progress: { show: true, itemStyle: { color: reached ? colors.success : colors.primary } },
            axisLabel: { formatter: (number) => format(number, { compact: true }) },
            detail: { formatter: (number) => `${format(number)}\n${reached ? '✓' : format(number / attrs.target, 'pct')}` },
          }],
        };
      }
    }
    BIComponents.define(AcmeTargetGauge);
  </script>
```

## Ce que chaque forme donne gratuitement

| | Objet (`define({...})`, main) | Classe (prototype) |
|---|---|---|
| Requête, états, filtres, clic qui filtre, téléchargements, impression, description pour lecteurs d'écran, sorties | oui | oui, identique (même entrée de registre, même classe parente) |
| Validateurs JS et Python, référence du modèle, manifest | oui | oui, identique (même dérivation) |
| Page écrite par un LLM : bloc JSON validé sans exécuter de code | oui | oui, identique |
| Chargeable dans n'importe quel ordre, en Node, dans un cadre sandboxé, sans rien importer | **oui** (un objet littéral) | non : il faut la base au moment de la déclaration (fabrique ou global) |
| `customElements.get(tag)` est *votre* classe, `el instanceof MaClasse` | non (une classe générée) | **oui** |
| Ajouter des méthodes publiques à l'élément (`el.zoomTo('France')`) | non | **oui** (sous réserve des collisions, ci-dessous) |
| État privé de `update` | `el.map`, `el.layer` : sur un nœud du shadow root, accessible | **`#boxes`** : vraiment privé |
| Hériter d'un composant de l'entreprise | `{ ...gauge(), tag, attributes: {...}, render(d, c) { ... gauge().render(d, c) } }` | `class MyHalfGauge extends MyGauge { static attributes = {...MyGauge.attributes, ...}; static render(d, c) { super.render(d, c) ... } }` (testé en Node) — plus lisible, mais l'objet le fait aussi |
| Familiarité pour un développeur web | une API propre à la bibliothèque | **le modèle standard** des Custom Elements… mais avec des hooks statiques, ce qui n'est pas ce qu'un habitué attend |

## Le résultat sur la vie privée

C'était la question centrale. Mesuré dans la page (test e2e, Chromium et WebKit) : une sous-classe hérite de
**76 membres publics** de `EChartsElement`, **75** de `Element`, **88** de `ValueElement` (méthodes et accesseurs des
prototypes jusqu'à `HTMLElement`), plus **environ 44 propriétés posées sur chaque élément à l'exécution**
(`this.chart`, `this.dashboard`, `this.state`, `this.last_result`, `this.contentElement`, `this.panels`...).

- **`#private` : impossible dans la hiérarchie actuelle.** Un `#x` n'est visible que de la classe qui le déclare, pas
  de ses sous-classes — *y compris les sous-classes internes*. Or la bibliothèque se sert justement de l'héritage
  entre ses propres classes : `ChartElement` → `EChart` → `DefinedChart`, `ChartElement` → `ValueElement` →
  `KeyFigure` → `DefinedElement`, et les tableaux (`data-table`, `pivot`...) héritent encore de `ChartElement`. Ces
  classes se redéfinissent les unes les autres (`css`, `connectedCallback`, `get_data`, `generate_html`, `print_body`,
  `on_change`...). Les rendre `#` casse ces redéfinitions. Pour avoir une vraie vie privée, il faudrait **sortir le
  moteur de l'élément** : une classe publique mince qui ne contient qu'un champ `#moteur`, et tout le code actuel
  (`base_chart.js` 860 lignes, `echarts.js` 660, `element.js` 570, `score_cards.js` 310, plus les tableaux) réécrit en
  objet contrôleur qui agit *sur* l'élément au lieu d'*être* l'élément. C'est faisable, mais c'est réécrire le cœur — et
  ce contrôleur, c'est déjà ce que fait l'objet de `define` : la définition est le seul point de contact.
- **`_` : une convention, pas une protection.** Renommer ~76-88 membres de prototype et ~44 propriétés d'instance dans
  une dizaine de fichiers est mécanique (gros diff, risque modéré). Ça signale « interne », ça ne l'empêche pas : un
  auteur qui écrit `_state` ou `chart` casse toujours la base, silencieusement.
- **Ce qui reste public quoi qu'on fasse** : `connectedCallback`, `disconnectedCallback`, `attributeChangedCallback`,
  `observedAttributes` (le navigateur les appelle par leur nom), et `getAttribute` / `hasAttribute`, que la base
  redéfinit pour lire les valeurs de vue (`measure="$measure|revenue"`) : un auteur qui appelle `this.getAttribute` ne
  reçoit pas ce qui est écrit dans le HTML. Un `connectedCallback` sans `super.connectedCallback()` casse le
  composant sans erreur visible.
- **Le garde-fou du prototype** (`define(Classe)` compare les noms des prototypes de la classe à ceux de la base) attrape
  `build_spec`, `connectedCallback`, `render` d'instance... avec un message clair. **Il ne voit pas les propriétés
  d'instance** : `get chart()` sur une sous-classe est accepté (le test e2e le documente), et casse le graphique au
  premier dessin. Il ne voit pas non plus les champs publics (`state = 'x'`) : ils n'existent qu'une fois l'élément
  construit.
- **Ce qui est vraiment privé** : l'état de l'auteur, s'il utilise `#` (`#boxes` dans `classes/tile_map.js` : le test
  vérifie qu'aucune propriété de l'élément ne contient la carte). C'est un vrai gain par rapport à `el.map`.
- **Côté objet**, la surface publique est la liste des clés de `define` (documentée, vérifiée par `definition_check.js`)
  et `ctx` ; ce que l'auteur ne voit pas, il ne peut pas l'écraser.

## Taille des bundles (gzip niveau 9, même méthode que `scripts/build.mjs`, main `57ef9e5f` contre la branche)

| Fichier | main | branche | écart |
|---|---|---|---|
| `bi-components-host.js` | 90 904 o | 90 960 o | **+56 o** (le crochet du registre ; `score-card` y arrive en objet, `component_class.js` n'y entre pas) |
| `bi-components-outputs.js` | 80 747 o | 80 826 o | +79 o |
| `bi-components.js` (page) | 141 343 o | 142 962 o | +1,6 ko (+1,1 %) : `component_class.js` (~1,2 ko avec ses messages) et les classes des types qui lisent `this[DEFINITION]` |
| `dist/lib/render.js` | 38 567 o | 38 577 o | +10 o |

Sans la réécriture classe → objet au build, le Host prenait +1,2 ko : c'est la seule raison de cette passe en plus.

## Vérifications

- e2e (`ONLY="proto classes" node tests/e2e/run.mjs`, **Chromium et WebKit**, sans réseau : les tuiles sont servies
  par le test) : `classes.html` (les trois classes d'exemple, `score-card` en classe, `bar-chart`) prêtes ; l'élément est
  l'instance de sa classe et de sa base ; un clic sur l'Espagne filtre la page ; un clic sur l'Italie dans la carte
  Leaflet ; la carte quitte la page et revient (unmount puis une nouvelle carte) ; les collisions refusées ; l'onglet
  PNG des sorties dessine la carte. `inline-class.html` (bloc JSON + classe) prête, et la mesure de surface ci-dessus.
- Node (`tests/proto_classes.test.mjs`) : même données que l'objet pour `my-gauge`, erreurs de définition, référence du
  modèle, validateur (page d'exemple, attribut inconnu, `check`), page inline validée sans exécuter le script, email et
  PNG des deux classes ECharts rendus en Node, CLI `manifest` et `validate --components` sur un module de classes.
- Python (`python/tests/test_proto_classes.py`) : le validateur lit le fichier du manifest des classes ;
  `Artifact(...).plan(components=[classes/index.js]).render(...)` produit le PNG de la jauge.
- `scripts/check.sh` : vert (build, tests JS et Python, serveur d'exemple, docs). Les tests existants qui décrivaient
  `score-card` comme un objet ont été adaptés (deux assertions).

## Risques

- **Deux syntaxes pour une même chose** : la doc, le validateur de forme, le plugin de build, `strip_texts`, les tests
  et les messages d'erreur doivent tout dire deux fois. C'est l'inverse de « une façon unique de définir un
  composant », qui était le gain de 1.31.
- **Le re-parentage** (`Object.setPrototypeOf` sur une classe de base) : standard, marche dans les deux moteurs testés,
  mais inhabituel ; certaines chaînes d'outils (Babel en mode loose, déjà un souci connu de la bibliothèque) pourraient
  mal le vivre. Non testé avec Babel loose.
- **La surface héritée devient un contrat** : dès 2.0.0, renommer `build_spec` ou `chart` casserait le composant d'un
  client qui les a utilisés ou écrasés. Avec l'objet, l'intérieur reste libre.
- **Les noms minifiés** : la classe d'une bibliothèque s'appelle `Kt` dans le bundle (sans conséquence, mais visible).
- **`update` par élément contre par boîte** : avec des champs `#` sur l'élément, il est facile de mal gérer le cycle
  « quitte la page / revient » (le `unmount` de l'ancienne boîte peut arriver après le premier `update` de la nouvelle).
  `tile_map.js` garde son état par boîte (`WeakMap`) pour ça ; avec l'objet, `el.map` avait la bonne durée de vie sans
  y penser.

## Coût d'une migration depuis main

- Les 20 composants de la bibliothèque : mécanique (`clé: valeur,` → `static clé = valeur;`), mais les définitions qui
  donnent une classe (`element:` des tableaux) et `inline` (`bi-value`) n'ont pas de base : il en faudrait deux de plus.
- Le cœur : ce prototype (`component_class.js` 167 lignes, le plugin de build +150, ~200 lignes modifiées dans le
  registre et les classes des types, plus ~400 lignes de tests) + la doc (`define.md`, `own-components.md`, le
  README des exemples, la référence du modèle, les skills), le validateur de forme (`definition_check.js` et sa copie
  Python ligne à ligne), le changelog.
- Pour une vraie vie privée : la réécriture du moteur en contrôleur (plusieurs milliers de lignes, le plus gros risque
  de régression du projet).
- Les composants des clients : rien à faire si l'objet reste ; à réécrire sinon.

## Recommandation

**Garder l'objet comme forme unique.** Le prototype montre que la classe *peut* fonctionner partout sans grossir le
Host, donc ce n'était pas impossible ; mais ce qu'elle apporte est mince par rapport à ce qu'elle coûte :

- Pour les sorties en Node et pour éviter le `render()` interne, `render` doit être statique : la classe est l'objet
  avec `static` devant. On n'obtient pas le style « Custom Element » naturel (`this.render()`), seulement sa syntaxe.
- La vie privée, qui était la condition posée, **ne tient pas** sans réécrire le moteur : `#` est impossible dans la
  hiérarchie actuelle, `_` ne protège rien, et le meilleur garde-fou laisse passer les propriétés d'instance.
- Elle introduit une contrainte d'ordre de chargement que l'objet n'a pas (fabriques, global), et une deuxième syntaxe
  partout.

Les vrais gains (`instanceof`, méthodes publiques sur l'élément, état `#privé` dans `update`) peuvent s'obtenir à
moindre coût sans changer de forme, si un client les demande : `define()` pourrait renvoyer la classe de l'élément
(`customElements.get(tag)` existe déjà), et `update` pourrait recevoir un objet d'état par boîte fourni par la
bibliothèque plutôt qu'écrire sur `el`. Si un jour la vie privée devient un besoin réel (des tiers qui étendent des
composants), le bon chemin n'est pas l'héritage mais un contrôleur derrière un `#moteur` — et ce chantier vaut d'être
décidé pour lui-même, avant 2.0.0.

Si vous voulez quand même la classe, l'ordre serait : (1) la proposer comme *sucre* au-dessus de l'objet, sans retirer
l'objet (ce prototype), (2) ajouter les bases `inline` et « classe donnée », (3) ne jamais documenter les membres
hérités, et garder le garde-fou — en acceptant le trou des propriétés d'instance.
