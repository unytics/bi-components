// The components every MDX page of the site may use without importing them: the dashboard of the page, the
// definition of a measure, and the components of BI Components (bi-components/react).
import MDXComponents from '@theme-original/MDXComponents';
import { BarChart, DataTable, LineChart, PeriodFilter, ScoreCard, ValueFilter, BiValue } from 'bi-components/react';
import Measures from '@site/src/components/Measures';
import Definition from '@site/src/components/Definition';

export default {
  ...MDXComponents,
  Measures, Definition,
  BarChart, DataTable, LineChart, PeriodFilter, ScoreCard, ValueFilter, BiValue,
};
