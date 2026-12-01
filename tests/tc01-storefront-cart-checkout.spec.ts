import type { Locator, Page } from '@playwright/test';
import { test, expect } from './fixtures';
import { GREY_JACKET, gbp, emptyCartViaPage } from './helpers/cart';
import { blockOrderCompletion } from './helpers/checkout-safety';

const HOME = 'https://sauce-demo.myshopify.com/';
const BLACK_HEELS = { name: 'Black heels', price: gbp(45), variant: 'M / Red' };
const cartRow = (page: Page, name: string) =>
  page.locator('section#cart .row').filter({ hasText: name }).describe(`${name} product row in the cart page`);

const productTiles = (page: Page) =>
  page.locator('#main a[id^="product-"]').describe('Product tiles in the storefront main content');
const productTile = (page: Page, name: string) =>
  productTiles(page)
    .filter({ has: page.locator('h3', { hasText: name }).describe(`${name} product tile heading`) })
    .describe(`${name} product tile`);
const headerCart = (page: Page) =>
  page.locator('#minicart a.toggle-drawer').describe('Header cart link showing the item count');
const catalogLink = (page: Page) =>
  page.locator('#main-menu').getByRole('link', { name: 'Catalog' }).describe('Catalog link in the left navigation');
const cartQuantity = (row: Locator) =>
  row.locator('input[id^="updates_"]').describe('Quantity input for this cart line');

const checkoutSummary = (page: Page) => {
  const summary = page.getByRole('complementary').describe('Hosted checkout order summary');
  const costRow = (label: string) =>
    summary
      .getByRole('table', { name: 'Cost summary' })
      .getByRole('row')
      .filter({ has: summary.getByRole('rowheader', { name: label, exact: true }) })
      .describe(`${label} row in the checkout cost summary`);
  return {
    summary,
    orderSummaryHeading: summary.getByRole('heading', { name: 'Order summary' }).describe('Checkout order summary heading'),
    shoppingCart: summary.getByRole('table', { name: 'Shopping cart' }).describe('Checkout products table'),
    line: (name: string) =>
      summary
        .getByRole('table', { name: 'Shopping cart' })
        .getByRole('row')
        .filter({ hasText: name })
        .describe(`${name} line in the checkout order summary`),
    subtotal: costRow('Subtotal'),
    shipping: costRow('Shipping'),
    total: costRow('Total'),
  };
};

test.describe('TC-01 Storefront catalog, cart and checkout', { tag: '@tc01' }, () => {
  test.use({ storageState: { cookies: [], origins: [] }, viewport: { width: 1280, height: 900 } });

  test('TC-01 steps 1-25: browse products, update cart and inspect hosted checkout', async ({ page }) => {
    test.setTimeout(180_000);
    await blockOrderCompletion(page);

    try {
      await test.step('Step 1: Open the home page and check the empty cart', async () => {
        await page.goto(HOME);
        await expect(page).toHaveTitle('Sauce Demo');
        await expect(headerCart(page)).toHaveText('My Cart (0)');
      });

      await test.step('Step 2: Check featured products and prices', async () => {
        const featured = page.locator('#main a[id^="product-"]').describe('Featured product tiles');
        await expect(featured).toHaveCount(3);
        for (const [name, price] of [
          ['Grey jacket', '£55.00'],
          ['Noir jacket', '£60.00'],
          ['Striped top', '£50.00'],
        ]) {
          const tile = featured.filter({ hasText: name }).describe(`${name} featured product tile`);
          await expect(tile.locator('h4').describe(`${name} featured product price`)).toContainText(price);
        }
      });

      await test.step('Step 3: Click Catalog in the left navigation', async () => {
        await catalogLink(page).click();
        await expect(page).toHaveURL(/\/collections\/all/);
        await expect(page.locator('#page-content > h1').describe('Catalog page heading')).toHaveText('Products');
      });

      await test.step('Step 4: Count the product tiles', async () => {
        await expect(productTiles(page)).toHaveCount(7);
      });

      await test.step('Step 5: Check the SOLD OUT badges', async () => {
        const soldOutTitles = page
          .locator('#main a[id^="product-"]:has(.sold-out) h3')
          .describe('Product names marked SOLD OUT in the catalog');
        await expect(soldOutTitles).toHaveText(['Brown Shades', 'White sandals']);
      });

      await test.step('Step 6: Open Black heels from its product tile', async () => {
        await productTile(page, BLACK_HEELS.name).click();
        await expect(page).toHaveTitle('Black heels – Sauce Demo');
      });

      await test.step('Step 7: Check the Black heels price', async () => {
        await expect(page.locator('#product-price .product-price').describe('Black heels product price')).toHaveText(
          BLACK_HEELS.price,
        );
      });

      await test.step('Step 8: Check the breadcrumb', async () => {
        const breadcrumb = page.locator('#breadcrumb').describe('Black heels breadcrumb');
        await expect(breadcrumb).toContainText('Home');
        await expect(breadcrumb).toContainText(BLACK_HEELS.name);
      });

      await test.step('Step 9: Inspect Size and Color options', async () => {
        const size = page.getByLabel('Size').describe('Black heels size selector');
        const color = page.getByLabel('Color').describe('Black heels color selector');
        await expect(size.locator('option').describe('Available Black heels size options')).toHaveText(['S', 'M', 'L']);
        await expect(color.locator('option').describe('Available Black heels color options')).toHaveText(['Red']);
      });

      await test.step('Step 10: Select size M', async () => {
        await page.getByLabel('Size').describe('Black heels size selector').selectOption('M');
        await expect(page.locator('#product-select option:checked').describe('Selected Black heels variant')).toHaveText(
          'M / Red - £45.00',
        );
      });

      await test.step('Step 11: Add Black heels to the cart', async () => {
        const add = page.locator('#add').describe('Add Black heels to cart button');
        await add.click();
        await expect(add).toBeDisabled();
        await expect(add).toBeEnabled();
      });

      await test.step('Step 12: Observe the header cart count after adding Black heels', async () => {
        await expect.soft(headerCart(page), 'Black heels should increment the header cart count').toHaveText('My Cart (1)');
      });

      await test.step('Step 13: Return to Catalog', async () => {
        await catalogLink(page).click();
        await expect(productTiles(page)).toHaveCount(7);
      });

      await test.step('Step 14: Open Grey jacket from its product tile', async () => {
        await productTile(page, GREY_JACKET.name).click();
        await expect(page).toHaveTitle('Grey jacket – Sauce Demo');
        await expect(page.locator('#product-price .product-price').describe('Grey jacket product price')).toHaveText(
          GREY_JACKET.price,
        );
      });

      await test.step('Step 15: Add Grey jacket to the cart', async () => {
        await page.locator('#add').describe('Add Grey jacket to cart button').click();
        await expect(headerCart(page)).toHaveText('My Cart (2)');
      });

      await test.step('Step 16: Open the cart using Check Out in the header', async () => {
        await page.locator('#minicart a.checkout').describe('Header Check Out link').click();
        await expect(page).toHaveURL(/\/cart$/);
        await expect(page.locator('#page-content > h1').describe('Cart page heading')).toHaveText('My Cart');
      });

      await test.step('Step 17: Check cart lines, variants, prices and quantities', async () => {
        const lines = page
          .locator('section#cart .row:has(input[id^="updates_"])')
          .describe('Product lines in the visible cart page');
        await expect(lines).toHaveCount(2);
        const grey = cartRow(page, GREY_JACKET.name);
        await expect(grey).toContainText(GREY_JACKET.price);
        await expect(cartQuantity(grey)).toHaveValue('1');
        const heels = cartRow(page, BLACK_HEELS.name);
        await expect(heels).toContainText(BLACK_HEELS.variant);
        await expect(heels).toContainText(BLACK_HEELS.price);
        await expect(cartQuantity(heels)).toHaveValue('1');
      });

      await test.step('Step 18: Check the cart total', async () => {
        await expect(page.locator('section#cart .cart.total').describe('Cart subtotal')).toContainText('£100.00');
      });

      await test.step('Step 19: Set Grey jacket quantity to 2', async () => {
        const greyQty = cartQuantity(cartRow(page, GREY_JACKET.name));
        await greyQty.fill('2');
        await expect(greyQty).toHaveValue('2');
      });

      await test.step('Step 20: Update the cart and verify recalculated totals', async () => {
        await page.locator('section#cart #update').describe('Update cart button').click();
        const grey = cartRow(page, GREY_JACKET.name);
        await expect(grey.locator('.total').describe('Grey jacket line total')).toContainText('£110.00');
        await expect(page.locator('section#cart .cart.total').describe('Updated cart total')).toContainText('£155.00');
        await expect(headerCart(page)).toHaveText('My Cart (3)');
      });

      await test.step('Step 21: Reload the cart and verify quantities and totals persist', async () => {
        await page.reload();
        const grey = cartRow(page, GREY_JACKET.name);
        await expect(grey.locator('.total').describe('Persisted Grey jacket line total')).toContainText('£110.00');
        await expect(cartQuantity(grey)).toHaveValue('2');
        await expect(page.locator('section#cart .cart.total').describe('Persisted cart total')).toContainText('£155.00');
        await expect(headerCart(page)).toHaveText('My Cart (3)');
        await expect(cartQuantity(cartRow(page, BLACK_HEELS.name))).toHaveValue('1');
      });

      await test.step('Step 22: Click CHECK OUT on the cart page', async () => {
        await page.locator('section#cart #checkout').describe('Cart page CHECK OUT button').click();
        await page.waitForURL(/^https:\/\/.*\/checkouts\//);
        await expect(page).toHaveURL(/^https:\/\/.*\/checkouts\//);
      });

      await test.step('Step 23: Check products and quantities in the checkout order summary', async () => {
        const checkout = checkoutSummary(page);
        await expect(checkout.orderSummaryHeading).toBeVisible();
        const grey = checkout.line(GREY_JACKET.name);
        await expect(grey.getByRole('cell', { name: 'Quantity 2', exact: true }).describe('Grey jacket checkout quantity')).toBeVisible();
        await expect(grey.getByRole('cell', { name: '£110.00', exact: true }).describe('Grey jacket checkout line amount')).toBeVisible();
        const heels = checkout.line(BLACK_HEELS.name);
        await expect(heels.getByRole('cell', { name: 'Quantity 1', exact: true }).describe('Black heels checkout quantity')).toBeVisible();
        await expect(heels.getByRole('cell', { name: /M \/ Red/ }).describe('Black heels checkout variant')).toBeVisible();
        await expect(heels.getByRole('cell', { name: '£45.00', exact: true }).describe('Black heels checkout line amount')).toBeVisible();
      });

      await test.step('Step 24: Check checkout Subtotal, Shipping and Total', async () => {
        const checkout = checkoutSummary(page);
        await expect(checkout.subtotal).toContainText('3 items');
        await expect(checkout.subtotal).toContainText('£155.00');
        await expect(checkout.shipping).toContainText('Enter shipping address');
        await expect(checkout.total).toContainText('GBP');
        await expect(checkout.total).toContainText('£155.00');
      });

      await test.step('Step 25: Verify checkout sections and Pay now visibility, then stop', async () => {
        for (const name of ['Contact', 'Delivery', 'Shipping method']) {
          await expect(page.getByRole('heading', { name }).describe(`${name} section heading in checkout`)).toBeVisible();
        }
        await expect(
          page.getByRole('heading', { name: /^(Payment|Pay with credit card)$/ }).describe('Payment section heading in checkout'),
        ).toBeVisible();
        await expect(page.getByRole('button', { name: 'Pay now' }).describe('Pay now button (observe only)')).toBeVisible();
      });
    } finally {
      await emptyCartViaPage(page);
    }
  });
});
