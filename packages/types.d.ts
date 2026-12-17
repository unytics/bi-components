// Types shared by the React and Vue wrappers (bi-components/react, bi-components/vue): the dashboard of a page,
// its state and events, and the options of embedDashboard. No framework here.

/** An object, or a function of the dashboard called for each request: () => ({ authorization: `Bearer ${token}` }) */
export type RequestHeaders = Record<string, string> | ((dashboard: BIDashboard) => Record<string, string>);

/** What a Host gets: the selection of the viewer, the variables and the theme */
export interface DashboardState {
  filters: Record<string, unknown>;
  dateRange: [string, string] | null;
  options: Record<string, unknown>;
  variables: Record<string, unknown>;
  theme: { mode?: 'light' | 'dark'; palette?: string[] };
}

/** The contract number of this version of the library: every query and every answer says it */
export type Contract = 2;

/** A query (schema/query-spec.schema.json): window.dashboard.query adds the contract to the one a script writes */
export type BIQuery = { contract?: Contract; mode?: 'semantic' | 'table' | 'named' | 'capabilities'; [field: string]: unknown };

/** A column of an answer (schema/answer.schema.json#/$defs/column), in the order to display. The periods of a time
 * series are in the column `date`; the previous value and the variation of a measure say which one with `role` and
 * `of`, whatever their name. A `variation` column is shown as it is, never recomputed from the previous value. */
export interface Column {
  name: string;
  label?: string;
  format?: string;
  /** On a measure: ratio (default, "+6.7 %") or absolute ("+2.0 pts" for a pct, "+3" for a count) */
  variation?: 'ratio' | 'absolute';
  /** previous and variation with `of`; measure and dimension only in the answer to a query of mode named */
  role?: 'previous' | 'variation' | 'measure' | 'dimension';
  of?: string;
  /** This dimension was cut into bins of this width (bins of the query) */
  bin_width?: number;
}

/** An answer (schema/answer.schema.json): its columns, its rows keyed by their names, and meta about the whole answer
 * (sql, certified, view, computed_at), said in the contract of the library */
export interface BIAnswer {
  contract: Contract;
  columns: Column[];
  rows: Record<string, unknown>[];
  meta?: Record<string, unknown>;
}

/** The answer to { contract: 2, mode: 'capabilities' }: the contract at its top, not inside capabilities */
export interface BICapabilitiesAnswer {
  contract: Contract;
  capabilities: { modes: ('semantic' | 'table' | 'named')[]; [field: string]: unknown };
}

/** window.dashboard: see the JavaScript API */
export interface BIDashboard {
  query(spec: BIQuery | string, options?: Record<string, unknown>): Promise<BIAnswer>;
  /** The displayed name of a column of an answer: its label, else its name */
  labelOf(answer: BIAnswer, column: string): string;
  /** The format of a column of an answer (the format of its measure for a previous value), or null */
  formatOf(answer: BIAnswer, column: string): string | null;
  filters: {
    get(dimension: string): unknown;
    getAll(): Record<string, unknown>;
    set(dimension: string, value: unknown): void;
    clear(): void;
    getDateRange(): [string, string] | null;
    setDateRange(range: [string, string] | null): void;
    getOptions(): Record<string, unknown>;
    setOption(key: string, value: unknown): void;
  };
  readonly variables: Record<string, unknown>;
  readonly theme: DashboardState['theme'];
  subscribe(callback: (change: { type: string }) => void): () => void;
  sync(state: Partial<DashboardState>): void;
}

/** An event of observability: query, query_refused, first_figure... */
export interface BIEvent {
  type: string;
  time: string;
  dashboard: string | null;
  [field: string]: unknown;
}

/** The dashboard embedDashboard returns */
export interface EmbeddedDashboard {
  iframe: HTMLIFrameElement;
  readonly state: DashboardState;
  setState(partial: Partial<DashboardState>): void;
  configure(rules: Record<string, unknown>): void;
  load(html: string, state?: Partial<DashboardState>): void;
  print(): Promise<void>;
  emit(type: string, fields?: Record<string, unknown>): void;
  destroy(): void;
}

/** The options of embedDashboard, as props */
export interface SandboxOptions {
  html?: string;
  /** Gets each checked query (with its contract) and returns { columns, rows, meta } (columnsFor(spec) gives the
   * columns of a query), or the answer of an engine of contract 2 */
  resolveQuery: (spec: BIQuery) => unknown;
  /** The address of bi-components.js the frame loads */
  components?: string;
  /** Stylesheets (.css: the theme file) and classic scripts (.js) of every frame */
  resources?: string[];
  /** layout.css next to bi-components.js lays out the dashboard (rows, cards): true by default; false for your own CSS */
  layout?: boolean;
  css?: string;
  theme?: 'light' | 'dark';
  lang?: string;
  title?: string;
  base?: string;
  state?: Partial<DashboardState>;
  valuesMeasure?: string;
  comparisons?: Record<string, unknown>;
  maxLimit?: number;
  sanitizeParams?: (params: Record<string, unknown>) => Record<string, unknown>;
  maxPendingQueries?: number;
  downloads?: boolean | ((file: { name: string; type: string; content: string }) => unknown);
  print?: boolean;
  autoHeight?: boolean | number;
  links?: string[] | ((url: string) => boolean);
  dashboardId?: string;
  now?: () => number;
  onReady?: (dashboard: EmbeddedDashboard) => void;
  onStateChange?: (state: DashboardState) => void;
  onRuntimeError?: (error: { type: string; message: string; line?: number; stack?: string }) => void;
  onLog?: (entry: { direction: 'in' | 'out'; message: unknown }) => void;
  onEvent?: (event: BIEvent) => void;
}

