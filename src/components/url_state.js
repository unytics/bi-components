// <url-state></url-state>: the selection of the page (filters, period, options, view) lives in its address, so a
// view can be shared as a link and survives a reload.
//
//   /dashboard?f.region=North&from=2026-01-01&to=2026-03-31
//
// - prefix="sales": `sales.f.region=North`, for several dashboards in one page.
// - mode="hash": the fragment (#f.region=North) instead of the query string, for a site whose server
//   refuses parameters it does not know.
//
// It renders nothing. In a sandboxed frame it is not defined (the frame cannot read or write the address of
// the page): the Host uses readUrlState and writeUrlState of ../url_state.js.
import { applyAddress } from '../dashboard.js';
import { readUrlState, writeUrlState } from '../url_state.js';

const WRITTEN = ['filters', 'dateRange', 'options', 'view'];

class UrlState extends HTMLElement {

  connectedCallback() {
    // The dashboard already has the address: installDashboard (../dashboard.js) reads it when the page has this
    // element, before the filters apply their defaults and the components ask anything. This element writes
    // the address when the selection changes. Added to a page whose dashboard is already there (by a script,
    // a framework), it lays the address over the selection at once.
    this.bind = () => this.follow(window.dashboard);
    document.addEventListener('dashboard-ready', this.bind);
    this.bind();
  }

  disconnectedCallback() {
    document.removeEventListener('dashboard-ready', this.bind);
    this.unsubscribe?.();
    this.dashboard = undefined;
  }

  // (read the same way by installDashboard, before this element may be defined)
  get settings() {
    return { prefix: this.getAttribute('prefix') || '', mode: this.getAttribute('mode') || undefined };
  }

  follow(dashboard) {
    // (an element with id="dashboard" also shows up as window.dashboard)
    if (typeof dashboard?.query !== 'function' || dashboard === this.dashboard) {
      return;
    }
    this.dashboard = dashboard;
    // Nothing changes when installDashboard has applied it already
    applyAddress(dashboard, readUrlState(this.settings));
    this.unsubscribe?.();
    this.unsubscribe = dashboard.subscribe((change) => {
      if (WRITTEN.includes(change.type)) {
        this.write();
      }
    });
  }

  // Once for the changes made together (a "reset" button clears the filters, then the period)
  write() {
    if (this.writing) {
      return;
    }
    this.writing = true;
    queueMicrotask(() => {
      this.writing = false;
      const { dashboard } = this;
      if (!dashboard || dashboard !== window.dashboard) {
        return;
      }
      writeUrlState({
        filters: dashboard.filters.getAll(),
        dateRange: dashboard.filters.getDateRange(),
        options: dashboard.filters.getOptions(),
        view: dashboard.filters.getView(),
      }, this.settings);
    });
  }

}

customElements.define('url-state', UrlState);

export { UrlState };
