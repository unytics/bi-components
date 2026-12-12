// Optional: answer only the proxy in front of the app (ORIGIN_AUTH). Off without ORIGIN_AUTH (locally, in the tests).
//
// On unytics.io the Cloudflare Worker bi-components-router (.github/workflows/cloudflare/worker.js) forwards
// /bi-components/examples/ai-sdk/live to the Cloud Run service of this app, which also answers at its own address
// (*.run.app). The Worker sends its secret ORIGIN_AUTH in the header X-Origin-Auth; Cloud Run gives the same secret to
// the app as ORIGIN_AUTH (Secret Manager, bi-components-runtime-origin-auth, managed by unytics/terraform). Any request
// without that exact value is refused (403): the address of Cloud Run serves nothing, the chat and its queries
// included. The proxy of Next.js (proxy.ts) runs on Node.js, for every request, and reads ORIGIN_AUTH when it runs.
import { timingSafeEqual } from 'node:crypto';
import { NextResponse, type NextRequest } from 'next/server';

export function proxy(request: NextRequest) {
  const secret = process.env.ORIGIN_AUTH;
  if (!secret) {
    return NextResponse.next();
  }
  const given = Buffer.from(request.headers.get('x-origin-auth') ?? '');
  const expected = Buffer.from(secret);
  if (given.length === expected.length && timingSafeEqual(given, expected)) {
    return NextResponse.next();
  }
  return new NextResponse('Forbidden: open this page on https://unytics.io/bi-components/examples/ai-sdk/live/\n', {
    status: 403,
    headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' },
  });
}
