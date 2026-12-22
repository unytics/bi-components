// The thread of the dashboard script, with the packages of node_modules (dashboard_script_node.js starts it). The renderer of the
// Python package has its own, in one file (scripts/renderer/dashboard_script_worker.mjs).
import variant from '@jitl/quickjs-wasmfile-release-sync';
import { serve } from './dashboard_script_vm.js';

serve(variant.default ?? variant);
