// The bundle of this example: the core of the library, three of its components and one of the components of
// docs/examples/custom-components. `npm run build:examples` builds it (build.mjs), as a company builds its own:
//
//   npx bi-components bundle entry.js -o build/bi-components-custom.js
//
// No chart of ECharts is in it: the page never loads echarts.js.
import { define, attributes, Component } from 'bi-components/core';
import 'bi-components/components/score-card';
import 'bi-components/components/leaderboard-table';
import 'bi-components/components/data-table';
import targetBars from '../custom-components/components/target_bars.js';

define(targetBars({ attributes, Component }));
