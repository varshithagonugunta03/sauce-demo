/**
 * TC-06 – Product search: matches, case, empty state, special input
 * Source: Sauce_Demo_E2E_Test_Cases.pdf (updated 28 Nov 2026), pages 11-12. Precondition: guest user.
 * Dependent steps are grouped into one test each, with one test.step per PDF step.
 */
import type { Page, Response } from '@playwright/test';
import { test, expect } from './fixtures';

// ---- Known defects (from the test case) ----
const D11 = "D-11 - search 'sandals' also returns Black heels and Brown Shades (4 results instead of 2)";

// ---- Test data (from the test case) ----
const JACKET = 'jacket';
const JACKET_RESULTS = { 'Grey jacket': '£55.00', 'Noir jacket': '£60.00' }; // step 5
const SANDALS = 'sandals';
const NO_MATCH = 'zzzqqq';
const NUMBER = '55';
const SPECIAL = '%&*';
const SCRIPT = '<script>alert(1)</script>';
const LONG_TERM = 'a'.repeat(300); // "hold down the 'a' key ~5 seconds" (~300 characters)
const TOP = 'top';
const TOP_PRODUCT = 'Striped top';
const TOP_PRICE = '£50.00';

// ---- Locators (each one produced by `playwright-cli generate-locator` on the live store) ----
const header = (page: Page) => ({
  searchBox: page.getByRole('textbox', { name: 'Search' }),
  // PW-LOC-12: generated as getByRole('link', { name: 'My Cart (0)' }); the count varies, so any count matches
  cart: page.getByRole('link', { name: /^My Cart \(\d+\)$/ }),
});

// Generated with its title attribute; the footer menu's own "Search" link only gets a positional nth(2) locator
const footerSearch = (page: Page) => page.getByRole('link', { name: 'Search', description: 'Search' });

const searchPage = (page: Page) => ({
  heading: page.getByRole('heading', { name: 'Search Results' }),
  // PW-LOC-12: generated as getByText('Showing results for jacket') / getByText('No results found for zzzqqq')
  showingResultsFor: (term: string) => page.getByText(`Showing results for ${term}`),
  noResultsFor: (term: string) => page.getByText(`No results found for ${term}`),
});

// PW-LOC-12: generate-locator gives each result as its link, e.g. getByRole('link', { name: 'Grey jacket Grey jacket £' }),
// and returns that same link for the name and price headings inside it. Generalised to "links that contain a
// product-name heading" so one locator covers every result; names and badges are reached by chaining.
const results = (page: Page) => page.getByRole('link').filter({ has: page.getByRole('heading', { level: 3 }) });
const resultNames = (page: Page) => results(page).getByRole('heading', { level: 3 });
const result = (page: Page, name: string) =>
  results(page).filter({ has: page.getByRole('heading', { level: 3, name, exact: true }) });

const productPage = (page: Page, name: string) => ({
  heading: page.getByRole('heading', { name }),
  price: page.getByRole('heading', { name: '£' }),
  addToCart: page.getByRole('button', { name: 'Add to Cart' }),
});

// ---- Helpers ----
/** Types a term in the header search box and presses Enter; returns the search page's response. */
async function search(page: Page, term: string): Promise<Response> {
  const box = header(page).searchBox;
  await box.fill(term);
  const navigation = page.waitForResponse(
    (r) => r.request().isNavigationRequest() && new URL(r.url()).pathname === '/search',
  );
  await box.press('Enter');
  return navigation;
}

/** "No error page": the search page answered without an HTTP error and rendered normally. */
async function expectNoErrorPage(page: Page, response: Response): Promise<void> {
  expect(response.status(), 'search page HTTP status').toBeLessThan(400);
  await expect(searchPage(page).heading).toBeVisible();
}

/** Same 2 jacket results as step 5, in any order. */
async function expectJacketResults(page: Page): Promise<void> {
  await expect(results(page)).toHaveCount(Object.keys(JACKET_RESULTS).length);
  for (const [name, price] of Object.entries(JACKET_RESULTS)) {
    await expect(result(page, name)).toContainText(price);
  }
}

/** Records the products the site returned, so every run shows them (steps 11, 16, 20). */
async function noteResults(page: Page, step: string): Promise<void> {
  const names = await resultNames(page).allTextContents();
  test.info().annotations.push({ type: 'results', description: `${step}: ${names.length} - ${names.join(', ') || 'none'}` });
}

/** Empties the cart through the store's own cart endpoints (the ones the theme's Shopify.getCart/changeItem use). */
async function emptyCart(page: Page): Promise<void> {
  const cart = await page.request.get('/cart.js');
  await expect(cart).toBeOK();
  const { items } = (await cart.json()) as { items: { key: string }[] };
  for (const { key } of items) {
    const change = await page.request.post('/cart/change.js', { form: { id: key, quantity: 0 } });
    await expect(change).toBeOK();
  }
  const after = await page.request.get('/cart.js');
  await expect(after).toBeOK();
  expect(((await after.json()) as { item_count: number }).item_count, 'cart emptied').toBe(0);
}

test.describe('TC-06 Product search: matches, case, empty state, special input', { tag: '@tc06' }, () => {
  // Precondition: guest user
  test.use({ storageState: { cookies: [], origins: [] } });

  test('TC-06 steps 1-9: Jacket search flow', async ({ page }) => {
    const box = header(page).searchBox;

    await test.step('Step 1: Open the home page', async () => {
      await page.goto('/');
      await expect(page).toHaveTitle('Sauce Demo');
    });

    await test.step('Step 2: Click in the search box at the top left', async () => {
      await box.click();
      await expect(box).toBeFocused();
    });

    await test.step(`Step 3: Type '${JACKET}' and press Enter`, async () => {
      await search(page, JACKET);
      await expect(page).toHaveURL(/\/search\?(.*&)?q=jacket(&|$)/);
    });

    await test.step('Step 4: Read the tab title', async () => {
      await expect(page).toHaveTitle(/^Search: 2 results found for "jacket"/);
      await expect(searchPage(page).showingResultsFor(JACKET)).toBeVisible();
    });

    await test.step('Step 5: Check the results', async () => {
      await expectJacketResults(page);
    });

    await test.step("Step 6: Click 'Grey jacket'", async () => {
      await result(page, 'Grey jacket').click();
      await expect(page).toHaveURL(/\/products\/grey-jacket/);
      await expect(productPage(page, 'Grey jacket').heading).toBeVisible();
    });

    await test.step('Step 7: Press the browser Back button', async () => {
      await page.goBack();
      await expectJacketResults(page);
    });

    await test.step("Step 8: Search 'JACKET'", async () => {
      await search(page, JACKET.toUpperCase());
      await expectJacketResults(page);
    });

    await test.step("Step 9: Search 'jacket' with one trailing space", async () => {
      await search(page, `${JACKET} `);
      await expectJacketResults(page);
    });
  });

  test('TC-06 steps 10 and 12: Sandals results', async ({ page }) => {
    await page.goto('/');

    await test.step(`Step 10: Search '${SANDALS}'`, async () => {
      await search(page, SANDALS);
      await expect(result(page, 'Bronze sandals')).toBeVisible();
      await expect(result(page, 'White sandals')).toBeVisible();
    });

    // Step 11 is its own test below (known defect D-11)

    await test.step('Step 12: Check White sandals in the results', async () => {
      // SOLD OUT badge shown (generate-locator returns the whole result link; the badge is a plain div inside it)
      await expect(result(page, 'White sandals').getByText('Sold Out', { exact: true })).toBeVisible();
    });
  });

  test(`TC-06 step 11: Check all '${SANDALS}' results`, async ({ page }) => {
    test.fail(true, D11);
    await page.goto('/');

    await test.step(`Precondition: search '${SANDALS}' (step 10)`, async () => {
      await search(page, SANDALS);
      await page.waitForURL(/\/search\?(.*&)?q=sandals(&|$)/);
    });

    await test.step('Step 11: Check all results', async () => {
      await noteResults(page, `Step 11 '${SANDALS}'`);
      // Only sandals are returned; toHaveText([]) lists any non-sandal results in the failure message
      await expect(resultNames(page).filter({ hasNotText: /sandals/i })).toHaveText([]);
    });
  });

  test('TC-06 steps 13-18: Odd inputs', async ({ page }) => {
    // PW-SPC-03: registered before any search; any dialog is recorded and dismissed
    const dialogs: string[] = [];
    page.on('dialog', (dialog) => {
      dialogs.push(`${dialog.type()}: ${dialog.message()}`);
      void dialog.dismiss();
    });
    await page.goto('/');

    await test.step(`Step 13: Search '${NO_MATCH}'`, async () => {
      await search(page, NO_MATCH);
      await expect(searchPage(page).noResultsFor(NO_MATCH)).toBeVisible();
    });

    await test.step('Step 14: Empty the search box completely and press Enter', async () => {
      const response = await search(page, '');
      // No error page; search page opens
      await expectNoErrorPage(page, response);
      await expect(page).toHaveURL(/\/search/);
    });

    await test.step(`Step 15: Search '${NUMBER}'`, async () => {
      const response = await search(page, NUMBER);
      await expectNoErrorPage(page, response);
      // "Write down what appears"
      test.info().annotations.push({ type: 'Step 15 shows', description: await page.title() });
    });

    await test.step(`Step 16: Search '${SPECIAL}'`, async () => {
      const response = await search(page, SPECIAL);
      await expectNoErrorPage(page, response);
      await noteResults(page, `Step 16 '${SPECIAL}'`);
    });

    await test.step(`Step 17: Search '${SCRIPT}'`, async () => {
      const response = await search(page, SCRIPT);
      await expectNoErrorPage(page, response);
      // The text is shown on the page as normal words
      await expect(searchPage(page).noResultsFor(SCRIPT)).toBeVisible();
      // No pop-up (checked once the page has rendered)
      expect(dialogs, 'dialogs shown').toEqual([]);
    });

    await test.step('Step 18: Search a very long term (~300 characters)', async () => {
      const response = await search(page, LONG_TERM);
      await expectNoErrorPage(page, response);
      expect(dialogs, 'dialogs shown').toEqual([]);
    });
  });

  test('TC-06 step 19: Footer search', async ({ page }) => {
    await page.goto('/');
    await footerSearch(page).click();
    await expect(page).toHaveURL(/\/search$/);
    await expect(searchPage(page).heading).toBeVisible();
  });

  test("TC-06 steps 20-22: 'top' search and add to cart", async ({ page }) => {
    const product = productPage(page, TOP_PRODUCT);
    const cartLink = header(page).cart;
    await page.goto('/');

    try {
      await test.step(`Step 20: Search '${TOP}'`, async () => {
        await search(page, TOP);
        await expect(result(page, TOP_PRODUCT)).toBeVisible();
        await noteResults(page, `Step 20 '${TOP}'`);
      });

      await test.step(`Step 21: Click '${TOP_PRODUCT}'`, async () => {
        await result(page, TOP_PRODUCT).click();
        await expect(page).toHaveURL(/\/products\/striped-top/);
        await expect(product.heading).toBeVisible();
        await expect(product.price).toHaveText(TOP_PRICE);
      });

      await test.step("Step 22: Click 'Add to Cart'", async () => {
        await expect(cartLink).toHaveText(/^My Cart \(\d+\)$/);
        const countBefore = Number((await cartLink.textContent())?.match(/\d+/)?.[0]);
        await product.addToCart.click();
        // Header count goes up by 1
        await expect(cartLink).toHaveText(`My Cart (${countBefore + 1})`);
      });
    } finally {
      // PW-DAT-03: empty the cart at the end, also when a step fails
      await emptyCart(page);
    }
  });
});
