// The drawer of PNG images in Node: ECharts' server side rendering, then resvg (WebAssembly) with the bundled Inter
// font (fonts/: Inter 4, SIL Open Font License 1.1, fonts/LICENSE.txt; subset to Latin, punctuation, currency and
// arrows with fontTools: pyftsubset, kern and tnum kept, no hinting).
//
// echarts and @resvg/resvg-wasm are optional dependencies of the npm package, loaded here on first use: cards and
// Excel files need neither. The executable of the Python package embeds both (globalThis.__BIC_RENDER_ASSETS__, set
// by its bundle: { echarts, resvg, wasm, fonts }).
import { FONT } from './chart_option.js';

let platform = null;

// The platform that draws: { echarts, svgToPng(svg, width) }, loaded once
export async function nodePlatform() {
  if (platform) {
    return platform;
  }
  const assets = globalThis.__BIC_RENDER_ASSETS__;
  let echarts;
  let resvg;
  try {
    echarts = assets?.echarts || await import('echarts');
    resvg = assets?.resvg || await import('@resvg/resvg-wasm');
  }
  catch (error) {
    throw new Error(`Charts as images need echarts and @resvg/resvg-wasm (optional dependencies): npm install echarts@6.1.0 @resvg/resvg-wasm@2.6.2 (${error.message})`);
  }
  let wasm;
  let fonts;
  if (assets?.wasm) {
    wasm = assets.wasm;
    fonts = assets.fonts;
  }
  else {
    const { readFile } = await import('node:fs/promises');
    const { createRequire } = await import('node:module');
    const require = createRequire(import.meta.url);
    wasm = await readFile(require.resolve('@resvg/resvg-wasm/index_bg.wasm'));
    fonts = await Promise.all(['inter-regular.otf', 'inter-semibold.otf'].map((name) => readFile(new URL(`./fonts/${name}`, import.meta.url))));
  }
  await resvg.initWasm(wasm).catch((error) => {
    // (initWasm twice in one process: already done)
    if (!/already/i.test(error.message)) {
      throw error;
    }
  });
  const fontBuffers = fonts.map((font) => new Uint8Array(font));
  platform = {
    echarts: echarts.default?.init ? echarts.default : echarts,
    svgToPng(svg, width) {
      const image = new resvg.Resvg(svg, {
        fitTo: { mode: 'width', value: width },
        background: '#ffffff',
        font: { fontBuffers, defaultFontFamily: FONT, sansSerifFamily: FONT, loadSystemFonts: false },
      });
      const rendered = image.render();
      const png = rendered.asPng();
      rendered.free?.();
      image.free?.();
      return png;
    },
  };
  return platform;
}

