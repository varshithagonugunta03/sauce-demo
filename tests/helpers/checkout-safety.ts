/**
 * Network safety net for the Shopify checkout (TC-08, SAFETY 2). Tested on its own by
 * tests/checkout-safety-net.spec.ts (@safety), which never contacts the store.
 *
 * The checkout places the order with one GraphQL mutation:
 *   POST /checkouts/internal/graphql/persisted?operationName=SubmitForCompletion
 *   body {"operationName":"SubmitForCompletion","id":"<persisted query id>","variables":{...}}
 * Found without submitting anything: the checkout's JS bundle declares the persisted mutation
 * {type:'mutation', name:'SubmitForCompletion'}, and its GraphQL client puts operationName in both the URL and
 * the body. SubmitForCompletion is the bundle's only order-placing mutation (the others are for addresses, saved
 * cards and signed-in accounts). Every other checkout request seen during inspection was the query 'Proposal'.
 */
import type { Page, Request } from '@playwright/test';
import { test } from '../fixtures';

// Any name starting with Submit, so a renamed variant (e.g. SubmitForCompletionV2) is blocked too
const ORDER_COMPLETION = /^Submit/i;

/** The GraphQL operation names a request carries, from the URL and from a JSON body. */
function operationNames(request: Request): string[] {
  const names = [new URL(request.url()).searchParams.get('operationName')];
  try {
    names.push((request.postDataJSON() as { operationName?: string } | null)?.operationName ?? null);
  } catch {
    // The body isn't JSON; the URL name is all there is
  }
  return [...new Set(names.filter((name): name is string => !!name))];
}

/**
 * Registers the safety net on the page. Aborts any checkout GraphQL request named like an order submit, and any
 * non-GET checkout GraphQL request without a name (it can't be told apart). Everything else falls through.
 * Matches on the path only, on any host.
 */
export async function blockOrderCompletion(page: Page): Promise<{ aborted: string[]; seen: Set<string> }> {
  const aborted: string[] = [];
  const seen = new Set<string>();
  await page.route(
    (url) => url.pathname.startsWith('/checkouts/') && url.pathname.includes('/graphql'),
    async (route, request) => {
      const names = operationNames(request);
      names.forEach((name) => seen.add(name));
      const block = names.length > 0 ? names.some((name) => ORDER_COMPLETION.test(name)) : request.method() !== 'GET';
      if (!block) return route.fallback();
      const entry = `${request.method()} ${new URL(request.url()).pathname} operationName=${names.join('/') || '(none)'}`;
      aborted.push(entry);
      test.info().annotations.push({ type: 'safety-net', description: `ABORTED ${entry}` });
      console.warn(`[TC-08 safety net] ABORTED ${entry}`);
      return route.abort('blockedbyclient');
    },
  );
  return { aborted, seen };
}
