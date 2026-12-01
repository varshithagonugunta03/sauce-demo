import type { Page } from '@playwright/test';
import { test, expect } from './fixtures';
import { cartPage, clickUpdate, emptyCartViaPage, GREY_JACKET, typeQty } from './helpers/cart';

const productTiles = (page: Page) =>
  page.locator('#main a[id^="product-"]').describe('Product tiles in the main storefront content');
const productTile = (page: Page, name: string) =>
  productTiles(page)
    .filter({ has: page.locator('h3', { hasText: name }).describe(`${name} product tile heading`) })
    .describe(`${name} product tile selected by its displayed name`);
const cartRows = (page: Page) =>
  page.locator('section#cart .row:has(input[id^="updates_"])').describe('Product rows in the cart page section');
const cartRow = (page: Page, name: string) =>
  page.locator('section#cart .row').filter({ hasText: name }).describe(`${name} row in the cart page section`);
const cartQuantity = (page: Page, name: string) =>
  cartRow(page, name)
    .locator('input[id^="updates_"]')
    .describe(`${name} quantity input in the cart page section`);
const cartTotal = (page: Page) =>
  page.locator('section#cart .cart.total').describe('Cart total in the cart page section');
const cartLineTotal = (page: Page, name: string) =>
  page.locator('section#cart .row').filter({ hasText: name }).locator('.total').describe(`${name} line total in the cart page section`);
const cartCount = (page: Page) =>
  page.locator('#minicart a.toggle-drawer').describe('Header cart link showing the item count');
const catalogLink = (page: Page) =>
  page.locator('#main-menu').getByRole('link', { name: 'Catalog' }).describe('Catalog link in the main navigation');
const checkoutCost = (page: Page, label: string) => {
  const summary = page.getByRole('complementary').describe('Hosted checkout order summary');
  const table = summary.getByRole('table', { name: 'Cost summary' }).describe('Hosted checkout cost summary table');
  const rowHeader = page.getByRole('rowheader', { name: label, exact: true }).describe(`${label} cost summary row heading`);
  return table
    .getByRole('row')
    .filter({ has: rowHeader })
    .describe(`${label} row in the hosted checkout cost summary`)
    .getByRole('cell')
    .describe(`${label} value in the hosted checkout cost summary`);
};

test.describe('TC-01 Sauce Demo storefront, cart and hosted checkout', { tag: '@tc01' }, () => {
  test.use({ storageState: { cookies: [], origins: [] }, viewport: { width: 1280, height: 720 } });

  test('TC-01 steps 1-25: shop featured products, update cart and verify hosted checkout', async ({ page }) => {
    test.setTimeout(180_000);
    let greyCart: ReturnType<typeof cartPage> | undefined;

    try {
      await test.step('Step 1: Open the home page and verify the empty cart', async () => {
        await page.goto('/');
        await expect(page).toHaveTitle('Sauce Demo');
        await expect(cartCount(page)).toHaveText('My Cart (0)');
      });

      await test.step('Step 2: Verify the three featured products and prices', async () => {
        const featured = page.locator('#main a[id^="product-"]').describe('Featured product tiles on the home page');
        await expect(featured).toHaveCount(3);
        for (const [name, price] of [['Grey jacket', '£55.00'], ['Noir jacket', '£60.00'], ['Striped top', '£50.00']]) {
          const tile = featured
            .filter({ hasText: name })
            .describe(`${name} featured product tile`);
          await expect(tile.locator('h4').describe(`${name} featured product price`)).toContainText(price);
        }
      });

      await test.step('Steps 3-5: Open Catalog and verify all products and sold-out badges', async () => {
        await catalogLink(page).click();
        await expect(page).toHaveURL(/\/collections\/all/);
        await expect(page.locator('#page-content > h1').describe('Catalog page Products heading')).toHaveText('Products');
        await expect(productTiles(page)).toHaveCount(7);
        const soldOutNames = page
          .locator('#main a[id^="product-"]:has(.sold-out) h3')
          .describe('Names of products marked sold out in Catalog');
        await expect(soldOutNames).toHaveText(['Brown Shades', 'White sandals']);
      });

      await test.step('Steps 6-10: Open Black heels and select size M in Red', async () => {
        await productTile(page, 'Black heels').click();
        await expect(page).toHaveTitle('Black heels – Sauce Demo');
        await expect(page.locator('#product-price .product-price').describe('Black heels product price')).toHaveText('£45.00');
        const breadcrumb = page.locator('#breadcrumb').describe('Black heels breadcrumb');
        await expect(breadcrumb).toContainText('Home');
        await expect(breadcrumb).toContainText('Black heels');
        const size = page.getByLabel('Size').describe('Black heels size selector');
        await expect(size.locator('option').describe('Available Black heels size options')).toHaveText(['S', 'M', 'L']);
        const color = page.getByLabel('Color').describe('Black heels color selector');
        await expect(color.locator('option').describe('Available Black heels color options')).toHaveText(['Red']);
        await size.selectOption('M');
        await expect(page.locator('#product-select option:checked').describe('Selected Black heels variant option')).toHaveText('M / Red - £45.00');
      });

      await test.step('Steps 11-12: Add Black heels and observe the header cart count', async () => {
        const add = page.locator('#add').describe('Black heels Add to Cart control');
        await add.click();
        await expect(add).toBeDisabled();
        await expect(add).toBeEnabled();
        await expect.soft(cartCount(page), 'Known cart confirmation observation after adding Black heels').toHaveText('My Cart (1)');
      });

      await test.step('Steps 13-15: Return to Catalog and add Grey jacket', async () => {
        await catalogLink(page).click();
        await expect(productTiles(page)).toHaveCount(7);
        await productTile(page, 'Grey jacket').click();
        await expect(page).toHaveTitle('Grey jacket – Sauce Demo');
        await expect(page.locator('#product-price .product-price').describe('Grey jacket product price')).toHaveText('£55.00');
        await page.locator('#add').describe('Grey jacket Add to Cart control').click();
        await expect(cartCount(page)).toHaveText('My Cart (2)');
      });

      await test.step('Steps 16-18: Open the cart and verify both product lines and the £100.00 total', async () => {
        await page.locator('#minicart a.checkout').describe('Header Check Out link to the cart page').click();
        await expect(page).toHaveURL(/\/cart$/);
        await expect(page.locator('#page-content > h1').describe('Cart page My Cart heading')).toHaveText('My Cart');
        await expect(cartRows(page)).toHaveCount(2);
        await expect(cartRow(page, 'Grey jacket')).toContainText('£55.00');
        await expect(cartQuantity(page, 'Grey jacket')).toHaveValue('1');
        const greyQuantityId = await cartQuantity(page, GREY_JACKET.name).getAttribute('id');
        if (!greyQuantityId) throw new Error('Grey jacket quantity input has no id');
        greyCart = cartPage(page, greyQuantityId.replace('updates_', ''), true, GREY_JACKET.name);
        await expect(cartRow(page, 'Black heels')).toContainText('M / Red');
        await expect(cartRow(page, 'Black heels')).toContainText('£45.00');
        await expect(cartQuantity(page, 'Black heels')).toHaveValue('1');
        await expect(cartTotal(page)).toContainText('£100.00');
      });

      await test.step('Steps 19-20: Set Grey jacket quantity to two and verify updated totals', async () => {
        if (!greyCart) throw new Error('Grey jacket cart controls were not initialized');
        await typeQty(greyCart, '2');
        await expect(cartQuantity(page, 'Grey jacket')).toHaveValue('2');
        expect(await clickUpdate(page, greyCart)).toBeLessThan(400);
        await expect(cartLineTotal(page, GREY_JACKET.name)).toContainText('£110.00');
        await expect(cartTotal(page)).toContainText('£155.00');
        await expect(cartCount(page)).toHaveText('My Cart (3)');
      });

      await test.step('Step 21: Reload the cart and confirm quantities and totals persist', async () => {
        await page.reload();
        await expect(cartRows(page)).toHaveCount(2);
        await expect(cartQuantity(page, 'Grey jacket')).toHaveValue('2');
        await expect(cartLineTotal(page, GREY_JACKET.name)).toContainText('£110.00');
        await expect(cartQuantity(page, 'Black heels')).toHaveValue('1');
        await expect(cartTotal(page)).toContainText('£155.00');
        await expect(cartCount(page)).toHaveText('My Cart (3)');
      });

      await test.step('Step 22: Continue to Shopify hosted checkout', async () => {
        await page.locator('section#cart #checkout').describe('CHECK OUT button inside the cart page section').click();
        await expect(page).toHaveURL(/^https:\/\/.*\/checkouts\//, { timeout: 30_000 });
      });

      await test.step('Steps 23-24: Verify hosted checkout products and order totals', async () => {
        const summaryToggle = page.getByRole('button', { name: /order summary/i }).describe('Hosted checkout order summary toggle');
        if (await summaryToggle.isVisible()) await summaryToggle.click();
        const summary = page.getByRole('complementary').describe('Hosted checkout order summary');
        await expect(summary).toBeVisible({ timeout: 30_000 });
        const shoppingCart = summary.getByRole('table', { name: 'Shopping cart' }).describe('Hosted checkout product summary table');
        const greyLine = shoppingCart.getByRole('row').filter({ hasText: 'Grey jacket' }).describe('Grey jacket line in hosted checkout summary');
        await expect(greyLine).toContainText('£110.00');
        await expect(greyLine).toContainText('2');
        const heelsLine = shoppingCart.getByRole('row').filter({ hasText: 'Black heels' }).describe('Black heels line in hosted checkout summary');
        await expect(heelsLine).toContainText('M / Red');
        await expect(checkoutCost(page, 'Subtotal')).toContainText('3 items');
        await expect(checkoutCost(page, 'Subtotal')).toContainText('£155.00');
        await expect(checkoutCost(page, 'Shipping')).toContainText('Enter shipping address');
        await expect(checkoutCost(page, 'Total')).toContainText('GBP');
        await expect(checkoutCost(page, 'Total')).toContainText('£155.00');
      });

      await test.step('Step 25: Verify checkout sections and stop before entering information or paying', async () => {
        await expect(page.getByRole('heading', { name: 'Contact' }).describe('Hosted checkout Contact section heading')).toBeVisible();
        await expect(page.getByRole('heading', { name: 'Delivery' }).describe('Hosted checkout Delivery section heading')).toBeVisible();
        await expect(page.getByRole('heading', { name: 'Shipping method' }).describe('Hosted checkout Shipping method section heading')).toBeVisible();
        await expect(page.getByRole('region', { name: 'Payment' }).describe('Hosted checkout Payment section')).toBeVisible();
        await expect(page.getByRole('button', { name: 'Pay now' }).describe('Hosted checkout Pay now button')).toBeVisible();
      });
    } finally {
      await page.goto('https://sauce-demo.myshopify.com/cart');
      await emptyCartViaPage(page);
    }
  });
});
