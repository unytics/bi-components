// The tabs of the outputs in the page (dist/bi-components-outputs.js), loaded by src/components/outputs.js when a
// page declares two outputs or more: Dashboard · Email · Teams · Slack · Chat · Excel · PNG.
//
// Each output tab renders what a render on a server would write, from the same translators (render.js), with the
// default selection of the page (its filters at their defaults, as sent) and the answers of the page's engine. It
// shows a preview (the email as sent, an approximate mock-up of each card), the messages of the validator and the
// sizes, and offers the files. In a sandboxed frame, the Host checks and saves the files (host-bridge.js).
//
// Every text of the data is written with textContent, never as HTML; the email preview is a sandboxed frame, or,
// inside a sandboxed dashboard (whose first script removes every nested frame), the email cleaned by
// sanitizeSnapshot in a shadow root: no script, no event attribute, the styles of the page kept out. Either is as
// high as the email (fitFrame): no scroll bar inside the preview.
import { msg } from '../i18n.js';
import { saveFile, PNG, XLSX, EML } from '../export.js';
import { planOutputs } from './plan.js';
import { renderOutputs } from './render.js';
import { readOutputs } from './select.js';
import { chartPng, browserPlatform } from './png.js';
import { KIND_LABELS } from './kinds.js';
import { shortPeriod, todayIn } from './text.js';
import { cellText } from './content.js';
import { base64 } from './mime.js';
import { sanitizeSnapshot } from '../snapshot.js';

const ORDER = ['email', 'teams', 'slack', 'chat', 'xlsx', 'png'];
const CHANNELS = { teams: 'Teams', slack: 'Slack', chat: 'Google Chat' };
const DESIGNERS = {
  teams: 'https://adaptivecards.microsoft.com/designer',
  slack: 'https://app.slack.com/block-kit-builder',
  chat: 'https://addons.gsuite.google.com/uikit/builder',
};
// The official tool of each channel, by its name ("Open in Block Kit Builder")
const TOOLS = { teams: 'Adaptive Cards Designer', slack: 'Block Kit Builder', chat: 'Card Builder' };
const UI = 'bic-outputs';
// The longest address of a prefilled Block Kit Builder (the card then goes by Copy JSON)
const MAX_PREFILL = 30000;
// The outputs sent as a message, the others are files
const MESSAGES = ['email', 'teams', 'slack', 'chat'];

const CSS = `
.${UI} { font-family: var(--bic-font, system-ui, sans-serif); color: var(--bic-fg, #141413); margin: 0 0 var(--bic-gap, 1rem); }
/* The line under the tabs is a shadow inside the bar, under the underline of the selected tab: no tab goes past the bar,
   so the bar scrolls sideways when the tabs are too wide, never up and down (as <tab-group>) */
.${UI}-bar { display: flex; overflow-x: auto; overflow-y: hidden; scrollbar-width: thin; gap: 0; box-shadow: inset 0 -1px 0 var(--bic-border, #e3e0d5); }
.${UI}-bar button { flex: none; min-height: 2.75em; padding: 0 1em; margin: 0; cursor: pointer; white-space: nowrap; font: inherit; color: var(--bic-muted, #73726c); background: none; border: 0; border-bottom: 2px solid transparent; }
.${UI}-bar button[aria-selected="true"] { color: var(--bic-fg, #141413); font-weight: 600; border-bottom-color: var(--bic-primary, #0e7490); }
.${UI}-bar button:focus-visible { outline: 2px solid var(--bic-primary, Highlight); outline-offset: -2px; }
.${UI}-panel { padding: 1rem 0; display: grid; gap: 1rem; }
.${UI}-panel[hidden] { display: none; }
.${UI}-note { font-size: .875em; color: var(--bic-muted, #73726c); margin: 0; }
.${UI}-row { display: flex; flex-wrap: wrap; gap: .5rem; align-items: center; }
.${UI}-row button, .${UI}-row a, .${UI}-send, .${UI}-copy { box-sizing: border-box; display: inline-flex; align-items: center; gap: 6px; height: 30px; padding: 0 12px; margin: 0; font: inherit; font-size: 13px; line-height: 1; white-space: nowrap; border: 1px solid var(--bic-border, #d6d3c8); border-radius: 8px; background: var(--bic-bg, #fff); color: var(--bic-fg, #141413); cursor: pointer; text-decoration: none; }
.${UI}-row button:hover, .${UI}-row a:hover, .${UI}-send:hover, .${UI}-copy:hover { background: color-mix(in srgb, var(--bic-fg, #141413) 4%, var(--bic-bg, #fff)); }
.${UI}-row button:focus-visible, .${UI}-row a:focus-visible, .${UI}-send:focus-visible, .${UI}-copy:focus-visible, .${UI}-seg button:focus-visible { outline: 2px solid var(--bic-primary, Highlight); outline-offset: 1px; }
/* A segmented control, as the Preview | Code switch of the playground: 30 px high, as every button here */
.${UI}-seg { display: inline-flex; justify-self: start; width: max-content; max-width: 100%; padding: 2px; gap: 2px; border-radius: 9px; background: color-mix(in srgb, var(--bic-fg, #141413) 6%, var(--bic-bg, #fff)); }
.${UI}-seg button { box-sizing: border-box; height: 26px; padding: 0 10px; margin: 0; display: inline-flex; align-items: center; border: 0; border-radius: 7px; font: inherit; font-size: 13px; line-height: 1; white-space: nowrap; color: var(--bic-muted, #73726c); background: none; cursor: pointer; }
.${UI}-seg button:hover { color: var(--bic-fg, #141413); }
.${UI}-seg button[aria-pressed="true"] { background: var(--bic-bg, #fff); color: var(--bic-fg, #141413); box-shadow: 0 1px 2px rgba(20,20,19,.1), 0 0 0 .5px rgba(20,20,19,.06); }
/* The Code view: the JSON as sent, a Copy button in its corner */
.${UI}-code { display: grid; gap: .5rem; max-width: 760px; min-width: 0; }
.${UI}-code[hidden] { display: none; }
.${UI}-code-head { display: flex; flex-wrap: wrap; align-items: center; gap: .5rem .75rem; }
.${UI}-code-note { font-size: 13px; color: var(--bic-muted, #73726c); margin: 0; }
.${UI}-code-block { position: relative; min-width: 0; }
.${UI}-code pre { box-sizing: border-box; margin: 0; max-height: 560px; overflow: auto; padding: 14px 16px; border: 1px solid var(--bic-border, #e3e0d5); border-radius: 8px; background: color-mix(in srgb, var(--bic-fg, #141413) 3%, var(--bic-bg, #fff)); color: var(--bic-fg, #141413); font: 400 12.5px/1.6 ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace; white-space: pre; tab-size: 2; }
.${UI}-code pre:focus-visible { outline: 2px solid var(--bic-primary, Highlight); outline-offset: 1px; }
.${UI}-copy { position: absolute; top: 8px; right: 8px; }
.${UI}-caption { font-size: .875em; color: var(--bic-muted, #73726c); margin: -.25rem 0 0; }
.${UI}-subject { font-weight: 600; margin: 0; }
.${UI}-status { font-size: .875em; color: var(--bic-muted, #73726c); margin: 0; }
.${UI}-status[data-level="error"], .${UI}-error { color: #b42318; font-weight: 600; margin: 0; }
.${UI}-details { font-size: .875em; color: var(--bic-muted, #73726c); }
.${UI}-details summary { cursor: pointer; width: max-content; }
.${UI}-details summary:focus-visible { outline: 2px solid var(--bic-primary, Highlight); outline-offset: 2px; }
.${UI}-details > * + * { margin-top: .5rem; }
.${UI}-checks { margin: 0; padding: 0; list-style: none; display: grid; gap: .2rem; }
.${UI}-xlsx { --grid: #e1e1e1; max-width: 100%; border: 1px solid #c8c8c8; border-radius: 4px; background: #fff; color: #1f1f1f; font: 13px/1.3 Aptos, Calibri, "Segoe UI", system-ui, sans-serif; overflow: hidden; }
.${UI}-xlsx-bar { display: flex; align-items: center; gap: 8px; padding: 4px 6px; border-bottom: 1px solid #c8c8c8; background: #f3f3f3; min-width: 0; }
.${UI}-xlsx-name { flex: none; width: 5em; padding: 2px 6px; border: 1px solid #c8c8c8; background: #fff; font-variant-numeric: tabular-nums; }
.${UI}-xlsx-fx { flex: none; font-style: italic; color: #616161; }
.${UI}-xlsx-value { flex: 1; min-width: 0; padding: 2px 6px; border: 1px solid #c8c8c8; background: #fff; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-height: 1.3em; }
.${UI}-xlsx-grid { max-height: 420px; overflow: auto; }
.${UI}-xlsx-grid:focus-visible { outline: 2px solid #107c41; outline-offset: -2px; }
.${UI}-xlsx table { width: max-content; min-width: 0; margin: 0; border-collapse: separate; border-spacing: 0; font-variant-numeric: tabular-nums; }
.${UI}-xlsx td { min-width: 7em; }
.${UI}-xlsx td.${UI}-xlsx-empty { min-width: 5em; }
.${UI}-xlsx th, .${UI}-xlsx td { border-right: 1px solid var(--grid); border-bottom: 1px solid var(--grid); padding: 2px 8px; white-space: nowrap; max-width: 28em; overflow: hidden; text-overflow: ellipsis; text-align: left; height: 20px; box-sizing: border-box; }
.${UI}-xlsx thead th { position: sticky; top: 0; z-index: 2; background: #f3f3f3; color: #616161; font-weight: 400; text-align: center; min-width: 4em; }
.${UI}-xlsx tbody th { position: sticky; left: 0; z-index: 1; background: #f3f3f3; color: #616161; font-weight: 400; text-align: right; width: 3em; min-width: 3em; }
.${UI}-xlsx thead th.${UI}-xlsx-corner { left: 0; z-index: 3; width: 3em; min-width: 3em; }
.${UI}-xlsx td { cursor: cell; }
.${UI}-xlsx td.${UI}-xlsx-label { font-weight: 700; }
.${UI}-xlsx td.${UI}-xlsx-num { text-align: right; }
.${UI}-xlsx td.${UI}-xlsx-more { color: #616161; font-style: italic; }
.${UI}-xlsx td[aria-selected="true"] { outline: 2px solid #107c41; outline-offset: -2px; }
.${UI}-xlsx-tabs { display: flex; overflow-x: auto; overflow-y: hidden; gap: 2px; padding: 0 6px 4px; border-top: 1px solid #c8c8c8; background: #f3f3f3; }
.${UI}-xlsx-tabs button { flex: none; font: inherit; padding: 4px 14px; border: 0; border-bottom: 3px solid transparent; background: transparent; color: #616161; cursor: pointer; margin-top: -1px; }
.${UI}-xlsx-tabs button[aria-selected="true"] { background: #fff; color: #107c41; font-weight: 600; border-bottom-color: #107c41; box-shadow: 0 1px 3px rgba(0,0,0,.12); }
.${UI}-xlsx-tabs button:focus-visible { outline: 2px solid #107c41; outline-offset: -2px; }
.${UI}-messages { margin: 0; padding: 0; list-style: none; display: grid; gap: .35rem; font-size: .875em; }
.${UI}-messages li { padding: .4em .6em; border-radius: 6px; background: color-mix(in srgb, currentColor 5%, transparent); cursor: pointer; }
.${UI}-messages li[data-level="error"] { border-left: 3px solid #b42318; }
.${UI}-messages li[data-level="warning"] { border-left: 3px solid #d99a00; }
.${UI}-frame { display: block; width: 100%; max-width: 640px; height: 900px; border: 1px solid var(--bic-border, #e3e0d5); border-radius: 8px; background: #f1f0ea; }
.${UI}-preview { box-sizing: border-box; height: auto; overflow-x: auto; overflow-y: hidden; }
.${UI}-probe { position: absolute; top: 0; left: 0; width: 0; height: 0; overflow: hidden; visibility: hidden; pointer-events: none; }
.${UI}-tools { display: flex; flex-wrap: wrap; gap: .5rem; align-items: center; }
.${UI}-tools .${UI}-url { font-size: .8em; color: var(--bic-muted, #73726c); overflow-wrap: anywhere; user-select: all; }
/* Preview | Code and Send…, at the top of a tab; Send… for a Host that sends (embedDashboard's send) */
.${UI}-head { display: flex; flex-wrap: wrap; align-items: center; gap: .5rem; min-width: 0; }
.${UI}-send { max-width: min(100%, 32em); }
.${UI}-send span { overflow: hidden; text-overflow: ellipsis; }
.${UI}-send[data-level="ok"] { color: #107c10; border-color: currentColor; }
.${UI}-send[data-level="error"] { color: #b42318; border-color: currentColor; }
.${UI}-send[aria-busy="true"] { cursor: progress; }
.${UI}-send[aria-busy="true"]::before { content: ""; flex: none; width: .9em; height: .9em; border: 2px solid currentColor; border-right-color: transparent; border-radius: 50%; animation: ${UI}-spin .8s linear infinite; }
@keyframes ${UI}-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .${UI}-send[aria-busy="true"]::before { animation-duration: 2.4s; } }

/* ---- the mock-ups: a message as each tool draws it, approximately (hand-written, light theme) ---- */
.${UI}-mock { box-sizing: border-box; width: 100%; max-width: 760px; padding: 20px 16px; border-radius: 8px; border: 1px solid var(--bic-border, #e3e0d5); overflow: hidden; }
.${UI}-mock *, .${UI}-mock *::before { box-sizing: border-box; }
.${UI}-mock [hidden] { display: none !important; }
.${UI}-msg { display: grid; grid-template-columns: auto minmax(0, 1fr); column-gap: 10px; align-items: start; }
.${UI}-avatar { display: block; width: 36px; height: 36px; }
.${UI}-meta { display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px; margin: 0 0 4px; }
.${UI}-name { font-weight: 700; }
.${UI}-time, .${UI}-meta .${UI}-badge { font-weight: 400; }
.${UI}-card { overflow-wrap: anywhere; min-width: 0; }
.${UI}-card img { max-width: 100%; height: auto; display: block; }
.${UI}-card table { border-collapse: collapse; width: 100%; }
.${UI}-card th, .${UI}-card td { text-align: left; vertical-align: top; }
.${UI}-card td.num, .${UI}-card th.num { text-align: right; font-variant-numeric: tabular-nums; }
.${UI}-card figure { margin: 0; }
.${UI}-cols { display: flex; flex-wrap: wrap; }
.${UI}-cols > * { flex: 1 1 0; min-width: 96px; }
.${UI}-good { color: #107c10; } .${UI}-bad { color: #c4314b; }
.${UI}-actions { display: flex; flex-wrap: wrap; gap: 8px; }

/* Teams: the chat pane, a message from the bot, the Adaptive Card with its border, Fluent-like buttons */
.${UI}-mock[data-kind="teams"] { background: #f5f5f5; color: #242424; font: 14px/20px "Segoe UI", -apple-system, BlinkMacSystemFont, Roboto, "Helvetica Neue", sans-serif; }
.${UI}-mock[data-kind="teams"] .${UI}-avatar { width: 32px; height: 32px; border-radius: 50%; }
.${UI}-mock[data-kind="teams"] .${UI}-name { font-weight: 600; font-size: 14px; }
.${UI}-mock[data-kind="teams"] .${UI}-time { font-size: 12px; color: #616161; }
.${UI}-mock[data-kind="teams"] .${UI}-card { max-width: 600px; background: #fff; border: 1px solid #e0e0e0; border-radius: 8px; box-shadow: 0 1px 2px rgba(0,0,0,.14), 0 0 2px rgba(0,0,0,.12); padding: 16px; display: grid; gap: 8px; }
.${UI}-mock[data-kind="teams"] .${UI}-subtle { color: #616161; }
.${UI}-mock[data-kind="teams"] .${UI}-cols { gap: 16px; }
.${UI}-mock[data-kind="teams"] .${UI}-cols > * { display: grid; gap: 2px; align-content: start; }
.${UI}-mock[data-kind="teams"] .${UI}-container { display: grid; gap: 8px; }
.${UI}-mock[data-kind="teams"] .${UI}-separator { border: 0; border-top: 1px solid #e0e0e0; margin: 4px 0; }
.${UI}-mock[data-kind="teams"] table { font-size: 14px; border: 1px solid #e0e0e0; border-radius: 4px; }
.${UI}-mock[data-kind="teams"] th, .${UI}-mock[data-kind="teams"] td { padding: 6px 8px; border: 1px solid #e0e0e0; }
.${UI}-mock[data-kind="teams"] tr.${UI}-accent > * { background: #e8ebfa; font-weight: 600; }
.${UI}-mock[data-kind="teams"] .${UI}-button { display: inline-flex; align-items: center; justify-content: center; min-height: 32px; padding: 5px 12px; border: 1px solid #d1d1d1; border-radius: 4px; background: #fff; color: #242424; font-family: inherit; font-size: 14px; line-height: 20px; font-weight: 600; text-decoration: none; cursor: pointer; }
.${UI}-mock[data-kind="teams"] .${UI}-button:hover { background: #f5f5f5; border-color: #c7c7c7; }
.${UI}-mock[data-kind="teams"] .${UI}-button[aria-pressed="true"] { border-color: #5b5fc7; color: #4f52b2; background: #ebebf8; }
.${UI}-mock[data-kind="teams"] a { color: #5b5fc7; }
.${UI}-mock[data-kind="teams"] .${UI}-chart-title { font-weight: 600; }

/* Slack: a message in a channel, the blocks flat under the name, no card frame */
.${UI}-mock[data-kind="slack"] { background: #fff; color: #1d1c1d; font: 15px/22px Lato, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif; }
.${UI}-mock[data-kind="slack"] .${UI}-avatar { border-radius: 8px; }
.${UI}-mock[data-kind="slack"] .${UI}-name { font-weight: 900; font-size: 15px; }
.${UI}-mock[data-kind="slack"] .${UI}-badge { font-size: 10px; line-height: 14px; font-weight: 700; padding: 0 3px; border-radius: 2px; background: rgba(29,28,29,.13); color: rgba(29,28,29,.7); letter-spacing: .02em; align-self: center; }
.${UI}-mock[data-kind="slack"] .${UI}-time { font-size: 12px; color: #616061; }
.${UI}-mock[data-kind="slack"] .${UI}-card { display: grid; gap: 8px; max-width: 680px; }
.${UI}-mock[data-kind="slack"] .${UI}-header { font-size: 18px; line-height: 26px; font-weight: 900; }
.${UI}-mock[data-kind="slack"] .${UI}-fields { display: grid; grid-template-columns: 1fr 1fr; gap: 4px 16px; }
.${UI}-mock[data-kind="slack"] .${UI}-context { display: flex; flex-wrap: wrap; gap: 8px; font-size: 13px; line-height: 18px; color: #616061; }
.${UI}-mock[data-kind="slack"] .${UI}-divider { border: 0; border-top: 1px solid rgba(29,28,29,.13); margin: 4px 0; width: 100%; }
.${UI}-mock[data-kind="slack"] .${UI}-table { overflow-x: auto; border: 1px solid rgba(29,28,29,.13); border-radius: 8px; }
.${UI}-mock[data-kind="slack"] table { font-size: 14px; }
.${UI}-mock[data-kind="slack"] th, .${UI}-mock[data-kind="slack"] td { padding: 6px 10px; border-bottom: 1px solid rgba(29,28,29,.13); white-space: nowrap; }
.${UI}-mock[data-kind="slack"] tr:last-child > * { border-bottom: 0; }
.${UI}-mock[data-kind="slack"] th { font-weight: 700; background: #f8f8f8; }
.${UI}-mock[data-kind="slack"] .${UI}-chart { border: 1px solid rgba(29,28,29,.13); border-radius: 8px; padding: 12px; display: grid; gap: 8px; }
.${UI}-mock[data-kind="slack"] .${UI}-chart-title { font-weight: 700; }
.${UI}-mock[data-kind="slack"] .${UI}-button { display: inline-flex; align-items: center; height: 28px; padding: 0 12px; border: 1px solid rgba(29,28,29,.3); border-radius: 4px; background: #fff; color: #1d1c1d; font-family: inherit; font-size: 13px; font-weight: 700; text-decoration: none; cursor: pointer; }
.${UI}-mock[data-kind="slack"] .${UI}-button:hover { background: #f8f8f8; box-shadow: 0 1px 3px rgba(0,0,0,.08); }
.${UI}-mock[data-kind="slack"] a { color: #1264a3; text-decoration: none; }

/* Google Chat: a message from an app, a rounded card with its header, sections, "Show more", Material buttons */
.${UI}-mock[data-kind="chat"] { background: #fff; color: #1f1f1f; font: 14px/20px Roboto, -apple-system, BlinkMacSystemFont, "Segoe UI", Arial, sans-serif; }
.${UI}-mock[data-kind="chat"] .${UI}-avatar { width: 32px; height: 32px; border-radius: 50%; }
.${UI}-mock[data-kind="chat"] .${UI}-name { font-weight: 500; font-size: 14px; }
.${UI}-mock[data-kind="chat"] .${UI}-badge { font-size: 11px; line-height: 16px; padding: 0 6px; border-radius: 4px; border: 1px solid #c4c7c5; color: #444746; align-self: center; }
.${UI}-mock[data-kind="chat"] .${UI}-time { font-size: 12px; color: #444746; }
.${UI}-mock[data-kind="chat"] .${UI}-card { max-width: 600px; background: #fff; border: 1px solid #c4c7c5; border-radius: 16px; overflow: hidden; }
.${UI}-mock[data-kind="chat"] .${UI}-card-header { padding: 16px; display: grid; gap: 2px; }
.${UI}-mock[data-kind="chat"] .${UI}-card-title { font-size: 16px; line-height: 24px; font-weight: 500; }
.${UI}-mock[data-kind="chat"] .${UI}-card-subtitle { font-size: 14px; color: #444746; }
.${UI}-mock[data-kind="chat"] .${UI}-section { border-top: 1px solid #e1e3e1; padding: 12px 16px; display: grid; gap: 12px; }
.${UI}-mock[data-kind="chat"] .${UI}-section-title { font-size: 14px; font-weight: 500; color: #1f1f1f; }
.${UI}-mock[data-kind="chat"] .${UI}-label { font-size: 12px; line-height: 16px; color: #444746; }
.${UI}-mock[data-kind="chat"] .${UI}-cols { gap: 16px; }
.${UI}-mock[data-kind="chat"] .${UI}-grid { display: grid; gap: 0; font-size: 13px; border: 1px solid #c4c7c5; border-radius: 4px; overflow: hidden; }
.${UI}-mock[data-kind="chat"] .${UI}-grid > div { padding: 4px 6px; border-bottom: 1px solid #e1e3e1; }
.${UI}-mock[data-kind="chat"] .${UI}-grid > div.${UI}-head { font-weight: 500; background: #f0f4f9; }
.${UI}-mock[data-kind="chat"] .${UI}-divider { border: 0; border-top: 1px solid #e1e3e1; margin: 0; width: 100%; }
.${UI}-mock[data-kind="chat"] .${UI}-button { display: inline-flex; align-items: center; height: 40px; padding: 0 24px; border: 0; border-radius: 20px; background: #0b57d0; color: #fff; font-family: inherit; font-size: 14px; font-weight: 500; text-decoration: none; cursor: pointer; }
.${UI}-mock[data-kind="chat"] .${UI}-more { justify-self: start; display: inline-flex; align-items: center; gap: 4px; padding: 6px 12px 6px 0; border: 0; background: none; color: #0b57d0; font-family: inherit; font-size: 14px; font-weight: 500; cursor: pointer; }
.${UI}-mock[data-kind="chat"] .${UI}-more::after { content: ""; width: 6px; height: 6px; border: solid currentColor; border-width: 0 2px 2px 0; transform: rotate(45deg) translate(-2px, -2px); }
.${UI}-mock[data-kind="chat"] .${UI}-more[aria-expanded="true"]::after { transform: rotate(-135deg) translate(-2px, -2px); }
.${UI}-mock[data-kind="chat"] a { color: #0b57d0; }

@media (max-width: 480px) {
  .${UI}-mock { padding: 12px 8px; border-radius: 0; border-left: 0; border-right: 0; }
  .${UI}-msg { column-gap: 8px; }
  .${UI}-mock .${UI}-avatar { width: 28px; height: 28px; }
  .${UI}-mock[data-kind="teams"] .${UI}-card { padding: 12px; }
  .${UI}-mock[data-kind="slack"] .${UI}-fields { grid-template-columns: 1fr; }
}
.${UI}-sheet { overflow-x: auto; }
.${UI}-sheet table { border-collapse: collapse; font-size: .85em; }
.${UI}-sheet th, .${UI}-sheet td { border: 1px solid var(--bic-border, #e3e0d5); padding: 3px 6px; white-space: nowrap; }
.${UI}-images { display: grid; gap: 1rem; }
.${UI}-images img { max-width: 100%; height: auto; border: 1px solid var(--bic-border, #e3e0d5); }
body.${UI}-open > :not(.${UI}):not(example-bar):not(script):not(style) { display: none !important; }
`;

// The page as the tree of tree.js: the light DOM of the body (the components draw in their shadow roots), each element
// numbered, so that a message can point back to it
export function treeFromDom(body) {
  const nodes = [];
  const read = (element, parent) => {
    const node = { tag: element.localName, attrs: {}, children: [], offset: nodes.length, parent };
    nodes.push(element);
    for (const attribute of element.attributes) {
      node.attrs[attribute.name] = attribute.value;
    }
    for (const child of element.childNodes) {
      if (child.nodeType === 3) {
        node.children.push({ tag: '#text', text: child.data, offset: nodes.length, parent: node });
      }
      else if (child.nodeType === 1 && !child.classList.contains(UI) && !['script', 'style', 'template', 'example-bar'].includes(child.localName)) {
        node.children.push(read(child, node));
      }
    }
    return node;
  };
  const html = body.ownerDocument.documentElement;
  const root = { tag: '#root', attrs: {}, children: [], offset: 0, parent: null };
  const top = { tag: 'html', attrs: { lang: html.lang || 'en' }, children: [], offset: 0, parent: root };
  root.children.push(top);
  const title = body.ownerDocument.title;
  if (title) {
    const head = { tag: 'title', attrs: {}, children: [], offset: 0, parent: top };
    head.children.push({ tag: '#text', text: title, offset: 0, parent: head });
    top.children.push(head);
  }
  top.children.push(read(body, top));
  return { root, nodes };
}

const el = (doc, tag, props = {}, ...children) => {
  const element = doc.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key === 'text') {
      element.textContent = value;
    }
    else if (key === 'class') {
      element.className = value;
    }
    else if (value !== undefined && value !== null && value !== false) {
      element.setAttribute(key, value === true ? '' : value);
    }
  }
  element.append(...children.filter(Boolean));
  return element;
};

// The email cleaned by sanitizeSnapshot in a shadow root of `host`: no script, no event attribute, the styles of the
// page kept out
const cleanEmail = (host, html) => {
  host.attachShadow({ mode: 'open' }).innerHTML = sanitizeSnapshot(html);
  return host;
};

// The email in its sandboxed frame takes the height of its content: no scroll bar inside the email, the page scrolls.
// The frame has no script and an opaque origin, so the page cannot read its height: a copy of the email cleaned by
// sanitizeSnapshot, laid out out of sight at the width of the frame (with the initial styles a frame starts from),
// gives it, measured again when the width of the frame changes (a panel shown, a window resized) and when an image
// or a font of the copy loads. The frame keeps sandbox="": nothing is given to the email.
function fitFrame(doc, frame, html) {
  const copy = cleanEmail(el(doc, 'div', { style: 'all:initial;display:flow-root;visibility:hidden' }), html);
  const probe = el(doc, 'div', { class: `${UI}-probe`, 'aria-hidden': 'true' }, copy);
  const win = doc.defaultView;
  const measure = () => {
    const width = frame.clientWidth;
    if (!width || !probe.isConnected) {
      return;
    }
    copy.style.width = `${width}px`;
    const height = Math.ceil(copy.getBoundingClientRect().height);
    if (height > 0) {
      frame.style.height = `${height}px`;
    }
  };
  for (const image of copy.shadowRoot.querySelectorAll('img')) {
    image.addEventListener('load', measure);
  }
  if (typeof win?.ResizeObserver === 'function') {
    // After the notification, not in it: the height it sets would be one more resize in the same frame
    let width = 0;
    new win.ResizeObserver(() => {
      if (frame.clientWidth !== width) {
        width = frame.clientWidth;
        win.requestAnimationFrame(measure);
      }
    }).observe(frame);
  }
  doc.fonts?.ready?.then(measure);
  return [frame, probe];
}

const kb = (bytes) => `${(bytes / 1024).toFixed(1)} KB`;

// ---- the Excel file as a spreadsheet: a grid per sheet (column letters, row numbers, the header row of the data in
// bold, numbers on the right), the sheet tabs at the bottom, a name box and the value of the cell chosen. Values only:
// the file holds no formula. Every value is written with textContent.

const SHEET_ROWS = 200;  // the rows of a sheet drawn here; the file holds every one
const EMPTY = { columns: 8, rows: 12 };  // a small sheet is drawn with empty cells around it, as a spreadsheet shows it
const letters = (index) => {
  let name = '';
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) {
    name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
  }
  return name;
};

export function spreadsheet(doc, tables, { locale, lang } = {}) {
  const box = el(doc, 'div', { class: `${UI}-xlsx` });
  const nameBox = el(doc, 'span', { class: `${UI}-xlsx-name`, 'aria-label': msg('output.cell', {}, lang), text: 'A1' });
  const value = el(doc, 'output', { class: `${UI}-xlsx-value` });
  box.append(el(doc, 'div', { class: `${UI}-xlsx-bar` }, nameBox, el(doc, 'span', { class: `${UI}-xlsx-fx`, 'aria-hidden': 'true', text: 'fx' }), value));
  const grids = el(doc, 'div', { class: `${UI}-xlsx-grids` });
  const tabs = el(doc, 'div', { class: `${UI}-xlsx-tabs`, role: 'tablist', 'aria-label': msg('output.sheets', {}, lang) });
  box.append(grids, tabs);
  let chosen = null;
  const choose = (cell) => {
    chosen?.removeAttribute('aria-selected');
    chosen = cell;
    if (cell) {
      cell.setAttribute('aria-selected', 'true');
      nameBox.textContent = cell.dataset.ref;
      value.textContent = cell.textContent;
    }
    else {
      nameBox.textContent = 'A1';
      value.textContent = '';
    }
  };
  const panels = tables.map((sheet, index) => {
    const id = `${UI}-sheet-${Math.random().toString(36).slice(2)}-${index}`;
    const table = el(doc, 'table', { role: 'grid', 'aria-label': sheet.name });
    const cell = (text, ref, extra = {}) => el(doc, 'td', { 'data-ref': ref, text, ...extra });
    const width = Math.max(sheet.columns.length, EMPTY.columns);
    const pad = (cells, number) => [...cells, ...Array.from({ length: width - cells.length }, (_, at) => cell('', `${letters(cells.length + at)}${number}`, { class: `${UI}-xlsx-empty` }))];
    const head = el(doc, 'tr', {}, el(doc, 'th', { class: `${UI}-xlsx-corner` }), ...Array.from({ length: width }, (_, at) => el(doc, 'th', { scope: 'col', text: letters(at) })));
    table.append(el(doc, 'thead', {}, head));
    const body = el(doc, 'tbody');
    const line = (number, cells) => body.append(el(doc, 'tr', {}, el(doc, 'th', { scope: 'row', text: String(number) }), ...cells));
    line(1, pad(sheet.columns.map((column, at) => cell(column.label, `${letters(at)}1`, { class: `${UI}-xlsx-label` })), 1));
    sheet.rows.slice(0, SHEET_ROWS).forEach((row, number) => {
      line(number + 2, pad(sheet.columns.map((column, at) => {
        const raw = row[column.key];
        const numeric = typeof raw === 'number';
        return cell(raw === null || raw === undefined ? '' : cellText(raw, column.format, locale), `${letters(at)}${number + 2}`, numeric ? { class: `${UI}-xlsx-num` } : {});
      }), number + 2));
    });
    if (sheet.rows.length > SHEET_ROWS) {
      line(SHEET_ROWS + 2, [cell(msg('output.more_rows', { n: sheet.rows.length - SHEET_ROWS }, lang), `A${SHEET_ROWS + 2}`, { class: `${UI}-xlsx-more`, colspan: Math.max(1, sheet.columns.length) })]);
    }
    for (let number = Math.min(sheet.rows.length, SHEET_ROWS) + (sheet.rows.length > SHEET_ROWS ? 3 : 2); number <= EMPTY.rows; number += 1) {
      line(number, pad([], number));
    }
    table.append(body);
    table.addEventListener('click', (event) => {
      const target = event.target.closest('td[data-ref]');
      if (target) {
        choose(target);
      }
    });
    const panel = el(doc, 'div', { class: `${UI}-xlsx-grid`, role: 'tabpanel', id, tabindex: '0', hidden: index > 0 }, table);
    grids.append(panel);
    const tab = el(doc, 'button', { type: 'button', role: 'tab', 'aria-controls': id, 'aria-selected': String(index === 0), tabindex: index === 0 ? '0' : '-1', text: sheet.name });
    tabs.append(tab);
    return { panel, tab };
  });
  const show = (index, focus = false) => {
    panels.forEach(({ panel, tab }, at) => {
      panel.hidden = at !== index;
      tab.setAttribute('aria-selected', String(at === index));
      tab.tabIndex = at === index ? 0 : -1;
    });
    choose(null);
    if (focus) {
      panels[index].tab.focus();
    }
  };
  panels.forEach(({ tab }, index) => {
    tab.addEventListener('click', () => show(index));
    tab.addEventListener('keydown', (event) => {
      const next = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: panels.length - 1 }[event.key];
      if (next !== undefined) {
        event.preventDefault();
        show((next + panels.length) % panels.length, true);
      }
    });
  });
  return box;
}
const dataUrl = (bytes) => `data:image/png;base64,${base64(bytes)}`;
const textBytes = (text) => new TextEncoder().encode(text);

// ---- mock-ups: each card drawn from its JSON, approximately -------------------------------------------------------
// Hand-written markup and CSS that look like each tool (no library of the vendors, none of their fonts or logos): the
// message of a bot, its avatar a generic icon, its name, the time; then the card. The exact rendering is the tool's.

// Bold, italic and links of a Markdown-like text, as DOM nodes (every character as text)
function inlineNodes(doc, text, { bold, italic, link }) {
  const out = [];
  const pattern = new RegExp(`${link.source}|${bold.source}|${italic.source}`, 'g');
  let last = 0;
  for (const match of text.matchAll(pattern)) {
    out.push(doc.createTextNode(text.slice(last, match.index)));
    const [whole] = match;
    const linkMatch = whole.match(new RegExp(`^${link.source}$`));
    if (linkMatch) {
      const [, first, second] = linkMatch;
      const url = link.urlFirst ? first : second;
      const label = link.urlFirst ? second ?? first : first;
      out.push(/^https:\/\//.test(url) ? el(doc, 'a', { href: url, target: '_blank', rel: 'noopener', text: label }) : doc.createTextNode(label));
    }
    else if (new RegExp(`^${bold.source}$`).test(whole)) {
      out.push(el(doc, 'strong', { text: whole.replace(new RegExp(`^${bold.source}$`), '$1') }));
    }
    else {
      out.push(el(doc, 'em', { text: whole.replace(new RegExp(`^${italic.source}$`), '$1') }));
    }
    last = match.index + whole.length;
  }
  out.push(doc.createTextNode(text.slice(last)));
  return out;
}

const TEAMS_MARKS = { bold: /\*\*([^*]+)\*\*/, italic: /_([^_]+)_/, link: /\[([^\]]+)\]\(([^)\s]+)\)/ };
const SLACK_MARKS = { bold: /\*([^*\n]+)\*/, italic: /_([^_\n]+)_/, link: Object.assign(/<(https:[^|>]+)\|([^>]+)>/, { urlFirst: true }) };

const unTeams = (text) => String(text).replace(/\\([\\*_`[\]#>~|\-+.])/g, '$1');
const unSlack = (text) => String(text).replace(/\u200d/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

async function chartImage(doc, block, draw) {
  try {
    const drawn = await draw(block, { width: 1000, title: false });
    return el(doc, 'img', { src: dataUrl(drawn.bytes), alt: block.alt || block.title || '' });
  }
  catch (error) {
    return el(doc, 'p', { class: `${UI}-label`, text: block.alt || error.message });
  }
}

// A generic avatar: three bars on a slate square (no logo of any tool)
const SVG = 'http://www.w3.org/2000/svg';
function avatar(doc) {
  const svg = doc.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 36 36');
  svg.setAttribute('class', `${UI}-avatar`);
  svg.setAttribute('aria-hidden', 'true');
  const shape = (attrs) => {
    const node = doc.createElementNS(SVG, 'rect');
    for (const [key, value] of Object.entries(attrs)) {
      node.setAttribute(key, value);
    }
    svg.append(node);
  };
  shape({ width: 36, height: 36, fill: '#4b5563' });
  shape({ x: 9, y: 18, width: 4.5, height: 9, rx: 1, fill: '#fff' });
  shape({ x: 15.75, y: 12, width: 4.5, height: 15, rx: 1, fill: '#fff' });
  shape({ x: 22.5, y: 8, width: 4.5, height: 19, rx: 1, fill: '#fff' });
  return svg;
}

// The message of the bot around a card: avatar, name (an "APP" badge in Slack, "App" in Google Chat), time
function messageChrome(doc, kind, card, lang) {
  const time = new Intl.DateTimeFormat(lang, { hour: 'numeric', minute: '2-digit' }).format(new Date());
  const meta = el(doc, 'div', { class: `${UI}-meta` },
    el(doc, 'span', { class: `${UI}-name`, text: msg('output.bot_name', {}, lang) }),
    kind === 'slack' ? el(doc, 'span', { class: `${UI}-badge`, text: 'APP' }) : kind === 'chat' ? el(doc, 'span', { class: `${UI}-badge`, text: 'App' }) : null,
    el(doc, 'span', { class: `${UI}-time`, text: time }));
  return el(doc, 'figure', { class: `${UI}-mock`, 'data-kind': kind, 'aria-label': msg('output.approximate', { channel: CHANNELS[kind] }, lang), style: 'margin:0' },
    el(doc, 'div', { class: `${UI}-msg` }, avatar(doc), el(doc, 'div', {}, meta, card)));
}

// A Teams chart element as a chart block of content.js, to draw it with ECharts
function teamsChartBlock(element) {
  const type = element.type;
  const title = element.title || null;
  const alt = element.fallback?.text || '';
  if (type === 'Chart.Pie' || type === 'Chart.Donut') {
    return { tag: type === 'Chart.Pie' ? 'pie-chart' : 'doughnut-chart', title, alt, categories: element.data.map((item) => item.legend), series: [{ name: title || '', values: element.data.map((item) => item.value) }] };
  }
  if (type === 'Chart.Line' || type === 'Chart.VerticalBar.Grouped') {
    const categories = element.data[0]?.values.map((point) => point.x) || [];
    return { tag: type === 'Chart.Line' ? 'line-chart' : 'bar-chart', stacked: element.stacked ? 'value' : null, title, alt, categories, series: element.data.map((series) => ({ name: series.legend, values: series.values.map((point) => point.y) })) };
  }
  if (type === 'Chart.HorizontalBar.Stacked') {
    const legends = element.data[0]?.data.map((item) => item.legend) || [];
    return { tag: 'bar-chart', horizontal: true, stacked: 'value', title, alt, categories: element.data.map((item) => item.title), series: legends.map((legend, index) => ({ name: legend, values: element.data.map((item) => item.data[index]?.value) })) };
  }
  return { tag: 'bar-chart', horizontal: type === 'Chart.HorizontalBar', title, alt, categories: element.data.map((item) => item.x), series: [{ name: title || '', values: element.data.map((item) => item.y) }] };
}

const TEAMS_SIZES = { Small: '12px', Default: '14px', Medium: '16px', Large: '18px', ExtraLarge: '24px' };
const TEAMS_COLORS = { Good: '#107c10', Attention: '#c4314b', Warning: '#835b00', Accent: '#5b5fc7' };

async function teamsMock(doc, card, draw) {
  const box = el(doc, 'div', { class: `${UI}-card`, 'data-kind': 'teams' });
  const byId = new Map();
  const toggles = [];
  const render = async (items) => {
    const out = [];
    for (const item of items || []) {
      let node = null;
      if (item.type === 'TextBlock') {
        const size = TEAMS_SIZES[item.size] || TEAMS_SIZES.Default;
        const color = TEAMS_COLORS[item.color] || (item.isSubtle ? '#616161' : '');
        node = el(doc, 'div', { style: `font-size:${size};line-height:1.35;${item.weight === 'Bolder' ? 'font-weight:600;' : ''}${color ? `color:${color};` : ''}white-space:pre-line` }, ...inlineNodes(doc, unTeams(item.text), TEAMS_MARKS));
      }
      else if (item.type === 'ColumnSet') {
        node = el(doc, 'div', { class: `${UI}-cols` });
        for (const column of item.columns) {
          node.append(el(doc, 'div', {}, ...await render(column.items)));
        }
      }
      else if (item.type === 'Container') {
        node = item.separator && !item.items?.length ? el(doc, 'hr', { class: `${UI}-separator` }) : el(doc, 'div', { class: `${UI}-container` }, ...await render(item.items));
        if (item.isVisible === false) {
          node.hidden = true;
        }
      }
      else if (item.type === 'Table') {
        const table = el(doc, 'table');
        item.rows.forEach((row, index) => {
          const header = index === 0 && item.firstRowAsHeader;
          const tr = el(doc, 'tr', { class: header || row.style === 'accent' ? `${UI}-accent` : '' });
          for (const cell of row.cells) {
            const text = cell.items?.[0]?.text ?? '';
            tr.append(el(doc, header ? 'th' : 'td', { class: cell.items?.[0]?.horizontalAlignment === 'Right' ? 'num' : '', text: unTeams(text) }));
          }
          table.append(tr);
        });
        node = el(doc, 'div', { style: 'overflow-x:auto' }, table);
      }
      else if (item.type === 'FactSet') {
        node = el(doc, 'div', { style: 'display:grid;grid-template-columns:auto 1fr;gap:4px 12px' }, ...(item.facts || []).flatMap((fact) => [el(doc, 'div', { style: 'font-weight:600', text: unTeams(fact.title) }), el(doc, 'div', { text: unTeams(fact.value) })]));
      }
      else if (item.type === 'ActionSet') {
        node = el(doc, 'div', { class: `${UI}-actions` });
        const group = [];
        for (const action of item.actions) {
          if (action.type === 'Action.OpenUrl' && /^https:\/\//.test(action.url || '')) {
            node.append(el(doc, 'a', { class: `${UI}-button`, href: action.url, target: '_blank', rel: 'noopener', text: action.title }));
            continue;
          }
          const button = el(doc, 'button', { type: 'button', class: `${UI}-button`, text: action.title });
          if (action.type === 'Action.ToggleVisibility') {
            group.push(button);
            button.addEventListener('click', () => {
              for (const target of action.targetElements || []) {
                const shown = byId.get(target.elementId);
                if (shown) {
                  shown.hidden = target.isVisible === false;
                }
              }
              group.forEach((one) => one.setAttribute('aria-pressed', String(one === button)));
            });
          }
          node.append(button);
        }
        toggles.push(group);
      }
      else if (String(item.type).startsWith('Chart.')) {
        node = el(doc, 'figure', {}, item.title ? el(doc, 'div', { class: `${UI}-chart-title`, text: item.title }) : null, await chartImage(doc, teamsChartBlock(item), draw));
      }
      if (node) {
        if (item.id) {
          byId.set(item.id, node);
        }
        out.push(node);
      }
    }
    return out;
  };
  box.append(...await render(card.body));
  // The first button of each group of tabs shows its section: pressed
  for (const group of toggles) {
    group[0]?.setAttribute('aria-pressed', 'true');
    group.slice(1).forEach((one) => one.setAttribute('aria-pressed', 'false'));
  }
  if (card.actions?.length) {
    box.append(el(doc, 'div', { class: `${UI}-actions` }, ...card.actions.filter((action) => /^https:\/\//.test(action.url || '')).map((action) => el(doc, 'a', { class: `${UI}-button`, href: action.url, target: '_blank', rel: 'noopener', text: action.title }))));
  }
  return box;
}

async function slackMock(doc, message, draw) {
  const box = el(doc, 'div', { class: `${UI}-card`, 'data-kind': 'slack' });
  const mrkdwn = (text, props = {}) => el(doc, 'div', { style: 'white-space:pre-line', ...props }, ...inlineNodes(doc, unSlack(text), SLACK_MARKS));
  for (const block of message.blocks) {
    if (block.type === 'header') {
      box.append(el(doc, 'div', { class: `${UI}-header`, text: block.text.text }));
    }
    else if (block.type === 'context') {
      box.append(el(doc, 'div', { class: `${UI}-context` }, ...block.elements.map((one) => mrkdwn(one.text))));
    }
    else if (block.type === 'section') {
      if (block.text) {
        box.append(mrkdwn(block.text.text));
      }
      if (block.fields) {
        box.append(el(doc, 'div', { class: `${UI}-fields` }, ...block.fields.map((field) => mrkdwn(field.text))));
      }
    }
    else if (block.type === 'divider') {
      box.append(el(doc, 'hr', { class: `${UI}-divider` }));
    }
    else if (block.type === 'data_visualization') {
      const chart = block.chart;
      const chartBlock = chart.type === 'pie'
        ? { tag: 'pie-chart', title: block.title, categories: chart.segments.map((one) => one.label), series: [{ name: block.title, values: chart.segments.map((one) => one.value) }] }
        : { tag: { line: 'line-chart', area: 'area-chart' }[chart.type] || 'bar-chart', title: block.title, categories: chart.axis_config.categories, series: chart.series.map((series) => ({ name: series.name, values: series.data.map((point) => point.value) })) };
      box.append(el(doc, 'figure', { class: `${UI}-chart` }, el(doc, 'div', { class: `${UI}-chart-title`, text: block.title }), await chartImage(doc, chartBlock, draw)));
    }
    else if (block.type === 'table') {
      const table = el(doc, 'table');
      block.rows.forEach((row, index) => {
        table.append(el(doc, 'tr', {}, ...row.map((cell, at) => el(doc, index ? 'td' : 'th', { class: block.column_settings?.[at]?.align === 'right' ? 'num' : '', text: cell.text ?? '' }))));
      });
      box.append(el(doc, 'div', { class: `${UI}-table` }, table));
    }
    else if (block.type === 'actions') {
      box.append(el(doc, 'div', { class: `${UI}-actions` }, ...block.elements.filter((button) => /^https:\/\//.test(button.url || '')).map((button) => el(doc, 'a', { class: `${UI}-button`, href: button.url, target: '_blank', rel: 'noopener', text: button.text.text }))));
    }
  }
  return box;
}

// The few tags of a Chat card's text (b, i, a, br, font color), copied into DOM nodes; any other tag is its text
function chatText(doc, html) {
  const parsed = new DOMParser().parseFromString(`<div>${html}</div>`, 'text/html').body.firstChild;
  const copy = (node) => {
    if (node.nodeType === 3) {
      return doc.createTextNode(node.data);
    }
    if (node.nodeType !== 1) {
      return null;
    }
    const children = Array.from(node.childNodes).map(copy).filter(Boolean);
    const tag = node.localName;
    if (tag === 'br') {
      return el(doc, 'br');
    }
    if (tag === 'b' || tag === 'i') {
      return el(doc, tag === 'b' ? 'strong' : 'em', {}, ...children);
    }
    if (tag === 'a' && /^https:\/\//.test(node.getAttribute('href') || '')) {
      return el(doc, 'a', { href: node.getAttribute('href'), target: '_blank', rel: 'noopener' }, ...children);
    }
    if (tag === 'font' && /^#[0-9a-f]{6}$/i.test(node.getAttribute('color') || '')) {
      return el(doc, 'span', { style: `color:${node.getAttribute('color')}` }, ...children);
    }
    const span = el(doc, 'span');
    span.append(...children);
    return span;
  };
  return Array.from(parsed.childNodes).map(copy).filter(Boolean);
}

function chatMock(doc, message, lang = 'en') {
  const card = message.cardsV2[0].card;
  const box = el(doc, 'div', { class: `${UI}-card`, 'data-kind': 'chat' });
  box.append(el(doc, 'div', { class: `${UI}-card-header` },
    el(doc, 'div', { class: `${UI}-card-title`, text: card.header.title }),
    card.header.subtitle ? el(doc, 'div', { class: `${UI}-card-subtitle`, text: card.header.subtitle }) : null));
  const widget = (one) => {
    if (one.textParagraph) {
      return el(doc, 'div', {}, ...chatText(doc, one.textParagraph.text));
    }
    if (one.decoratedText) {
      return el(doc, 'div', {},
        one.decoratedText.topLabel ? el(doc, 'div', { class: `${UI}-label` }, ...chatText(doc, one.decoratedText.topLabel)) : null,
        el(doc, 'div', {}, ...chatText(doc, one.decoratedText.text)),
        one.decoratedText.bottomLabel ? el(doc, 'div', { class: `${UI}-label` }, ...chatText(doc, one.decoratedText.bottomLabel)) : null);
    }
    if (one.columns) {
      return el(doc, 'div', { class: `${UI}-cols` }, ...one.columns.columnItems.map((column) => el(doc, 'div', {}, ...column.widgets.map(widget))));
    }
    if (one.grid) {
      const grid = el(doc, 'div', { class: `${UI}-grid`, style: `grid-template-columns:repeat(${Number(one.grid.columnCount) || 1},minmax(0,1fr))` });
      grid.append(...one.grid.items.map((item, index) => el(doc, 'div', { class: index < one.grid.columnCount ? `${UI}-head` : '', text: item.title })));
      return el(doc, 'div', { style: 'display:grid;gap:6px' }, one.grid.title ? el(doc, 'div', { class: `${UI}-label`, text: one.grid.title }) : null, grid);
    }
    if (one.divider) {
      return el(doc, 'hr', { class: `${UI}-divider` });
    }
    if (one.buttonList) {
      return el(doc, 'div', { class: `${UI}-actions` }, ...one.buttonList.buttons.filter((button) => /^https:\/\//.test(button.onClick?.openLink?.url || '')).map((button) => el(doc, 'a', { class: `${UI}-button`, href: button.onClick.openLink.url, target: '_blank', rel: 'noopener', text: button.text })));
    }
    return null;
  };
  for (const section of card.sections) {
    const part = el(doc, 'div', { class: `${UI}-section` });
    if (section.header) {
      part.append(el(doc, 'div', { class: `${UI}-section-title` }, ...chatText(doc, section.header)));
    }
    const widgets = section.widgets.map(widget).filter(Boolean);
    part.append(...widgets);
    // A collapsible section shows its first widgets, then "Show more"
    const kept = Number(section.uncollapsibleWidgetsCount) || 0;
    if (section.collapsible && widgets.length > kept) {
      const hidden = widgets.slice(kept);
      hidden.forEach((one) => { one.hidden = true; });
      const more = el(doc, 'button', { type: 'button', class: `${UI}-more`, 'aria-expanded': 'false', text: msg('output.show_more', {}, lang) });
      more.addEventListener('click', () => {
        const open = more.getAttribute('aria-expanded') !== 'true';
        hidden.forEach((one) => { one.hidden = !open; });
        more.setAttribute('aria-expanded', String(open));
        more.textContent = msg(open ? 'output.show_less' : 'output.show_more', {}, lang);
      });
      part.append(more);
    }
    box.append(part);
  }
  return box;
}

// What the official tool of each channel takes, as "Copy JSON" copies it: the Adaptive Card (Designer), the blocks of
// the message (Block Kit Builder), the card of the message (Card Builder of Google Chat)
export function cardJson(kind, data) {
  if (kind === 'teams') {
    return data.card;
  }
  if (kind === 'slack') {
    return { blocks: data.payload.blocks };
  }
  return data.payload.cardsV2[0].card;
}

// The official tool, opened with the card where the tool reads it from its address: Block Kit Builder reads the
// message in the fragment of its address (#{"blocks":[...]}, as the links of Slack's own documentation do)
export function officialToolUrl(kind, json, { prefill = true } = {}) {
  if (kind === 'slack' && prefill) {
    const url = `${DESIGNERS.slack}/#${encodeURIComponent(JSON.stringify(json))}`;
    return url.length <= MAX_PREFILL ? url : DESIGNERS.slack;
  }
  return DESIGNERS[kind];
}

// What the Code view of a card shows, in two forms: what the official tool takes (cardJson: the Adaptive Card, the
// blocks, the card of cardsV2), and the whole message a webhook or an API takes (teams.message.json, slack.json,
// chat.json). The first is shown first.
export function codeForms(kind, data) {
  return [
    { id: 'card', label: kind === 'slack' ? 'output.code_blocks' : 'output.code_card', note: `output.code_${kind}_card`, json: cardJson(kind, data) },
    { id: 'message', label: 'output.code_message', note: `output.code_${kind}_message`, json: data.payload },
  ];
}

// Copy a text: the Clipboard API, else a selected textarea and execCommand('copy') (an older browser, a page that is
// not a secure context). false: nothing was copied, and the caller shows the text selected for the keyboard.
async function copyText(doc, text) {
  // A frame whose policy keeps it from the clipboard (a sandboxed dashboard): neither is asked. The API would log an
  // error, and execCommand answers true without writing anything
  const policy = doc.permissionsPolicy || doc.featurePolicy;
  if (policy && !policy.allowsFeature('clipboard-write')) {
    return false;
  }
  try {
    await doc.defaultView.navigator.clipboard.writeText(text);
    return true;
  }
  catch {
    const area = el(doc, 'textarea', { 'aria-hidden': 'true', readonly: true, style: 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0' });
    area.value = text;
    doc.body.append(area);
    area.select();
    let done = false;
    try {
      done = doc.execCommand('copy');
    }
    catch {
      done = false;
    }
    area.remove();
    return done;
  }
}

// ---- the tabs -----------------------------------------------------------------------------------------------------

// The tabs of the outputs (those of readOutputs, in the order of the page), null for the Dashboard. A preview: the
// messages in the order of the page, the Dashboard, the files in the order of the page. Otherwise: the Dashboard,
// then each kind in the order of ORDER.
export function tabOrder(outputs, { preview = false } = {}) {
  if (!preview) {
    return [null, ...[...outputs].sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind))];
  }
  return [...outputs.filter((one) => MESSAGES.includes(one.kind)), null, ...outputs.filter((one) => !MESSAGES.includes(one.kind))];
}

// `preview`: a page that previews its outputs (<meta name="bi-components-outputs" content="preview">, the examples of
// the site and the playground): the messages first, in the order of the page, then the dashboard, then the files;
// the first tab opens. Otherwise the dashboard comes first and opens, the outputs after it.
export function mountOutputs({ document: doc = globalThis.document, dashboard = () => globalThis.dashboard, preview = false } = {}) {
  const lang = doc.documentElement.lang || 'en';
  const embedded = doc.querySelector('meta[name="bi-components"]')?.content === 'embedded';
  const style = el(doc, 'style', { 'data-bic-outputs': '' });
  style.textContent = CSS;
  doc.head.append(style);
  const box = el(doc, 'div', { class: UI });
  const bar = el(doc, 'div', { class: `${UI}-bar`, role: 'tablist', 'aria-label': msg('output.outputs', {}, lang) });
  box.append(bar);
  // At the top of the page, after the bar of an example of the site (docs/examples/example-bar.js) when there is one
  const intro = Array.from(doc.body.children).find((child) => child.localName === 'example-bar');
  if (intro) {
    intro.after(box);
  }
  else {
    doc.body.prepend(box);
  }
  let tabs = [];
  let home = 0;  // the index of the Dashboard tab
  let state = null;  // { tree, nodes, plan, answers, result } of the default selection

  const draw = async (block, options) => {
    const echarts = await globalThis.BIComponents.echarts();
    return chartPng(block, { ...options, platform: browserPlatform(echarts) });
  };

  // The answers of the default selection, asked of the page's engine once
  async function answer() {
    if (state) {
      return state;
    }
    const { root, nodes } = treeFromDom(doc.body);
    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    const today = todayIn(timezone);
    const plan = planOutputs(root, { today, timezone });
    const answers = {};
    const errors = {};
    const engine = dashboard();
    await Promise.all(plan.queries.map(async (query) => {
      try {
        const result = await engine.query(query.spec);
        answers[query.key] = { rows: result?.rows || [], meta: result?.meta || {} };
      }
      catch (error) {
        errors[query.key] = { message: String(error?.message || error) };
      }
    }));
    const file = { version: 1, computed_at: new Date().toISOString(), as_of: today, answers, errors };
    const result = await renderOutputs(root, file, { today, timezone, allowErrors: true, png: draw });
    // The period of the default selection, as the outputs write it ("November 2026"), for the line under a preview
    const range = plan.selection.find((item) => item.kind === 'period')?.range;
    state = { root, nodes, result, timezone, period: range ? shortPeriod(range, lang) : '' };
    return state;
  }

  const save = async (name, type, bytes, sandboxContent) => {
    const engine = dashboard();
    if (embedded) {
      await engine.download?.({ name, type, content: sandboxContent() });
    }
    else {
      await saveFile({ name, type, content: bytes }, doc);
    }
  };

  function panelFor(output) {
    const panel = el(doc, 'div', { class: `${UI}-panel`, role: 'tabpanel', hidden: true });
    let filled = false;
    panel.fill = async () => {
      if (filled) {
        return;
      }
      filled = true;
      panel.append(el(doc, 'p', { class: `${UI}-note`, text: `${msg('output.rendering', {}, lang)}…` }));
      try {
        const { result, nodes, period } = await answer();
        panel.replaceChildren(...await panelContent(output, result, nodes, period));
      }
      catch (error) {
        panel.replaceChildren(el(doc, 'p', { class: `${UI}-note`, text: error.message }));
      }
    };
    return panel;
  }

  // "Send…", for a Host that sends (embedDashboard's `send`): the output as rendered goes to the Host, for the click,
  // and the Host decides what to do with it (a dialog of its own, its destinations, its server). What it answers,
  // { ok, message }, is shown on the button for a few seconds. `output()`: what is sent, { kind, name, message } for a
  // card (the JSON the channel takes), { kind, name, subject, files } for the files.
  function sendButton(kind, output) {
    const label = msg('output.send_dots', {}, lang);
    const text = el(doc, 'span', { text: label });
    const button = el(doc, 'button', { type: 'button', class: `${UI}-send`, 'data-action': 'send', 'data-kind': kind }, text);
    let reset = null;
    const show = (said, level) => {
      text.textContent = said;
      button.title = level ? said : '';
      if (level) {
        button.dataset.level = level;
      }
      else {
        delete button.dataset.level;
      }
    };
    button.addEventListener('click', async () => {
      if (button.getAttribute('aria-busy') === 'true') {
        return;
      }
      clearTimeout(reset);
      button.setAttribute('aria-busy', 'true');
      show(`${msg('output.sending', {}, lang)}…`, '');
      // Sent from the click: the Host calls its `send` only for it
      const answer = await dashboard().sendOutput(output());
      button.removeAttribute('aria-busy');
      if (typeof answer?.ok !== 'boolean') {
        show(label, '');  // the Host said nothing (it showed its own answer, or the viewer cancelled)
        return;
      }
      const said = answer.message || msg(answer.ok ? 'output.sent' : 'output.not_sent', {}, lang);
      show(`${answer.ok ? '✓' : '✕'} ${said}`, answer.ok ? 'ok' : 'error');
      reset = setTimeout(() => show(label, ''), 5000);
    });
    return button;
  }

  // A segmented control (Preview | Code, Card | Message): one button pressed, `choose(id)` on a click
  function segmented(choices, choose, label) {
    const box = el(doc, 'div', { class: `${UI}-seg`, role: 'group', 'aria-label': label });
    const buttons = choices.map(([id, text], index) => {
      const button = el(doc, 'button', { type: 'button', 'data-view': id, 'aria-pressed': String(index === 0), text });
      button.addEventListener('click', () => {
        buttons.forEach((one) => one.setAttribute('aria-pressed', String(one === button)));
        choose(id);
      });
      return button;
    });
    box.append(...buttons);
    return box;
  }

  // The Code view of a card: the JSON as sent, pretty-printed, a Copy button in the corner (the Host copies in a
  // sandboxed frame, as the frame may not write the clipboard; else the text is selected for Ctrl+C), and the form
  // shown (Card | Message) with one line that says what it is for
  function codeView(kind, data) {
    const forms = codeForms(kind, data);
    const pre = el(doc, 'pre', { tabindex: '0', 'data-kind': kind });
    const note = el(doc, 'p', { class: `${UI}-code-note` });
    const copy = el(doc, 'button', { type: 'button', class: `${UI}-copy`, 'data-action': 'copy-code', text: msg('output.copy', {}, lang) });
    let reset = null;
    const show = (id) => {
      const form = forms.find((one) => one.id === id);
      pre.textContent = `${JSON.stringify(form.json, null, 2)}\n`;
      pre.dataset.form = id;
      note.textContent = msg(form.note, {}, lang);
      clearTimeout(reset);
      copy.textContent = msg('output.copy', {}, lang);
    };
    copy.addEventListener('click', async () => {
      const text = pre.textContent;
      const engine = dashboard();
      const copied = (embedded && typeof engine?.copy === 'function' && await engine.copy(text)) || await copyText(doc, text);
      clearTimeout(reset);
      if (copied) {
        copy.textContent = msg('output.copied_short', {}, lang);
        reset = setTimeout(() => { copy.textContent = msg('output.copy', {}, lang); }, 2500);
        return;
      }
      // Nothing could write the clipboard: the JSON selected, for the keyboard
      const range = doc.createRange();
      range.selectNodeContents(pre);
      const selection = doc.defaultView.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      pre.focus({ preventScroll: true });
      copy.textContent = msg('output.copy_keys', {}, lang);
    });
    const head = el(doc, 'div', { class: `${UI}-code-head` },
      segmented(forms.map((form) => [form.id, msg(form.label, {}, lang)]), show, msg('output.code_form', {}, lang)), note);
    show(forms[0].id);
    return el(doc, 'div', { class: `${UI}-code`, 'data-kind': kind, hidden: true }, head, el(doc, 'div', { class: `${UI}-code-block` }, pre, copy));
  }

  // Under a card: the official tool of the channel, where the exact rendering is. In a sandboxed frame the frame opens
  // nothing itself: the Host opens the address if its `links` allow it, else the address is shown.
  function toolsFor(row, kind, card) {
    row.classList.add(`${UI}-tools`);
    const engine = dashboard();
    const label = msg('output.open_in', { tool: TOOLS[kind] }, lang);
    if (!embedded) {
      row.append(el(doc, 'a', { href: officialToolUrl(kind, card), target: '_blank', rel: 'noopener', 'data-action': 'official-tool', text: `${label} ↗` }));
    }
    else if (typeof engine?.open === 'function') {
      // The Host checks each address (embedDashboard's `links`); a long one would be refused: the tool, empty
      const open = el(doc, 'button', { type: 'button', 'data-action': 'official-tool', text: `${label} ↗` });
      open.addEventListener('click', () => engine.open(officialToolUrl(kind, card, { prefill: false })));
      row.append(open);
    }
    else {
      row.append(el(doc, 'span', { class: `${UI}-url`, 'data-action': 'official-tool', text: `${label}: ${DESIGNERS[kind]}` }));
    }
  }

  // A tab of an output, the same for each: the preview first; under it, one line that says what it shows (approximate
  // or as sent, the period, the default selection); one row of actions (Copy JSON, the official tool, the files); a
  // status line (the checks, the size), the errors under it, and the details (warnings, each check) folded
  async function panelContent(output, result, nodes, period) {
    const report = result.report.outputs.find((one) => one.name === output.name);
    const data = result.results[output.name];
    const files = result.files.filter((file) => report?.files.includes(file.name));
    const previews = [];
    let what = '';  // the file of the preview, said in the line under it
    const row = el(doc, 'div', { class: `${UI}-row`, 'data-kind': output.kind });
    const downloads = { append: (...items) => row.append(...items.filter(Boolean)) };
    const button = (label, action) => {
      const one = el(doc, 'button', { type: 'button', text: label });
      one.addEventListener('click', () => action(one));
      return one;
    };
    // In a frame, a Host that takes no file (embedDashboard without `downloads`) gets no download button
    const canSave = !embedded || typeof dashboard()?.download === 'function';
    // Send…, at the top of the tab, next to Preview | Code: only in a frame whose Host sends (embedDashboard's `send`)
    const canSend = embedded && typeof dashboard()?.sendOutput === 'function';
    let sending = null;  // () => the output to send
    const saveButton = (label, action) => (canSave ? button(label, action) : null);
    if (report.ok && data) {
      if (['teams', 'slack', 'chat'].includes(output.kind)) {
        // Preview | Code at the top, the card under it; the JSON in Code (to copy: no file to download)
        const card = output.kind === 'teams' ? await teamsMock(doc, data.card, draw) : output.kind === 'slack' ? await slackMock(doc, data.payload, draw) : chatMock(doc, data.payload, lang);
        const mock = messageChrome(doc, output.kind, card, lang);
        const code = codeView(output.kind, data);
        const views = segmented([['preview', msg('output.view_preview', {}, lang)], ['code', msg('output.view_code', {}, lang)]], (id) => {
          mock.hidden = id !== 'preview';
          code.hidden = id !== 'code';
        }, msg('output.view', {}, lang));
        views.classList.add(`${UI}-views`);
        previews.push(views, mock, code);
        sending = () => ({ kind: output.kind, name: output.name, message: JSON.stringify(data.payload) });
        toolsFor(row, output.kind, cardJson(output.kind, data));
      }
      else if (output.kind === 'email') {
        const eml = files.find((file) => file.name === 'email.eml');
        const emailJson = () => JSON.stringify({
          subject: data.subject,
          html: data.html,
          text: data.text,
          lang,
          images: data.images.map((image) => ({ contentId: image.contentId, filename: image.filename, content: dataUrl(image.bytes) })),
          attachments: data.attachments.map((file) => (file.type === XLSX ? { filename: file.filename, type: XLSX, content: JSON.stringify({ sheets: file.tables }) } : { filename: file.filename, type: PNG, content: dataUrl(file.bytes) })),
        });
        sending = () => ({ kind: 'email', name: output.name, subject: data.subject, files: [{ name: 'email.eml', type: EML, content: emailJson() }] });
        downloads.append(
          saveButton(`${msg('output.download', {}, lang)} email.eml`, () => save('email.eml', EML, eml.bytes, emailJson)),
          ...(!embedded ? [saveButton(`${msg('output.download', {}, lang)} email.html`, () => save('email.html', 'text/html', textBytes(data.html), () => data.html))] : []),
        );
        // The email as sent, its images in place of their cid:
        let html = data.html;
        for (const image of data.images) {
          html = html.split(`cid:${image.contentId}`).join(dataUrl(image.bytes));
        }
        previews.push(el(doc, 'p', { class: `${UI}-subject`, text: `${data.subject}${data.attachments.length ? ` · ${data.attachments.map((file) => file.filename).join(', ')}` : ''}` }));
        if (embedded) {
          // As high as the email: the page scrolls, not the preview
          previews.push(cleanEmail(el(doc, 'div', { class: `${UI}-frame ${UI}-preview`, role: 'document', 'aria-label': data.subject }), html));
        }
        else {
          previews.push(...fitFrame(doc, el(doc, 'iframe', { class: `${UI}-frame`, sandbox: '', srcdoc: html, title: data.subject }), html));
        }
      }
      else if (output.kind === 'xlsx') {
        const file = files.find((one) => one.type === XLSX);
        downloads.append(saveButton(`${msg('output.download', {}, lang)} ${file.name}`, () => save(file.name, XLSX, file.bytes, () => JSON.stringify({ sheets: data.tables }))));
        sending = () => ({ kind: 'xlsx', name: output.name, files: [{ name: file.name, type: XLSX, content: JSON.stringify({ sheets: data.tables }) }] });
        previews.push(spreadsheet(doc, data.tables, { locale: doc.documentElement.lang || lang, lang }));
        what = `${file.name} · ${msg(data.tables.length === 1 ? 'output.sheets_count_one' : 'output.sheets_count', { n: data.tables.length }, lang)} · ${msg('output.rows_count', { n: data.tables.reduce((sum, sheet) => sum + sheet.rows.length, 0) }, lang)}`;
      }
      else if (output.kind === 'png') {
        const images = el(doc, 'div', { class: `${UI}-images` });
        for (const image of data.images) {
          downloads.append(saveButton(`${msg('output.download', {}, lang)} ${image.filename}`, () => save(image.filename, PNG, image.bytes, () => dataUrl(image.bytes))));
          images.append(el(doc, 'figure', { style: 'margin:0' }, el(doc, 'img', { src: dataUrl(image.bytes), alt: image.alt, width: image.width / 2 }), el(doc, 'figcaption', { class: `${UI}-note`, text: image.alt })));
        }
        previews.push(images);
        sending = () => ({ kind: 'png', name: output.name, files: data.images.map((image) => ({ name: image.filename, type: PNG, content: dataUrl(image.bytes) })) });
      }
      if (canSend && sending) {
        // A card: Send… next to Preview | Code; the files: Send… alone, at the top
        const views = previews[0]?.classList?.contains(`${UI}-views`) ? previews.shift() : null;
        previews.unshift(el(doc, 'div', { class: `${UI}-head` }, ...(views ? [views] : []), sendButton(output.kind, sending)));
      }
    }
    const out = [...previews];
    if (!report.ok || !data) {
      out.push(el(doc, 'p', { class: `${UI}-error`, role: 'alert', text: msg('output.not_rendered', {}, lang) }));
    }
    // What the preview is: approximate (a card drawn here), as sent (the email), or the file; for which period
    const shows = ['teams', 'slack', 'chat'].includes(output.kind) ? 'output.approximate_short' : output.kind === 'email' ? 'output.as_sent' : 'output.preview';
    const selection = period ? msg('output.period_default', { period }, lang) : msg('output.default_only', {}, lang);
    out.push(el(doc, 'p', { class: `${UI}-caption`, text: [msg(shows, {}, lang), what, selection].filter(Boolean).join(' · ') }));
    if (row.childNodes.length) {
      out.push(row);
    }
    out.push(...statusOf(report, nodes));
    return out;
  }

  // "✓ 6 checks · 3.0 KB of 28.0 KB", "⚠ 2 warnings", "✕ 1 refused"; the errors under it, always shown; the
  // warnings and each check in "Details", open when something is refused
  function statusOf(report, nodes) {
    const count = (key, n) => msg(n === 1 ? `${key}_one` : key, { n }, lang);
    const verdicts = (level) => report.verdicts.filter((verdict) => verdict.level === level).length;
    const errors = report.messages.filter((one) => one.level === 'error');
    const warnings = report.messages.filter((one) => one.level !== 'error');
    const refused = verdicts('refused');
    const simplified = verdicts('simplified');
    const failed = refused > 0 || errors.length > 0;
    const parts = [count('output.checks', report.verdicts.length)];
    if (simplified) {
      parts.push(count('output.simplified', simplified));
    }
    if (refused) {
      parts.push(count('output.refused', refused));
    }
    if (warnings.length) {
      parts.push(count('output.warnings', warnings.length));
    }
    if (errors.length) {
      parts.push(count('output.errors', errors.length));
    }
    if (report.size) {
      parts.push(report.limit ? msg('output.size', { size: kb(report.size), limit: kb(report.limit) }, lang) : kb(report.size));
    }
    const icon = failed ? '✕' : warnings.length || simplified ? '⚠' : '✓';
    const status = el(doc, 'p', { class: `${UI}-status`, 'data-level': failed ? 'error' : warnings.length || simplified ? 'warning' : 'pass', text: `${icon} ${parts.join(' · ')}` });
    const item = (one) => {
      const line = el(doc, 'li', { 'data-level': one.level, text: `${one.level === 'error' ? '✕' : '⚠'} ${one.message}` });
      // A click shows the component in the dashboard
      line.addEventListener('click', () => {
        const target = one.offset !== undefined ? nodes[one.offset] : null;
        if (target) {
          select(home);
          target.scrollIntoView({ block: 'center' });
        }
      });
      return line;
    };
    const out = [status];
    if (errors.length) {
      out.push(el(doc, 'ul', { class: `${UI}-messages ${UI}-errors` }, ...errors.map(item)));
    }
    if (warnings.length || report.verdicts.length) {
      const details = el(doc, 'details', { class: `${UI}-details` }, el(doc, 'summary', { text: msg('output.details', {}, lang) }));
      details.open = failed;
      if (warnings.length) {
        details.append(el(doc, 'ul', { class: `${UI}-messages` }, ...warnings.map(item)));
      }
      const mark = { pass: '✓', simplified: '⚠', refused: '✕' };
      details.append(el(doc, 'ul', { class: `${UI}-checks` }, ...report.verdicts.map((verdict) => el(doc, 'li', {
        'data-level': verdict.level,
        text: `${mark[verdict.level] || '·'} ${verdict.component || `<${verdict.tag}>`}: ${msg(`output.verdict_${verdict.level}`, {}, lang)}${verdict.reason ? ` (${verdict.reason})` : ''}`,
      }))));
      out.push(details);
    }
    return out;
  }

  function select(index) {
    tabs.forEach((tab, at) => {
      tab.button.setAttribute('aria-selected', String(at === index));
      tab.button.tabIndex = at === index ? 0 : -1;
      if (tab.panel) {
        tab.panel.hidden = at !== index;
      }
    });
    doc.body.classList.toggle(`${UI}-open`, index !== home);
    if (index !== home) {
      tabs[index].panel.fill();
    }
  }

  function build() {
    const outputs = readOutputs(treeFromDom(doc.body).root);
    const several = (kind) => outputs.filter((one) => one.kind === kind).length > 1;
    for (const tab of tabs) {
      tab.panel?.remove();
    }
    bar.replaceChildren();
    tabs = tabOrder(outputs, { preview }).map((output) => (output
      ? { output, button: el(doc, 'button', { type: 'button', role: 'tab', text: several(output.kind) && output.id ? `${KIND_LABELS[output.kind]} · ${output.id}` : KIND_LABELS[output.kind] }), panel: panelFor(output) }
      : { button: el(doc, 'button', { type: 'button', role: 'tab', text: KIND_LABELS.dashboard }), panel: null }));
    home = tabs.findIndex((tab) => !tab.output);
    tabs.forEach((tab, index) => {
      bar.append(tab.button);
      if (tab.panel) {
        box.append(tab.panel);
      }
      tab.button.addEventListener('click', () => select(index));
      tab.button.addEventListener('keydown', (event) => {
        const next = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: tabs.length - 1 }[event.key];
        if (next !== undefined) {
          event.preventDefault();
          const at = (next + tabs.length) % tabs.length;
          select(at);
          tabs[at].button.focus();
        }
      });
    });
    select(0);
  }

  build();
  return {
    refresh() {
      state = null;
      build();
    },
    unmount() {
      box.remove();
      style.remove();
      doc.body.classList.remove(`${UI}-open`);
    },
  };
}
