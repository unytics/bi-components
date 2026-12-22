// Types of bi-components/vue (index.js). The attributes of each tag come from packages/attributes.d.ts,
// written from the manifest by `npm run build`. Attributes may also be written as in HTML (breakdown-by).
import type { DefineComponent } from 'vue';
import type * as A from '../attributes';
import type { BIDashboard, BIEvent, DashboardState, EmbeddedDashboard, RequestHeaders, SandboxOptions } from '../types';

export type * from '../attributes';
export type * from '../types';

/** A wrapper: the attributes of the tag, in camelCase or as in HTML */
export type Tag<Attributes> = DefineComponent<Attributes>;

export declare const BarChart: Tag<A.BarChartAttributes>;
export declare const LineChart: Tag<A.LineChartAttributes>;
export declare const AreaChart: Tag<A.AreaChartAttributes>;
export declare const PieChart: Tag<A.PieChartAttributes>;
export declare const DoughnutChart: Tag<A.DoughnutChartAttributes>;
export declare const ScatterChart: Tag<A.ScatterChartAttributes>;
export declare const HistogramChart: Tag<A.HistogramChartAttributes>;
export declare const HeatmapChart: Tag<A.HeatmapChartAttributes>;
export declare const FunnelChart: Tag<A.FunnelChartAttributes>;
export declare const WaterfallChart: Tag<A.WaterfallChartAttributes>;
export declare const ScoreCard: Tag<A.ScoreCardAttributes>;
export declare const BiValue: Tag<A.BiValueAttributes>;
export declare const DataTable: Tag<A.DataTableAttributes>;
export declare const LeaderboardTable: Tag<A.LeaderboardTableAttributes>;
export declare const PeriodTable: Tag<A.PeriodTableAttributes>;
export declare const PeriodFilter: Tag<A.PeriodFilterAttributes>;
export declare const ValueFilter: Tag<A.ValueFilterAttributes>;
export declare const OptionFilter: Tag<A.OptionFilterAttributes>;
export declare const ActiveFilters: Tag<A.ActiveFiltersAttributes>;
export declare const UrlState: Tag<A.UrlStateAttributes>;
export declare const StaticData: Tag<A.StaticDataAttributes>;
export declare const TabGroup: Tag<A.TabGroupAttributes>;
export declare const BiMarkdown: Tag<A.BiMarkdownAttributes>;
export declare const BiRow: Tag<A.BiRowAttributes>;
export declare const BiDashboard: Tag<A.BiDashboardAttributes>;
export declare const SourceView: Tag<A.SourceViewAttributes>;
export declare const BarChartGrid: Tag<A.BarChartGridAttributes>;
export declare const MeasuresExplorer: Tag<A.MeasuresExplorerAttributes>;
export declare const TablesList: Tag<A.TablesListAttributes>;
export declare const TableColumns: Tag<A.TableColumnsAttributes>;
export declare const OutputEmail: Tag<A.OutputEmailAttributes>;
export declare const OutputTeams: Tag<A.OutputTeamsAttributes>;
export declare const OutputSlack: Tag<A.OutputSlackAttributes>;
export declare const OutputGoogleChat: Tag<A.OutputGoogleChatAttributes>;
export declare const OutputXlsx: Tag<A.OutputXlsxAttributes>;
export declare const OutputPng: Tag<A.OutputPngAttributes>;

export declare const SourceApi: Tag<A.SourceApiAttributes & { headers?: RequestHeaders }>;
export declare const SourceCube: Tag<A.SourceCubeAttributes & { headers?: RequestHeaders }>;
/** `client`: the supabase-js client of the application, whose session gives the user's JWT */
export declare const SourceSupabase: Tag<A.SourceSupabaseAttributes & { client?: unknown }>;
/** `data`: a list of records, instead of `url` */
export declare const SourceTable: Tag<A.SourceTableAttributes & { data?: Record<string, unknown>[] }>;

/** The events of the dashboard of the page: @change (state, change), @event (event), @ready (dashboard) */
export declare const Dashboard: DefineComponent<{
  onChange?: (state: DashboardState, change: { type: string }) => void;
  onEvent?: (event: BIEvent) => void;
  onReady?: (dashboard: BIDashboard) => void;
}>;

/** A dashboard written by someone else, in a sandboxed frame: @state-change, @event, @ready, @runtime-error, @log */
export declare const SandboxedDashboard: DefineComponent<Omit<SandboxOptions, 'onReady' | 'onStateChange' | 'onRuntimeError' | 'onLog' | 'onEvent'> & {
  onReady?: (dashboard: EmbeddedDashboard) => void;
  onStateChange?: (state: DashboardState) => void;
  onRuntimeError?: (error: { type: string; message: string; line?: number; stack?: string }) => void;
  onLog?: (entry: { direction: 'in' | 'out'; message: unknown }) => void;
  onEvent?: (event: BIEvent) => void;
}>;

/** Imports dist/bi-components.js once, in the browser, unless the page already has it */
export declare function loadComponents(): Promise<boolean>;
