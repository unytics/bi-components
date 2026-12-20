// A chart block (content.js) as a PNG image: its ECharts option (chart_option.js), drawn to SVG by ECharts' server
// side rendering (no DOM), then to PNG by resvg (WebAssembly build) with the bundled Inter font, so that an image is
// the same on every server. In the browser, the SVG is drawn on a canvas instead (pngFromSvgInBrowser).
//
// echarts and @resvg/resvg-wasm are optional dependencies of the npm package, loaded on first use: cards and Excel
// files need neither. The Python executable embeds both (globalThis.__BIC_RENDER_ASSETS__, set by its bundle).
//
// Fonts: Inter 4 (SIL Open Font License 1.1, fonts/LICENSE.txt), subset to Latin, punctuation, currency and arrows
// with fontTools (pyftsubset, kern and tnum kept, no hinting).
import { chartOption, chartSize, definedSvg, imageScale } from './chart_option.js';
import { definitionOf } from '../registry.js';
import { registerMaps } from '../definition_context.js';

// The drawer of Node (png_node.js), imported when first needed: never part of a bundle for the browser
const NODE_PLATFORM = './png_node.js';
async function defaultPlatform() {
  // (a bundle that brings its own, as the executable of the Python package: globalThis.__BIC_RENDER_PLATFORM__)
  if (globalThis.__BIC_RENDER_PLATFORM__) {
    return globalThis.__BIC_RENDER_PLATFORM__();
  }
  const { nodePlatform } = await import(/* webpackIgnore: true */ /* @vite-ignore */ NODE_PLATFORM);
  return nodePlatform();
}

// The SVG of a chart, by ECharts' server side rendering (the instance is disposed at once), or the one of its definition
export function chartSvg(echarts, block, { width, height, locale, title }) {
  // A definition that draws its own SVG: without ECharts
  const own = definedSvg(block, { width, height, locale });
  if (own !== null) {
    return own;
  }
  const scale = imageScale(block);
  // The maps of a definition of type echarts (maps: { name: GeoJSON }), on the ECharts of the outputs
  registerMaps(echarts, definitionOf(block.tag));
  const chart = echarts.init(null, null, { renderer: 'svg', ssr: true, width: Math.round(width * scale), height: Math.round(height * scale) });
  try {
    chart.setOption(chartOption(block, { width, height, locale, title }));
    return chart.renderToSVGString();
  }
  finally {
    chart.dispose();
  }
}

// A tEXt chunk added after IHDR: "Description" (the sentence of the chart) and "Creation Time" ("Data at")
const CRC = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();
function crc(bytes) {
  let value = 0xffffffff;
  for (const byte of bytes) {
    value = CRC[(value ^ byte) & 0xff] ^ (value >>> 8);
  }
  return (value ^ 0xffffffff) >>> 0;
}

// Latin-1 only (tEXt): other characters become "?"
const latin1 = (text) => Uint8Array.from(Array.from(String(text)).map((char) => (char.codePointAt(0) < 256 ? char.codePointAt(0) : 63)));

export function withText(png, entries) {
  const chunks = Object.entries(entries).filter(([, value]) => value).map(([key, value]) => {
    const data = new Uint8Array([...latin1(key), 0, ...latin1(String(value).slice(0, 2000))]);
    const out = new Uint8Array(12 + data.length);
    const view = new DataView(out.buffer);
    view.setUint32(0, data.length);
    out.set([0x74, 0x45, 0x58, 0x74], 4);
    out.set(data, 8);
    view.setUint32(8 + data.length, crc(out.subarray(4, 8 + data.length)));
    return out;
  });
  const ihdrEnd = 8 + 25;  // signature, then IHDR (4 length, 4 type, 13 data, 4 crc)
  const total = png.length + chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const out = new Uint8Array(total);
  out.set(png.subarray(0, ihdrEnd), 0);
  let at = ihdrEnd;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.length;
  }
  out.set(png.subarray(ihdrEnd), at);
  return out;
}

// The size of a PNG, read from its IHDR
export function pngSize(png) {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  return { width: view.getUint32(16), height: view.getUint32(20) };
}

// { bytes, width, height, alt } of a chart block, on the platform given (Node by default)
export async function chartPng(block, { width = 1200, locale = 'en', title = false, dataAt = '', platform: given = null } = {}) {
  const drawer = given || await defaultPlatform();
  const size = chartSize(block, width);
  const svg = chartSvg(drawer.echarts, block, { ...size, locale, title });
  const png = await drawer.svgToPng(svg, size.width);
  const alt = [block.title, block.alt].filter(Boolean).join(': ');
  const bytes = withText(png instanceof Uint8Array ? png : new Uint8Array(png), { Title: block.title || '', Description: block.alt, 'Creation Time': dataAt, Software: 'BI Components' });
  return { bytes, ...pngSize(bytes), alt, svg };
}

// In a browser: the page's ECharts draws the SVG, a canvas turns it into a PNG. The Inter font is the page's own
// when it has one, else the system sans-serif.
export function browserPlatform(echarts) {
  return {
    echarts,
    async svgToPng(svg, width) {
      const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
      try {
        const image = new Image();
        image.src = url;
        await image.decode();
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = Math.round((image.naturalHeight / image.naturalWidth) * width) || image.naturalHeight;
        const context = canvas.getContext('2d');
        context.fillStyle = '#ffffff';
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
        return new Uint8Array(await blob.arrayBuffer());
      }
      finally {
        URL.revokeObjectURL(url);
      }
    },
  };
}
