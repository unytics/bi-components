// The dashboard of a page: the data source, shared by every figure of the page, and the light or dark mode of
// the site. In MDX:
//
//   <Measures>
//     <ValueFilter dimension="channel" type="segmented" />
//     <ScoreCard measure="revenue" compare="year" />
//   </Measures>
//
// One <Measures> per page: its filters apply to every figure inside it.
import BrowserOnly from '@docusaurus/BrowserOnly';
import useBaseUrl from '@docusaurus/useBaseUrl';
import { useColorMode } from '@docusaurus/theme-common';
import { useEffect, useLayoutEffect } from 'react';
import { Dashboard, SourceTable } from 'bi-components/react';

// Light or dark, as the switch of the navbar says. The components read the --bic-* variables of custom.css, which
// follow data-theme on their own; the charts are drawn on a canvas, and are told.
function FollowColorMode() {
  const { colorMode } = useColorMode();
  useEffect(() => {
    window.dashboard?.sync({ theme: { mode: colorMode } });
  }, [colorMode]);
  return null;
}

// The filters of a page are those of that page. The data and its dashboard stay while the site is open (Docusaurus
// changes pages without loading them): what the reader chose on a page is cleared when they leave it, and the next
// page starts from its own defaults (default="90d").
function FiltersOfThePage() {
  useLayoutEffect(() => () => {
    window.dashboard?.filters.clear();
    window.dashboard?.filters.setDateRange(null);
  }, []);
  return null;
}

export default function Measures({ children, minHeight = '20rem' }) {
  // The files of static/ (here, the sample data of the examples), under the baseUrl of the site
  const orders = useBaseUrl('/orders.csv');
  const measures = useBaseUrl('/measures.json');
  // In the browser only: the static HTML of the page holds the text, and a frame of the same height where the
  // figures will be. The components need a browser (DuckDB-WASM, canvas), and nothing of them is worth prerendering.
  return (
    <BrowserOnly fallback={<div className="measures measures--waiting" style={{ minHeight }} />}>
      {() => (
        <Dashboard>
          <SourceTable name="orders" url={orders} dateColumn="date" measuresFile={measures} />
          <FollowColorMode />
          <FiltersOfThePage />
          <div className="measures">{children}</div>
        </Dashboard>
      )}
    </BrowserOnly>
  );
}
