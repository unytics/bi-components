// The entry of the renderer the Python package carries (bi_components/_bin/bic-render, or bi_components/_bin/
// bic-render.cjs run by the system's Node): `bi-components render` with ECharts, resvg (WebAssembly) and the Inter
// font inside, so that it needs no node_modules. scripts/build_renderer.mjs bundles it into one CommonJS file, and
// makes it a Node single executable application with --sea.
//
//   bic-render --stdin          one JSON request on stdin, one JSON result on stdout (bi_components.outputs)
//   bic-render plan page.html   the same arguments as `bi-components render`
import * as echarts from 'echarts';
import * as resvg from '@resvg/resvg-wasm';
import wasm from '@resvg/resvg-wasm/index_bg.wasm';
import regular from '../../src/outputs/fonts/inter-regular.otf';
import semibold from '../../src/outputs/fonts/inter-semibold.otf';
import dashboardScript from 'bic:dashboard-script-worker';
import dashboardScriptVm from 'bic:dashboard-script-vm';
import { nodePlatform } from '../../src/outputs/png_node.js';
import { runRender } from '../../bin/render.mjs';

globalThis.__BIC_RENDER_ASSETS__ = { echarts, resvg, wasm, fonts: [regular, semibold], dashboardScript, dashboardScriptVm };
globalThis.__BIC_RENDER_PLATFORM__ = nodePlatform;

const args = process.argv.slice(2);
if (args.includes('--version')) {
  process.stdout.write(`${__BIC_VERSION__}\n`);
  process.exit(0);
}
runRender(args).catch((error) => {
  process.stderr.write(`${error.stack || error.message}\n`);
  process.exit(1);
});
