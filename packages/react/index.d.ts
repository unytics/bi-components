// Types of bi-components/react (index.js). The attributes of each tag come from packages/attributes.d.ts,
// written from the manifest by `npm run build`.
import type { CSSProperties, DOMAttributes, ForwardRefExoticComponent, ReactNode, RefAttributes } from 'react';
import type * as A from '../attributes';
import type { BIDashboard, BIEvent, DashboardState, EmbeddedDashboard, RequestHeaders, SandboxOptions } from '../types';

export type * from '../attributes';
export type * from '../types';

/** The props every wrapper takes besides the attributes of its tag */
export interface ElementProps extends Omit<DOMAttributes<HTMLElement>, 'children' | 'dangerouslySetInnerHTML'> {
  children?: ReactNode;
  className?: string;
  style?: CSSProperties;
  id?: string;
  slot?: string;
  lang?: string;
  [attribute: `data-${string}`]: string | number | boolean | undefined;
  [attribute: `aria-${string}`]: string | number | boolean | undefined;
}

/** A wrapper: the attributes of the tag in camelCase, and a ref to the element */
export type Tag<Attributes> = ForwardRefExoticComponent<Attributes & ElementProps & RefAttributes<HTMLElement>>;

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
export declare const TabGroup: Tag<A.TabGroupAttributes>;
export declare const BiMarkdown: Tag<A.BiMarkdownAttributes>;
export declare const BiRow: Tag<A.BiRowAttributes>;
export declare const ScriptSlot: Tag<A.ScriptSlotAttributes>;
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

export interface DashboardProps {
  children?: ReactNode;
  /** The viewer changed a filter, the period, an option; change.type says what */
  onChange?: (state: DashboardState, change: { type: string }) => void;
  /** What happens, to log it */
  onEvent?: (event: BIEvent) => void;
  /** The dashboard of the page, once per <SourceApi> */
  onReady?: (dashboard: BIDashboard) => void;
}

/** The callbacks of the dashboard of the page. Renders its children, with no element around them. */
export declare function Dashboard(props: DashboardProps): ReactNode;

/** The options of embedDashboard as props, and the class and style of the <div> */
export interface SandboxedDashboardProps extends SandboxOptions {
  className?: string;
  style?: CSSProperties;
}

/** A dashboard written by someone else, in a sandboxed frame. The ref gives the embedded dashboard. */
export declare const SandboxedDashboard: ForwardRefExoticComponent<SandboxedDashboardProps & RefAttributes<EmbeddedDashboard | null>>;

/** Imports dist/bi-components.js once, in the browser, unless the page already has it */
export declare function loadComponents(): Promise<boolean>;
