/**
 * Self-test for TC-08's network safety net (tests/helpers/checkout-safety.ts). Never contacts the store.
 * The page stays on about:blank and sends its requests to http://127.0.0.1:9, where nothing listens (Chrome also
 * refuses port 9 as unsafe), so a request the net lets through still reaches no server.
 */
import type { Page } from '@playwright/test';
import { test, expect } from './fixtures';
import { blockOrderCompletion } from './helpers/checkout-safety';

const DEAD_END = 'http://127.0.0.1:9/checkouts/internal/graphql/persisted';

/**
 * Sends, from the page, a POST shaped like the checkout's GraphQL client (operationName in the URL and in a JSON
 * body) and returns the browser's error text for it. Every request here fails: aborted by the net, or refused.
 */
async function sendFromPage(page: Page, operationName: string): Promise<string> {
  const url = `${DEAD_END}?operationName=${operationName}`;
  const failed = page.waitForEvent('requestfailed', { predicate: (r) => r.url() === url, timeout: 10_000 });
  await page.evaluate(
    async ({ url, operationName }) => {
      // The fetch is meant to fail; the outcome is read from the requestfailed event
      await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ operationName, id: 'safety-net-self-test', variables: {} }),
      }).catch(() => undefined);
    },
    { url, operationName },
  );
  return (await failed).failure()?.errorText ?? '(no error text)';
}

test.describe('Checkout safety net self-test (no store)', { tag: '@safety' }, () => {
  test('blockOrderCompletion aborts SubmitForCompletion and lets Proposal through', async ({ page }) => {
    const net = await blockOrderCompletion(page);
    const abortedEntry = 'POST /checkouts/internal/graphql/persisted operationName=SubmitForCompletion';

    await test.step('POST ?operationName=SubmitForCompletion is ABORTED by the net', async () => {
      const errorText = await sendFromPage(page, 'SubmitForCompletion');
      expect(net.aborted, 'recorded by the net').toEqual([abortedEntry]);
      expect(test.info().annotations, 'logged as ABORTED').toContainEqual(
        expect.objectContaining({ type: 'safety-net', description: `ABORTED ${abortedEntry}` }),
      );
      // Aborted by the route in the browser (Chrome appends ".Inspector" to this code)
      expect(errorText, 'failed because the net blocked it').toMatch(/^net::ERR_BLOCKED_BY_CLIENT/);
    });

    await test.step('POST ?operationName=Proposal is NOT aborted', async () => {
      const errorText = await sendFromPage(page, 'Proposal');
      expect([...net.seen], 'the net saw both requests').toEqual(['SubmitForCompletion', 'Proposal']);
      expect(net.aborted, 'nothing more aborted').toEqual([abortedEntry]);
      expect(
        test.info().annotations.filter((a) => a.type === 'safety-net' && a.description?.includes('Proposal')),
        'Proposal not logged as aborted',
      ).toEqual([]);
      // Let through: it failed further on (Chrome refuses port 9), not at the net
      expect(errorText, 'failed past the net, not blocked by it').not.toMatch(/ERR_BLOCKED_BY_CLIENT/);
    });
  });
});
