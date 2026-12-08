// Historical name of the period control.
// <date-range-picker> is now <period-filter> (see filters.js), plugged on `window.dashboard.filters.setDateRange`.
import { PeriodFilter } from './filters.js';

customElements.define('date-range-picker', class extends PeriodFilter {});
