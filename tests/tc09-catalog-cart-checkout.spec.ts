import type { Page } from '@playwright/test';
import { test, expect } from './fixtures';
import {
  cartPage,
  emptyCartViaPage,
  gbp,
  header,
  productPage,
  removeLinks,
  typeQty,
  clickUpdate,
} from './helpers/cart';
import { blockOrderCompletion } from './helpers/checkout-safety';

const catalog = (page: Page) => ({
  catalogLink: page.getByRole('link', { name: 'Catalog' }).describe('Catalog navigation link'),
  heading: page.getByRole('heading', { name: 'Products' }).describe('Catalog Products heading'),
  productTiles: page
    .getByRole('link')
    .filter({ has: page.getByRole('heading', { level: 3 }).describe('Catalog product-name heading inside a product tile') })
    .describe('Catalog product tiles containing product-name headings'),
  greyJacket: page
    .getByRole('link', { name: 'Grey jacket Grey jacket £' })
    .describe('Grey jacket featured and catalog product tile'),
  cartCount: header(page).cart,
  noirJacket: page
    .getByRole('link', { name: 'Noir jacket Noir jacket £' })
    .describe('Noir jacket featured product tile'),
  stripedTop: page
    .getByRole('link', { name: 'Striped top Striped top £' })
    .describe('Striped top featured product tile'),
  brownShades: page
    .getByRole('link', { name: 'Sold Out Brown Shades Brown' })
    .describe('Sold-out Brown Shades product tile'),
  whiteSandals: page
    .getByRole('link', { name: 'Sold Out White sandals White' })
    .describe('Sold-out White sandals product tile'),
  soldOutTiles: page
    .getByRole('link', { name: /^Sold Out / })
    .describe('All catalog product tiles marked Sold Out'),
  blackHeels: page
    .getByRole('link', { name: 'Black heels Black heels £' })
    .describe('Black heels catalog product tile'),
});

const blackHeelsPage = (page: Page) => ({
  price: page.getByRole('heading', { name: '£' }).describe('Black heels product price'),
  breadcrumb: page.locator('#breadcrumb').describe('Black heels breadcrumb navigation'),
  size: page.getByLabel('Size').describe('Black heels size selector'),
  sizeOptions: page.getByLabel('Size').getByRole('option').describe('Available Black heels size options'),
  color: page.getByLabel('Color').describe('Black heels color selector'),
  colorOptions: page.getByLabel('Color').getByRole('option').describe('Available Black heels color options'),
  variant: page.locator('select[name="id"]').describe('Selected Black heels variant ID'),
});

const greyJacketPage = (page: Page) => ({
  price: page.getByRole('heading', { name: '£' }).describe('Grey jacket product price'),
  variant: page.locator('select[name="id"]').describe('Selected Grey jacket variant ID'),
});

const checkoutSummary = (page: Page) => {
  const complementary = page.getByRole('complementary').describe('Checkout order summary sidebar');
  const shoppingCart = complementary
    .getByRole('table', { name: 'Shopping cart' })
    .describe('Checkout shopping cart order summary table');
  const costSummary = complementary
    .getByRole('table', { name: 'Cost summary' })
    .describe('Checkout cost summary table');
  const subtotalHeader = page
    .getByRole('rowheader', { name: /^Subtotal(\s*·\s*\d+\s+items?)?$/ })
    .describe('Checkout subtotal row header and item count');
  const costRow = (name: string, description: string) =>
    costSummary
      .getByRole('row')
      .filter({ has: page.getByRole('rowheader', { name, exact: true }).describe(`${description} row header`) })
      .describe(`${description} row`);
  return {
    orderHeading: complementary.getByRole('heading', { name: 'Order summary' }).describe('Checkout Order summary heading'),
    shoppingCart,
    greyRow: shoppingCart.getByRole('row').filter({ hasText: 'Grey jacket' }).describe('Grey jacket checkout order row'),
    heelsRow: shoppingCart.getByRole('row').filter({ hasText: 'Black heels' }).describe('Black heels checkout order row'),
    costSummary,
    subtotalHeader,
    subtotalRow: costSummary
      .getByRole('row')
      .filter({ has: subtotalHeader })
      .describe('Checkout subtotal amount row'),
    shippingRow: costRow('Shipping', 'Checkout shipping'),
    totalRow: costRow('Total', 'Checkout total'),
  };
};

test.describe('TC-09 Catalog to cart to checkout summary', { tag: '@tc09' }, () => {
  test.use({ storageState: { cookies: [], origins: [] }, viewport: { width: 1280, height: 720 } });

  test('Catalog products, variant selection, cart quantities, and checkout summary', async ({ page }) => {
    test.setTimeout(180_000);
    await blockOrderCompletion(page);
    const cartCount = header(page).cart;

    try {
      await test.step('Start with an empty guest cart', async () => {
        await emptyCartViaPage(page);
        await expect(header(page).cart).toHaveText('My Cart (0)');
        await page.goto('/');
      });

      await test.step('Verify the home header and featured product tiles', async () => {
        await expect(cartCount).toHaveText('My Cart (0)');
        await expect(catalog(page).greyJacket).toContainText('£55.00');
        await expect(catalog(page).noirJacket).toContainText('£60.00');
        await expect(catalog(page).stripedTop).toContainText('£50.00');
      });

      await test.step('Open Catalog and verify product count and sold-out tiles', async () => {
        await catalog(page).catalogLink.click();
        await expect(catalog(page).heading).toBeVisible();
        await expect(catalog(page).productTiles).toHaveCount(7);
        await expect(catalog(page).brownShades).toBeVisible();
        await expect(catalog(page).whiteSandals).toBeVisible();
        await expect(catalog(page).soldOutTiles).toHaveCount(2);
      });

      let heelsId = '';
      await test.step('Select Black heels size M and color Red', async () => {
        await catalog(page).blackHeels.click();
        const heels = blackHeelsPage(page);
        await expect(heels.price).toHaveText('£45.00');
        await expect(heels.breadcrumb).toHaveText('Home — Black heels');
        await expect(heels.sizeOptions).toHaveText(['S', 'M', 'L']);
        const colorOptions = await heels.colorOptions.allTextContents();
        test.info().annotations.push({ type: 'D-03 color options', description: colorOptions.join(', ') });
        await expect(heels.addToCart).toBeDisabled();
        await heels.size.selectOption({ label: 'M' });
        await heels.color.selectOption({ label: 'Red' });
        await expect(heels.variant).not.toHaveValue('');
        heelsId = await heels.variant.inputValue();
        await expect(heels.addToCart).toBeEnabled();
      });

      await test.step('Add Black heels and confirm the cart count', async () => {
        const heels = blackHeelsPage(page);
        await productPage(page).addToCart.click();
        const confirmation = page
          .getByRole('alert')
          .or(page.getByRole('status'))
          .or(page.locator('#drawer'))
          .or(page.getByText(/added to (your )?cart/i))
          .filter({ visible: true })
          .describe('Visible confirmation that Black heels were added to the cart');
        await expect(confirmation.first()).toBeVisible();
        await expect(cartCount).toHaveText('My Cart (1)');
      });

      let greyId = '';
      await test.step('Return to Catalog and add one Grey jacket', async () => {
        await catalog(page).catalogLink.click();
        await expect(catalog(page).heading).toBeVisible();
        await expect(catalog(page).productTiles).toHaveCount(7);
        await catalog(page).greyJacket.click();
        const grey = greyJacketPage(page);
        await expect(grey.price).toHaveText('£55.00');
        await expect(grey.variant).not.toHaveValue('');
        greyId = await grey.variant.inputValue();
        await productPage(page).addToCart.click();
        await expect(cartCount).toHaveText('My Cart (2)');
      });

      let greyCart!: ReturnType<typeof cartPage>;
      await test.step('Open the cart and verify both product lines and quantities', async () => {
        await header(page).checkOut.click();
        await page.waitForURL(/\/cart$/);
        greyCart = cartPage(page, greyId);
        const cartLines = removeLinks(page);
        const greyLink = greyCart.productLink;
        const heelsLink = page
          .getByRole('link', { name: 'Black heels - M / Red' })
          .describe('Black heels M / Red cart line link');
        const greyQty = greyCart.qty;
        const heelsQty = cartPage(page, heelsId).qty;
        const greyTotal = greyCart.lineTotal;
        const heelsTotal = page
          .locator('#cart .row')
          .filter({ has: heelsLink.describe('Black heels cart line link used to locate its row') })
          .locator('.total')
          .describe('Black heels cart line total');
        await expect(page.getByRole('heading', { name: 'My Cart' }).describe('My Cart page heading')).toBeVisible();
        await expect(cartLines).toHaveCount(2);
        await expect(greyLink).toBeVisible();
        await expect(greyQty).toHaveValue('1');
        await expect(greyTotal).toHaveText(gbp(55));
        await expect(heelsLink).toBeVisible();
        await expect(heelsQty).toHaveValue('1');
        await expect(heelsTotal).toHaveText(gbp(45));
        await expect(greyCart.total).toHaveText(`Total ${gbp(100)}`);
      });

      await test.step('Update Grey jacket quantity to two and verify the cart totals', async () => {
        await typeQty(greyCart, '2');
        await clickUpdate(page, greyCart);
        await expect(greyCart.qty).toHaveValue('2');
        await expect(cartPage(page, heelsId).qty).toHaveValue('1');
        await expect(greyCart.lineTotal).toHaveText(gbp(110));
        await expect(greyCart.total).toHaveText(`Total ${gbp(155)}`);
        await expect(header(page).cart).toHaveText('My Cart (3)');
      });

      await test.step('Proceed to checkout and verify the order and cost summaries', async () => {
        await greyCart.checkOut.click();
        await page.waitForURL(/\/checkouts\//);
        const summary = checkoutSummary(page);
        await expect(summary.orderHeading).toBeVisible();
        await expect(summary.shoppingCart).toBeVisible();
        await expect(summary.greyRow.getByRole('cell', { name: 'Quantity 2', exact: true }).describe('Grey jacket checkout quantity two')).toBeVisible();
        await expect(summary.greyRow.getByRole('cell', { name: '£110.00', exact: true }).describe('Grey jacket checkout line amount')).toBeVisible();
        await expect(summary.heelsRow.getByText('M / Red').describe('Black heels selected checkout variant')).toBeVisible();
        await expect(summary.heelsRow.getByRole('cell', { name: 'Quantity 1', exact: true }).describe('Black heels checkout quantity one')).toBeVisible();
        await expect(summary.heelsRow.getByRole('cell', { name: '£45.00', exact: true }).describe('Black heels checkout line amount')).toBeVisible();
        await expect(summary.subtotalHeader).toHaveText('Subtotal · 3 items');
        await expect(summary.subtotalRow.getByRole('cell').describe('Checkout subtotal amount')).toHaveText('£155.00');
        await expect(summary.shippingRow.getByRole('cell').describe('Checkout shipping address prompt')).toHaveText('Enter shipping address', { useInnerText: true });
        await expect(summary.totalRow.getByRole('cell').describe('Checkout total amount')).toHaveText('GBP £155.00', { useInnerText: true });
      });

      await test.step('Verify checkout sections and Pay now visibility without paying', async () => {
        for (const name of ['Contact', 'Delivery', 'Shipping method', 'Pay with credit card']) {
          await expect(page.getByRole('heading', { name }).describe(`Checkout ${name} section heading`)).toBeVisible();
        }
        await expect(page.getByRole('button', { name: 'Pay now £' }).describe('Pay now button shown but not activated')).toBeVisible();
      });
    } finally {
      await emptyCartViaPage(page);
      await expect(header(page).cart).toHaveText('My Cart (0)');
    }
  });
});
