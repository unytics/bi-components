// The thread of the dashboard script in the renderer of the Python package: one file, with QuickJS (WebAssembly) in it.
// scripts/build_renderer.mjs bundles it, and puts its text in the renderer (globalThis.__BIC_RENDER_ASSETS__.dashboardScript).
import variant from '@jitl/quickjs-wasmfile-release-sync';
import wasm from '../../node_modules/@jitl/quickjs-wasmfile-release-sync/dist/emscripten-module.wasm';
import { serve } from '../../src/outputs/dashboard_script_vm.js';

serve(variant.default ?? variant, wasm);
