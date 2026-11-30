/**
 * TC-05 – Cart quantity validation (invalid inputs)
 * Source: Sauce_Demo_E2E_Test_Cases.pdf (updated 28 Nov 2026), pages 9-10.
 * Preconditions: guest user; Grey jacket x1 in the cart.
 * Kept to few requests, following the PDF's own flow (the store answered bursts of cart API calls with
 * HTTP 429): one main-flow test on a single cart, one test for D-09, one for step 22.
 */
import type { Page } from '@playwright/test';
import { test, expect } from './fixtures';
import {
  GREY_JACKET,
  EMPTY_CART,
  gbp,
  header,
  productPage,
  cartPage,
  type CartPage,
  emptyCartMessage,
  variantIdFromProductPage,
  typeQty,
  clickUpdate,
  emptyCartViaPage,
} from './helpers/cart';

// ---- Known defects and follow-ups ----
const D01 = 'D-01 - cart API accepts the sold-out Brown Shades: POST /cart/add.js returns 200 and the item is added';
const D09 = "D-09 - quantity -2 or 'abc' is silently ignored with no message (reverts to the previous value)";
const D15 = 'D-15 - quantity 99999 is accepted with no stock or maximum-quantity message and no cap';
const D16 = "D-16 - quantity '  2  ' (spaces around 2) is silently ignored; Qty keeps its previous value";

// ---- Test data (from the test case; Grey jacket is in helpers/cart.ts) ----
const BROWN_SHADES_PATH = '/products/brown-shades'; // step 22, sold out
const SCRIPT = '<script>alert(1)</script>';

// ---- Locators (store header, product and cart page locators are in helpers/cart.ts) ----
// PW-LOC-03 unconfirmed, deliberately broad: the store has never shown a quantity message (D-09), so there is
// nothing to inspect. Any visible element with role alert or status, any .errors/.error element, or text matching
// /invalid|error|quantity|must/i in the cart section (#cart holds the cart form).
// PW-LOC-10: CSS for the class names and the cart section, which have no role or label.
const anyMessage = (page: Page) =>
  page
    .getByRole('alert')
    .or(page.getByRole('status'))
    .or(page.locator('.errors, .error'))
    .or(page.locator('#cart').getByText(/invalid|error|quantity|must/i))
    .filter({ visible: true });

/** Visible message-like elements' text, for the notes ('none' when there are none). */
async function messageTexts(page: Page): Promise<string> {
  const texts = await anyMessage(page).allInnerTexts();
  return texts.length ? texts.map((t) => t.trim() || '(empty)').join(' / ') : 'none';
}

/** D-09: clicks Update and checks that more message-like elements are visible than before. */
async function updateAndExpectMessage(page: Page, c: CartPage, step: string): Promise<void> {
  const before = await anyMessage(page).count();
  await noteCart(page, c, step, await clickUpdate(page, c));
  // Error message shown: the count of visible message-like elements increased after Update.
  // PW-AST-09: polled, because no web-first matcher compares a count with "greater than".
  await expect
    .soft.poll(() => anyMessage(page).count(), { message: `${step}: a message appeared after Update` })
    .toBeGreaterThan(before);
  test.info().annotations.push({
    type: 'site',
    description: `${step}: message-like elements before Update ${before}, after ${await anyMessage(page).count()}: ${await messageTexts(page)}`,
  });
}

// ---- Helpers (the shared cart actions are in helpers/cart.ts) ----
/** Step 1: Grey jacket -> Add to Cart -> 'Check Out' in the header; Grey jacket, Qty 1, Total £55.00. */
async function addGreyJacketViaUi(page: Page): Promise<CartPage> {
  const c = cartPage(page, await variantIdFromProductPage(page, GREY_JACKET.path));
  await productPage(page).addToCart.click();
  await expect(header(page).cart).toHaveText('My Cart (1)');
  await header(page).checkOut.click();
  await expect(page).toHaveURL(/\/cart$/);
  await expect(c.productLink).toBeVisible();
  await expect(c.qty).toHaveValue('1');
  await expect(c.total).toHaveText(`Total ${gbp(GREY_JACKET.price)}`);
  return c;
}

/** What the cart page shows now, read from the page (lines that are gone read as '-'). */
async function readCartPage(page: Page, c: CartPage) {
  return {
    qty: (await c.qty.count()) ? await c.qty.inputValue() : undefined,
    line: (await c.lineTotal.count()) ? (await c.lineTotal.innerText()).trim() : '-',
    total: (await c.total.count()) ? await c.total.innerText() : '-',
    message: await messageTexts(page),
  };
}

/** Records what the site shows after Update, so every run shows it even when a check fails. */
async function noteCart(page: Page, c: CartPage, step: string, postStatus: number): Promise<void> {
  const s = await readCartPage(page, c);
  test.info().annotations.push({
    type: 'site',
    description: `${step}: POST /cart ${postStatus} · Qty ${s.qty === undefined ? 'no Qty box' : `'${s.qty}'`} · line ${s.line} · ${s.total} · header ${await header(page).cart.innerText()} · message: ${s.message}`,
  });
}

test.describe('TC-05 Cart quantity validation (invalid inputs)', { tag: '@tc05' }, () => {
  // workers: 1 for this file - its tests run one at a time in one worker (a failure does not skip the rest).
  // Run in parallel, the store answered the cart API with HTTP 429 Too Many Requests.
  test.describe.configure({ mode: 'default' });
  // Precondition: guest user
  test.use({ storageState: { cookies: [], origins: [] } });

  test('TC-05 steps 1-4, 7-10, 15-21: Qty box main flow', async ({ page }) => {
      // PW-RUN-08: one test walks 17 steps on one cart, with about eight page reloads
      test.setTimeout(120_000);
      // PW-SPC-03: registered before the actions; any dialog is recorded and dismissed (steps 17-18)
      const dialogs: string[] = [];
      page.on('dialog', (dialog) => {
        dialogs.push(`${dialog.type()}: ${dialog.message()}`);
        void dialog.dismiss();
      });

      try {
        // Step 1 is the precondition for everything after it, so its checks are hard
        let c = await test.step("Step 1: Add Grey jacket to the cart, then click 'Check Out' in the header", () =>
          addGreyJacketViaUi(page),
        );
        // Soft from here on: one failure does not stop the remaining steps

        await test.step('Step 2: Type a negative quantity (-2)', async () => {
          await typeQty(c, '-2');
          await expect.soft(c.qty).toHaveValue('-2');
        });

        await test.step("Step 3: Click 'Update' (the error-message check is in the D-09 test)", async () => {
          await noteCart(page, c, 'Step 3 (-2)', await clickUpdate(page, c));
          await expect.soft(c.qty).toHaveValue('1');
        });

        await test.step('Step 4: Check the total', async () => {
          await expect.soft(c.total).toHaveText(`Total ${gbp(GREY_JACKET.price)}`);
        });

        await test.step('Step 7: Empty the Qty box and leave it empty', async () => {
          await typeQty(c, '');
          await expect.soft(c.qty).toHaveValue('');
        });

        await test.step("Step 8: Click 'Update'", async () => {
          const status = await clickUpdate(page, c);
          await noteCart(page, c, 'Step 8 (blank)', status);
          // No error page
          expect.soft(status, 'cart form post HTTP status').toBeLessThan(400);
          await expect.soft(page.getByRole('heading', { name: 'My Cart' })).toBeVisible();
          // "Error or Qty unchanged": the error branch has no confirmed locator, so this checks Qty unchanged
          await expect.soft(c.qty).toHaveValue('1');
        });

        await test.step('Step 9: If the cart is empty, add Grey jacket again; type a decimal (1.5)', async () => {
          if (await emptyCartMessage(page).isVisible()) c = await addGreyJacketViaUi(page);
          await typeQty(c, '1.5');
          await expect.soft(c.qty).toHaveValue('1.5');
        });

        await test.step("Step 10: Click 'Update'", async () => {
          await noteCart(page, c, 'Step 10 (1.5)', await clickUpdate(page, c));
          // Rejected or rounded to a whole number
          await expect.soft(c.qty).toHaveValue(/^\d+$/);
          // Line and total agree
          const { line } = await readCartPage(page, c);
          await expect.soft(c.total).toHaveText(`Total ${line}`);
        });

        // Steps 11-12 (D-15) and 13-14 (D-16) are their own tests below

        // SETUP, not a PDF step: start step 15 from Qty 3, so step 16 can only show Qty 1 / £55.00 if the store
        // really accepts '01'. Hard checks: step 16 depends on this.
        await test.step('Setup (not a PDF step): set Qty to 3', async () => {
          await typeQty(c, '3');
          await noteCart(page, c, 'Setup (3)', await clickUpdate(page, c));
          await expect(c.qty).toHaveValue('3');
          await expect(c.total).toHaveText(`Total ${gbp(3 * GREY_JACKET.price)}`);
        });

        await test.step('Step 15: Type a quantity with a leading zero (01)', async () => {
          await typeQty(c, '01');
          await expect.soft(c.qty).toHaveValue('01');
        });

        await test.step("Step 16: Click 'Update'", async () => {
          await noteCart(page, c, 'Step 16 (01)', await clickUpdate(page, c));
          await expect.soft(c.qty).toHaveValue('1');
          await expect.soft(c.total).toHaveText(`Total ${gbp(GREY_JACKET.price)}`);
        });

        let qtyBeforeScript = '';
        await test.step('Step 17: Type a script', async () => {
          qtyBeforeScript = await c.qty.inputValue();
          await typeQty(c, SCRIPT);
          await expect.soft(c.qty).toHaveValue(SCRIPT);
        });

        await test.step("Step 18: Click 'Update'", async () => {
          await noteCart(page, c, 'Step 18 (script)', await clickUpdate(page, c));
          // No pop-up appears (checked once the cart page has reloaded)
          expect.soft(dialogs, 'dialogs shown').toEqual([]);
          // Qty unchanged
          await expect.soft(c.qty).toHaveValue(qtyBeforeScript);
        });

        await test.step('Step 19: Type zero', async () => {
          await typeQty(c, '0');
          await expect.soft(c.qty).toHaveValue('0');
        });

        await test.step("Step 20: Click 'Update'", async () => {
          await noteCart(page, c, 'Step 20 (0)', await clickUpdate(page, c));
          // Item removed; 'It appears that your cart is currently empty!'
          await expect.soft(c.productLink).toHaveCount(0);
          await expect.soft(emptyCartMessage(page)).toContainText(EMPTY_CART);
        });

        await test.step('Step 21: Check the header', async () => {
          await expect.soft(header(page).cart).toHaveText('My Cart (0)');
        });
      } finally {
        // Step 20 normally empties the cart already; this only acts if a line is left
        await emptyCartViaPage(page);
      }
  });

  test("TC-05 steps 1-3, 5-6: no message for -2 or 'abc' (D-09)", async ({ page }) => {
    test.fail(true, D09);
    try {
      const c = await test.step("Step 1: Add Grey jacket to the cart, then click 'Check Out' in the header", () =>
        addGreyJacketViaUi(page),
      );

      await test.step('Step 2: Type a negative quantity (-2)', async () => {
        await typeQty(c, '-2');
        await expect(c.qty).toHaveValue('-2');
      });

      await test.step("Step 3: Click 'Update'", async () => {
        // Error message shown. Soft, so 'abc' (steps 5-6) is checked as well.
        await updateAndExpectMessage(page, c, 'Step 3 (-2)');
      });

      await test.step('Step 5: Type text (abc)', async () => {
        await typeQty(c, 'abc');
        await expect(c.qty).toHaveValue('abc');
      });

      await test.step("Step 6: Click 'Update'", async () => {
        // Error message shown
        await updateAndExpectMessage(page, c, 'Step 6 (abc)');
      });
    } finally {
      await emptyCartViaPage(page);
    }
  });

  test('TC-05 steps 1, 11-12: 99999 accepted with no message or cap (D-15)', async ({ page }) => {
    test.fail(true, D15);
    try {
      const c = await test.step("Step 1: Add Grey jacket to the cart, then click 'Check Out' in the header", () =>
        addGreyJacketViaUi(page),
      );

      await test.step('Step 11: Type a very large quantity (99999)', async () => {
        await typeQty(c, '99999');
        await expect(c.qty).toHaveValue('99999');
        // D-10 (box too narrow) is not part of the expected result; record how the value fits
        // PW-SPC-09: only the page can report the box's width against the width of its content
        const fit = await c.qty.evaluate((el) => ({ box: el.clientWidth, content: el.scrollWidth }));
        test.info().annotations.push({ type: 'site', description: `Step 11 Qty box: ${fit.box}px wide, '99999' needs ${fit.content}px` });
      });

      await test.step("Step 12: Click 'Update'", async () => {
        const messagesBefore = await anyMessage(page).count();
        await noteCart(page, c, 'Step 12 (99999)', await clickUpdate(page, c));
        const kept = Number((await readCartPage(page, c)).qty);
        // Total is not broken: it matches the quantity the cart kept. Soft, so the message/cap check also runs.
        await expect.soft(c.total).toHaveText(`Total ${gbp(kept * GREY_JACKET.price)}`);
        // Stock or maximum-quantity message (more message-like elements than before Update), or capped
        // PW-AST-09: polled, because the two alternatives can't be one web-first assertion
        await expect
          .poll(async () => kept < 99999 || (await anyMessage(page).count()) > messagesBefore, {
            message: 'stock/maximum message shown, or quantity capped',
          })
          .toBe(true);
      });
    } finally {
      await emptyCartViaPage(page);
    }
  });

  test("TC-05 steps 1, 13-14: '  2  ' silently ignored (D-16)", async ({ page }) => {
    test.fail(true, D16);
    try {
      const c = await test.step("Step 1: Add Grey jacket to the cart, then click 'Check Out' in the header", () =>
        addGreyJacketViaUi(page),
      );

      await test.step('Step 13: Type space, space, 2, space, space', async () => {
        await typeQty(c, '  2  ');
        await expect(c.qty).toHaveValue('  2  ');
      });

      await test.step("Step 14: Click 'Update'", async () => {
        await noteCart(page, c, "Step 14 ('  2  ')", await clickUpdate(page, c));
        await expect(c.qty).toHaveValue('2');
        await expect(c.total).toHaveText(`Total ${gbp(2 * GREY_JACKET.price)}`);
      });
    } finally {
      await emptyCartViaPage(page);
    }
  });

  test('TC-05 step 22: Add the sold-out Brown Shades via the cart API (D-01)', async ({ page }) => {
    // Confirmed on a real answer (HTTP 200, item added); a 429 below still skips the test
    test.fail(true, D01);
    try {
      let variantId = '';
      await test.step('Precondition: Brown Shades is sold out; read its variant id from the product page', async () => {
        variantId = await variantIdFromProductPage(page, BROWN_SHADES_PATH);
        await expect(productPage(page).soldOut).toBeDisabled();
      });

      await test.step('Step 22: POST /cart/add.js with the Brown Shades variant id', async () => {
        // One request, same endpoint and form encoding as the theme's Shopify.addItem (jquery.theme.js)
        const response = await page.request.post('/cart/add.js', { form: { id: variantId, quantity: 1 } });
        // Shopify answers with text/javascript (JSON content); anything else is an HTML page
        const body = /json|javascript/.test(response.headers()['content-type'] ?? '') ? (await response.text()).slice(0, 200) : '(HTML page)';
        test.info().annotations.push({ type: 'site', description: `Step 22: POST /cart/add.js (variant ${variantId}) -> HTTP ${response.status()} ${body}` });
        // A 429 is the store's rate limit, not its answer about the sold-out item
        test.skip(response.status() === 429, 'Store rate-limited the request (HTTP 429) - no real answer to judge');
        // Request refused (HTTP 422). Soft, so the cart is checked as well.
        expect.soft(response.status(), 'cart API status for a sold-out item').toBe(422);
      });

      await test.step('Step 22: Check the cart is still empty (on the cart page)', async () => {
        await page.goto('/cart');
        test.info().annotations.push({
          type: 'site',
          description: `Step 22 cart page: ${(await emptyCartMessage(page).count()) ? 'empty' : (await page.locator('#cart').innerText()).replace(/\s+/g, ' ').slice(0, 160)}`,
        });
        await expect(emptyCartMessage(page)).toContainText(EMPTY_CART);
      });
    } finally {
      await emptyCartViaPage(page);
    }
  });
});
