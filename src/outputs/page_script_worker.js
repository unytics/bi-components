// The thread of the page script, with the packages of node_modules (page_script_node.js starts it). The renderer of the
// Python package has its own, in one file (scripts/renderer/page_script_worker.mjs).
import variant from '@jitl/quickjs-wasmfile-release-sync';
import { serve } from './page_script_vm.js';

serve(variant.default ?? variant);
