// What the two maps share: the shapes of Europe, the projection fitted to the values of an answer, a value matched to
// its shape, the country drawn as an SVG path. Pure module (no DOM): the page draws with it, and the images of the
// outputs too, in Node. d3-geo (ISC) projects; the shapes are Natural Earth's (public domain), see ../vendor/.
import { geoBounds, geoConicConformal, geoPath } from '../vendor/d3-geo.js';
import EUROPE from '../vendor/europe.js';

export const SHAPES = EUROPE.features;

const key = (text) => String(text ?? '').trim().toLowerCase();
// Names a dimension may hold for a shape of Natural Earth, besides its own
const ALIASES = {
  'czech republic': 'czechia', 'north macedonia': 'macedonia', 'bosnia and herzegovina': 'bosnia and herz.',
  uk: 'united kingdom', 'great britain': 'united kingdom', holland: 'netherlands', 'the netherlands': 'netherlands',
};
const BY_NAME = new Map(SHAPES.map((shape) => [key(shape.properties.name), shape]));

// names="Deutschland:Germany, Belgique:Belgium": the names of a dimension that are not those of the shapes
export function namesOf(written) {
  return Object.fromEntries(String(written || '').split(',').map((pair) => pair.split(':').map((part) => key(part))).filter(([from, to]) => from && to));
}

// The shape of a value of the dimension, or null
export function shapeOf(value, names = {}) {
  const name = key(value);
  return BY_NAME.get(names[name] || ALIASES[name] || name) || null;
}

// A conic projection of Europe fitted to the shapes given (the values of the answer), else to Western Europe
const WESTERN_EUROPE = { type: 'Feature', geometry: { type: 'MultiPoint', coordinates: [[-10, 36], [24, 36], [-10, 60], [24, 60]] } };
export function projectionFor(shapes, { width, height, pad = 20, points = [] }) {
  const fitted = shapes.length || points.length
    ? { type: 'FeatureCollection', features: [...shapes, ...(points.length ? [{ type: 'Feature', geometry: { type: 'MultiPoint', coordinates: points } }] : [])] }
    : WESTERN_EUROPE;
  return geoConicConformal().rotate([-10, 0]).parallels([40, 60]).fitExtent([[pad, pad], [width - pad, height - pad]], fitted);
}

export const pathOf = (projection) => geoPath(projection);

// The projection of a map of ECharts (series map) and the area it shows: the shapes given (those of the values of an
// answer), else Western Europe, a degree around
const CONIC = geoConicConformal().rotate([-10, 0]).parallels([40, 60]);
export function projectionOf(shapes) {
  const [[west, south], [east, north]] = geoBounds({ type: 'FeatureCollection', features: shapes.length ? shapes : [WESTERN_EUROPE] });
  return {
    projection: { project: (point) => CONIC(point), unproject: (point) => CONIC.invert(point) },
    boundingCoords: [[west - 1, north + 1], [east + 1, south - 1]],
  };
}

// The centre of the largest polygon of a shape (France without Corsica, Norway without Svalbard), in [lon, lat]
export function centreOf(shape) {
  const polygons = shape.geometry.type === 'Polygon' ? [shape.geometry.coordinates] : shape.geometry.coordinates;
  const area = (ring) => Math.abs(ring.reduce((sum, [x, y], index) => {
    const [nx, ny] = ring[(index + 1) % ring.length];
    return sum + (x * ny - nx * y);
  }, 0));
  const largest = polygons.reduce((best, polygon) => (area(polygon[0]) > area(best[0]) ? polygon : best));
  const path = geoPath();
  return path.centroid({ type: 'Polygon', coordinates: largest });
}

// The countries around, in grey: the background of both maps
export function background(path, { fill, stroke }) {
  return SHAPES.map((shape) => `<path d="${path(shape)}" style="fill: ${fill}; stroke: ${stroke}; stroke-width: .5"></path>`).join('');
}

export const isNumber = (value) => typeof value === 'number' && Number.isFinite(value);

// The colours of the page are the variables of its theme (they follow a dark theme); an image has none, so it is given
// the printed colours of ctx.colors
export function paletteOf(ctx, { image }) {
  if (image) {
    const { primary, text, background: paper, muted } = ctx.colors;
    return {
      ramp: (t) => ctx.mix(0.2 + 0.8 * t, '#ffffff', primary), primary, text, muted: muted || '#6b7280', paper,
      land: '#eef0f2', border: '#ffffff', accent: ctx.colors.accent,
    };
  }
  return {
    ramp: (t) => `color-mix(in srgb, var(--bic-primary, #0e7490) ${Math.round(20 + 80 * t)}%, var(--bic-bg, #fff))`,
    primary: 'var(--bic-primary, #0e7490)', text: 'currentColor', muted: 'var(--bic-muted, #6b7280)', paper: 'var(--bic-bg, #fff)',
    land: 'color-mix(in srgb, currentColor 7%, transparent)', border: 'var(--bic-bg, #fff)', accent: 'var(--bic-accent, #e63e0c)',
  };
}
