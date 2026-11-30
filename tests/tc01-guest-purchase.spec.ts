/**
 * TC-01 – Guest purchase flow: home → catalog → variant product → cart → checkout summary
 * Source: Sauce_Demo_E2E_Test_Cases.pdf (updated 28 Nov 2026), purchase flow section.
 * Preconditions: guest user; empty cart; stop before payment on the live store.
 * One test walks the requested storefront flow and verifies the mixed-cart totals through Shopify checkout.
 */
import type { Page } from '@playwright/test';
import { test, expect } from './fixtures';
import {
  BLACK_HEELS,
  GREY_JACKET,
  gbp,
  header,
  productPage,
  mixedCartPage,
  variantIdFromProductPage,
  typeQty,
  clickUpdate,
  emptyCartViaPage,
} from './helpers/cart';
import { blockOrderCompletion } from './helpers/checkout-safety';

const FEATURED_PRODUCTS = [
  { name: 'Grey jacket', price: gbp(GREY_JACKET.price) },
  { name: 'Noir jacket', price: gbp(60) },
  { name: 'Striped top', price: gbp(50) },
] as const;
const SOLD_OUT_PRODUCTS = ['Brown Shades', 'White sandals'] as const;
const SIZE_OPTIONS = ['S', 'M', 'L'] as const;
const EXPECTED_TOTAL = 155;
const EXPECTED_CART_TOTAL_BEFORE_UPDATE = GREY_JACKET.price + BLACK_HEELS.price;

const homePage = (page: Page) => ({
  featuredTile: (name: string) =>
    page.getByRole('link', { name: new RegExp(`^${escapeRegExp(name)}\\s+${escapeRegExp(name)}\\s+£`) }).describe(
      `${name} featured product tile on the home page`,
    ),
  catalog: page.getByRole('link', { name: 'Catalog' }).describe('Catalog link in the left navigation'),
});

const catalogPage = (page: Page) => ({
  heading: page.getByRole('heading', { name: 'Products' }).describe('Products heading on the catalog page'),
  tiles: page
    .getByRole('link')
    .filter({ has: page.getByRole('heading', { level: 3 }) })
    .describe('Catalog product tiles that contain a product heading'),
  tile: (name: string) =>
    page.getByRole('link', { name: new RegExp(`^${escapeRegExp(name)}\\s+${escapeRegExp(name)}\\s+£`) }).describe(
      `${name} product tile on the catalog page`,
    ),
  soldOutTile: (name: string) =>
    page.getByRole('link', { name: new RegExp(`^Sold Out\\s+${escapeRegExp(name)}`) }).describe(
      `${name} sold out product tile on the catalog page`,
    ),
  soldOutTiles: page.getByRole('link', { name: /^Sold Out / }).describe('All sold out product tiles on the catalog page'),
});

const tc01ProductPage = (page: Page, name: string) => ({
  heading: page.getByRole('heading', { name, exact: true }).describe(`${name} product heading`),
  price: page.getByRole('heading', { name: '£' }).describe(`${name} product price heading`),
  breadcrumb: page.locator('#breadcrumb').describe(`${name} breadcrumb above the product photo`),
  size: page.getByLabel('Size').describe(`${name} size dropdown`),
  sizeOptions: page.getByLabel('Size').getByRole('option').describe(`${name} size dropdown options`),
  hiddenVariant: page.locator('select[name="id"]').describe(`${name} hidden variant select in the add to cart form`),
  confirmation: page
    .getByRole('alert')
    .or(page.getByRole('status'))
    .or(page.locator('#drawer'))
    .or(page.getByText(/added to (your )?cart/i))
    .filter({ visible: true })
    .describe(`${name} add-to-cart confirmation message or cart preview`),
});

const checkout = (page: Page) => {
  const summary = page.getByRole('complementary').describe('Checkout order summary sidebar');
  const summaryToggle = page.getByRole('button', { name: /Order summary/i }).describe('Order summary toggle on narrow checkout viewports');
  const costSummary = summary.getByRole('table', { name: 'Cost summary' }).describe('Checkout cost summary table');
  const shoppingCart = summary.getByRole('table', { name: 'Shopping cart' }).describe('Checkout shopping cart summary table');
  const costRow = (rowName: string | RegExp) => costSummary.getByRole('row').filter({ has: summary.getByRole('rowheader', { name: rowName }) });
  return {
    summary,
    summaryToggle,
    email: page.getByRole('textbox', { name: 'Email' }).describe('Checkout email textbox'),
    line: (name: string) => shoppingCart.getByRole('row').filter({ hasText: name }).describe(`${name} row in the checkout summary`),
    subtotalRow: costRow(/^Subtotal(\s*·\s*\d+\s+items?)?$/),
    shippingRow: costRow('Shipping'),
    totalRow: costRow('Total'),
    heading: (name: string) => page.getByRole('heading', { name, exact: true }).describe(`${name} section heading on checkout`),
    payNow: page.getByRole('button', { name: /^Pay now £/ }).describe('Pay now button on checkout'),
  };
};

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

async function openCheckoutSummaryIfCollapsed(page: Page): Promise<void> {
  const c = checkout(page);
  if (await c.summary.isVisible()) return;
  if (await c.summaryToggle.isVisible()) {
    await c.summaryToggle.click();
    await expect.soft(c.summary, 'order summary expanded from the toggle').toBeVisible();
  }
}

async function expectAddToCartButtonCycle(page: Page): Promise<void> {
  const addToCart = productPage(page).addToCart.describe('Add to Cart button on the product page');
  await expect(addToCart).toBeEnabled();
  await addToCart.click();
  await expect.soft.poll(async () => await addToCart.isEnabled(), {
    message: 'Add to Cart button re-enabled after the add request completed',
  }).toBe(true);
}

test.describe('TC-01 Guest purchase flow: home → catalog → variant product → cart → checkout summary', { tag: '@tc01' }, () => {
  test.use({ storageState: { cookies: [], origins: [] }, viewport: { width: 1280, height: 720 } });

  test('TC-01 steps 1-25: guest buys a variant product and a simple product, updates quantity, and reaches checkout summary', async ({ page }) => {
    test.setTimeout(180_000);

    const net = await blockOrderCompletion(page);
    const blackHeelsVariantId = await variantIdFromProductPage(page, BLACK_HEELS.path);
    const greyJacketVariantId = await variantIdFromProductPage(page, GREY_JACKET.path);
    const cart = mixedCartPage(page);

    try {
      await test.step('Step 1: Open the store home page', async () => {
        await page.goto('/');
        await expect(page).toHaveTitle('Sauce Demo');
        await expect.soft(header(page).cart, 'header cart count starts at zero').toHaveText('My Cart (0)');
      });

      await test.step('Step 2: Check the featured products', async () => {
        for (const product of FEATURED_PRODUCTS) {
          await expect.soft(homePage(page).featuredTile(product.name), `${product.name} featured tile is visible`).toBeVisible();
          await expect.soft(homePage(page).featuredTile(product.name), `${product.name} featured tile shows ${product.price}`).toContainText(
            product.price,
          );
        }
      });

      await test.step("Step 3: Click 'Catalog' in the left nav", async () => {
        await homePage(page).catalog.click();
        await expect(page).toHaveURL(/\/collections\/all$/);
        await expect.soft(catalogPage(page).heading).toBeVisible();
      });

      await test.step('Step 4: Count the product tiles', async () => {
        await expect.soft(catalogPage(page).tiles).toHaveCount(7);
      });

      await test.step('Step 5: Check SOLD OUT badges', async () => {
        await expect.soft(catalogPage(page).soldOutTiles, 'only two sold out tiles are shown').toHaveCount(2);
        for (const name of SOLD_OUT_PRODUCTS) {
          await expect.soft(catalogPage(page).soldOutTile(name), `${name} sold out tile is shown`).toBeVisible();
        }
      });

      await test.step("Step 6: Click the 'Black heels' tile", async () => {
        await catalogPage(page).tile(BLACK_HEELS.name).click();
        await expect(page).toHaveURL(/\/products\/black-heels$/);
        await expect.soft(tc01ProductPage(page, BLACK_HEELS.name).heading).toBeVisible();
        await expect.soft(page).toHaveTitle('Black heels – Sauce Demo');
      });

      await test.step('Step 7: Check the price', async () => {
        await expect.soft(tc01ProductPage(page, BLACK_HEELS.name).price).toHaveText(gbp(BLACK_HEELS.price));
      });

      await test.step('Step 8: Check the breadcrumb', async () => {
        await expect.soft(tc01ProductPage(page, BLACK_HEELS.name).breadcrumb).toContainText('Home — Black heels');
      });

      await test.step('Step 9: Open the Size dropdown', async () => {
        await tc01ProductPage(page, BLACK_HEELS.name).size.click();
        await expect.soft(tc01ProductPage(page, BLACK_HEELS.name).sizeOptions).toHaveText([...SIZE_OPTIONS]);
      });

      await test.step('Step 10: Select a size', async () => {
        await tc01ProductPage(page, BLACK_HEELS.name).size.selectOption({ label: 'M' });
        await expect.soft(tc01ProductPage(page, BLACK_HEELS.name).hiddenVariant).toHaveValue(blackHeelsVariantId);
        await expect.soft(tc01ProductPage(page, BLACK_HEELS.name).size).toHaveValue('M');
        await expect.soft(page.getByText('M / Red - £45.00', { exact: true }).describe('Selected Black heels variant text')).toBeVisible();
      });

      await test.step("Step 11: Click 'Add to Cart'", async () => {
        await expectAddToCartButtonCycle(page);
      });

      await test.step('Step 12: Check the header and page after adding', async () => {
        await expect.soft(header(page).cart, 'header cart count increased to one').toHaveText('My Cart (1)');
        await expect.soft(tc01ProductPage(page, BLACK_HEELS.name).confirmation, 'confirmation message or cart preview is visible').toBeVisible();
      });

      await test.step("Step 13: Click 'Catalog' in the left nav", async () => {
        await homePage(page).catalog.click();
        await expect(page).toHaveURL(/\/collections\/all$/);
        await expect.soft(catalogPage(page).tiles).toHaveCount(7);
      });

      await test.step("Step 14: Click the 'Grey jacket' tile", async () => {
        await catalogPage(page).tile(GREY_JACKET.name).click();
        await expect(page).toHaveURL(/\/products\/grey-jacket$/);
        await expect.soft(page).toHaveTitle('Grey jacket – Sauce Demo');
        await expect.soft(tc01ProductPage(page, GREY_JACKET.name).price).toHaveText(gbp(GREY_JACKET.price));
      });

      await test.step("Step 15: Click 'Add to Cart'", async () => {
        await expectAddToCartButtonCycle(page);
        await expect.soft(header(page).cart, 'header cart count increased to two').toHaveText('My Cart (2)');
      });

      await test.step("Step 16: Click 'Check Out' in the header", async () => {
        await header(page).checkOut.click();
        await expect(page).toHaveURL(/\/cart$/);
        await expect.soft(cart.heading).toBeVisible();
      });

      await test.step('Step 17: Check the cart lines', async () => {
        await expect.soft(cart.rows).toHaveCount(2);
        await expect.soft(cart.line(GREY_JACKET.cartName).productLink).toBeVisible();
        await expect.soft(cart.line(GREY_JACKET.cartName).qty(greyJacketVariantId)).toHaveValue('1');
        await expect.soft(cart.line(GREY_JACKET.cartName).total).toContainText(gbp(GREY_JACKET.price));
        await expect.soft(cart.line(BLACK_HEELS.cartName).productLink).toBeVisible();
        await expect.soft(cart.line(BLACK_HEELS.cartName).qty(blackHeelsVariantId)).toHaveValue('1');
        await expect.soft(cart.line(BLACK_HEELS.cartName).total).toContainText(gbp(BLACK_HEELS.price));
      });

      await test.step('Step 18: Check the cart total', async () => {
        await expect.soft(cart.total).toHaveText(`Total ${gbp(EXPECTED_CART_TOTAL_BEFORE_UPDATE)}`);
      });

      await test.step('Step 19: Change Grey jacket quantity to 2', async () => {
        await typeQty(
          {
            productLink: cart.line(GREY_JACKET.cartName).productLink,
            qty: cart.line(GREY_JACKET.cartName).qty(greyJacketVariantId),
            lineTotal: cart.line(GREY_JACKET.cartName).total,
            total: cart.total,
            update: cart.update,
            checkOut: cart.checkOut,
          },
          '2',
        );
        await expect.soft(cart.line(GREY_JACKET.cartName).qty(greyJacketVariantId)).toHaveValue('2');
      });

      await test.step("Step 20: Click 'Update'", async () => {
        await clickUpdate(page, {
          productLink: cart.line(GREY_JACKET.cartName).productLink,
          qty: cart.line(GREY_JACKET.cartName).qty(greyJacketVariantId),
          lineTotal: cart.line(GREY_JACKET.cartName).total,
          total: cart.total,
          update: cart.update,
          checkOut: cart.checkOut,
        });
        await expect.soft(cart.line(GREY_JACKET.cartName).total).toContainText(gbp(GREY_JACKET.price * 2));
        await expect.soft(cart.total).toHaveText(`Total ${gbp(EXPECTED_TOTAL)}`);
        await expect.soft(header(page).cart).toHaveText('My Cart (3)');
      });

      await test.step('Step 21: Reload the cart page', async () => {
        await page.reload();
        await expect.soft(cart.line(GREY_JACKET.cartName).qty(greyJacketVariantId)).toHaveValue('2');
        await expect.soft(cart.line(GREY_JACKET.cartName).total).toContainText(gbp(GREY_JACKET.price * 2));
        await expect.soft(cart.line(BLACK_HEELS.cartName).qty(blackHeelsVariantId)).toHaveValue('1');
        await expect.soft(cart.total).toHaveText(`Total ${gbp(EXPECTED_TOTAL)}`);
      });

      await test.step("Step 22: On the cart page, click the CHECK OUT button under the products", async () => {
        await cart.checkOut.click();
        await page.waitForURL(/\/checkouts\//);
        await expect.soft(page).toHaveURL(/^https:\/\/[^/]+\/checkouts\//);
        await expect.soft(checkout(page).email, 'checkout form loaded').toBeVisible({ timeout: 30_000 });
      });

      await test.step('Step 23: Find the order summary and check the products', async () => {
        await openCheckoutSummaryIfCollapsed(page);
        const c = checkout(page);
        await expect.soft(c.summary).toBeVisible();
        await expect.soft(c.line(GREY_JACKET.name).getByRole('cell', { name: 'Quantity 2', exact: true }).describe('Grey jacket quantity 2 in checkout summary')).toBeVisible();
        await expect.soft(c.line(GREY_JACKET.name).getByRole('cell', { name: gbp(GREY_JACKET.price * 2), exact: true }).describe('Grey jacket line total £110.00 in checkout summary')).toBeVisible();
        await expect.soft(c.line(BLACK_HEELS.name).getByText(BLACK_HEELS.variantLabel, { exact: true }).describe('Black heels variant label in checkout summary')).toBeVisible();
        await expect.soft(c.line(BLACK_HEELS.name).getByRole('cell', { name: 'Quantity 1', exact: true }).describe('Black heels quantity 1 in checkout summary')).toBeVisible();
        await expect.soft(c.line(BLACK_HEELS.name).getByRole('cell', { name: gbp(BLACK_HEELS.price), exact: true }).describe('Black heels line total £45.00 in checkout summary')).toBeVisible();
      });

      await test.step('Step 24: Check the Subtotal, Shipping and Total lines', async () => {
        await openCheckoutSummaryIfCollapsed(page);
        const c = checkout(page);
        await expect.soft(c.subtotalRow.getByRole('rowheader', { name: /^Subtotal(\s*·\s*3\s+items?)?$/ }).describe('Subtotal row header showing 3 items')).toBeVisible();
        await expect.soft(c.subtotalRow.getByRole('cell').describe('Subtotal amount in checkout cost summary')).toHaveText(gbp(EXPECTED_TOTAL));
        await expect.soft(c.shippingRow.getByRole('cell').describe('Shipping value in checkout cost summary')).toHaveText('Enter shipping address');
        await expect.soft(c.totalRow.getByRole('cell').describe('Total amount in checkout cost summary')).toContainText(`GBP ${gbp(EXPECTED_TOTAL)}`);
      });

      await test.step('Step 25: Check the checkout sections on the left, then stop', async () => {
        const c = checkout(page);
        await expect.soft(c.heading('Contact')).toBeVisible();
        await expect.soft(c.heading('Delivery')).toBeVisible();
        await expect.soft(c.heading('Shipping method')).toBeVisible();
        await expect.soft(c.heading('Pay with credit card')).toBeVisible();
        await expect.soft(c.payNow).toBeVisible();
      });
    } finally {
      if (/\/checkouts\//.test(page.url())) {
        await page.goto('/cart');
      }
      await emptyCartViaPage(page);
      test.info().annotations.push({ type: 'safety-net', description: `Checkout requests blocked: ${net.aborted.length}` });
    }
  });
});
