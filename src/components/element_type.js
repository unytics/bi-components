// PROTOTYPE (branch claude/proto-two-types): the element of a definition of the short shape, type element, that draws
// with a library building its own DOM (Leaflet, d3): mount(el, ctx) once, update(el, data, ctx) with each answer,
// unmount(el) when the element leaves the page. No class to extend: the library asks the query of the definition,
// shows its states, downloads and prints it, as for any component. Without update, render(data, ctx) is laid over
// what mount built (morph), as for an element without mount.
//
// ctx: the one of render (src/definition_types.js) and select(value, event) (a click filters the page on a value of
// by, Ctrl / Cmd + click keeps only it), stateOf(value) ({ checked, excluded }), attr(name).
import { answerData, smallContext } from '../definition_types.js';
import { morph } from './compose_element.js';

export function mountElement(Component, definition) {
  const own = definition.mount;
  return class DefinedElement extends Component {

    get css() {
      return own.css || '';
    }

    async generate_html(answer, spec) {
      const raw = this.context(answer, spec);
      const data = answerData(definition.manifest, answer, raw);
      const ctx = {
        ...smallContext(raw, data.measure),
        attrs: data.attrs,
        select: (value, event) => this.select(value, event),
        stateOf: (value) => this.stateOf(value),
      };
      if (own.mount && !this.mounting) {
        this.mounting = Promise.resolve(own.mount(this.contentElement, ctx));
      }
      await this.mounting;
      if (own.update) {
        await own.update(this.contentElement, data, ctx);
      }
      else {
        const html = own.render(data, ctx);
        if (typeof html === 'string') {
          morph(this.contentElement, html);
        }
        else {
          this.contentElement.replaceChildren(html);
        }
      }
    }

    disconnectedCallback() {
      super.disconnectedCallback();
      const mounting = this.mounting;
      if (mounting) {
        this.mounting = null;
        const element = this.contentElement;
        mounting.then(() => own.unmount?.(element)).finally(() => element.replaceChildren());
      }
    }

  };
}
