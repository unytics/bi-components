// The queries of the dashboards: one POST per render, { queries: { id: query } } -> { answers }, as <source-api>
// sends them. The engine is yours; here, the file of measures of the examples on DuckDB (lib/engine.mjs).
import { answerQueries, openOrders } from '../../../lib/engine.mjs';

export async function POST(request: Request) {
  const { queries } = await request.json();
  try {
    return Response.json({ answers: await answerQueries(await openOrders())(queries) });
  }
  catch (error) {
    return Response.json({ detail: String((error as Error).message) }, { status: 400 });
  }
}
