/**
 * Cart helpers shared by TC-05 and TC-08: the Grey jacket product, the store header, product and cart page
 * locators (each one produced by `playwright-cli generate-locator` on the live store), and the UI actions that
 * update and empty the cart.
 */
import type { Page } from '@playwright/test';
import { expect } from '../fixtures';

// ---- Test data (from the test cases) ----
export const GREY_JACKET = { path: '/products/grey-jacket', cartName: 'Grey jacket - Grey jacket', name: 'Grey jacket', price: 55 };
export const BLACK_HEELS = {
  path: '/products/black-heels',
  cartName: 'Black heels - M / Red',
  name: 'Black heels',
  price: 45,
  variantLabel: 'M / Red',
};
export const EMPTY_CART = 'It appears that your cart is currently empty!';
export const gbp = (amount: number) => new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' }).format(amount);

// ---- Locators ----
export const header = (page: Page) => ({
  checkOut: page.getByRole('link', { name: 'Check Out' }),
  // PW-LOC-12: generated as getByRole('link', { name: 'My Cart (0)' }); the count varies, so any count matches
  cart: page.getByRole('link', { name: /^My Cart \(\d+\)$/ }),
});

export const productPage = (page: Page) => ({
  // PW-LOC-10: the variant id exists only in the add-to-cart form's hidden <select name="id">; no role or label
  variantSelect: page.locator('select[name="id"]'),
  addToCart: page.getByRole('button', { name: 'Add to Cart' }),
  soldOut: page.getByRole('button', { name: 'Sold Out' }),
});

export const cartPage = (page: Page, variantId: string) => {
  const productLink = page.getByRole('link', { name: GREY_JACKET.cartName });
  return {
    productLink,
    // Generated as locator('#cart #updates_611945025'): the id carries the variant id. Scoped to #cart because
    // the hidden header cart panel has a second box with the same id.
    qty: page.locator(`#cart #updates_${variantId}`),
    // PW-LOC-16: generated as locator('div:nth-child(2) > .two.columns.total'); the cart rows are plain divs with
    // no role, label or test id, so this anchors on the Grey jacket row and its "total" cell instead.
    lineTotal: page.locator('#cart .row').filter({ has: productLink }).locator('.total'),
    total: page.getByRole('heading', { name: 'Total £' }),
    update: page.getByRole('button', { name: 'Update' }),
    // The CHECK OUT button under the products; the header's 'Check Out' is a link, so the role tells them apart
    checkOut: page.getByRole('button', { name: 'Check Out' }),
  };
};

export const mixedCartPage = (page: Page) => {
  const row = (cartName: string) => page.locator('#cart .row').filter({ has: page.getByRole('link', { name: cartName }) });
  return {
    heading: page.getByRole('heading', { name: 'My Cart' }),
    rows: page.locator('#cart').getByRole('link', { name: 'x', exact: true }),
    line: (cartName: string) => ({
      productLink: page.getByRole('link', { name: cartName }),
      qty: (variantId: string) => page.locator(`#cart #updates_${variantId}`),
      total: row(cartName).locator('.total'),
    }),
    total: page.getByRole('heading', { name: 'Total £' }),
    update: page.getByRole('button', { name: 'Update' }),
    checkOut: page.getByRole('button', { name: 'Check Out' }),
  };
};
export type CartPage = ReturnType<typeof cartPage>;

export const emptyCartMessage = (page: Page) => page.getByText('It appears that your cart is');
// Generated as getByRole('link', { name: 'x' }) (a cart line's remove link); exact so no other link can match
export const removeLinks = (page: Page) => page.locator('#cart').getByRole('link', { name: 'x', exact: true });

// ---- Helpers ----
/** The variant id from the product page's add-to-cart form (not guessed). */
export async function variantIdFromProductPage(page: Page, path: string): Promise<string> {
  await page.goto(path);
  return productPage(page).variantSelect.inputValue();
}

/** Empties the Qty box and types a value (fill replaces the content, like Ctrl+A, Delete, type). */
export async function typeQty(c: CartPage, value: string): Promise<void> {
  await expect(c.qty, 'Qty box present').toBeVisible();
  await c.qty.click();
  await c.qty.fill(value);
}

/** Clicks Update and waits for the cart page to reload; returns the status of the form post. */
export async function clickUpdate(page: Page, c: CartPage): Promise<number> {
  const post = page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/cart');
  const loaded = page.waitForEvent('load');
  await c.update.click();
  const status = (await post).status();
  await loaded;
  return status;
}

/** PW-DAT-03: empties the cart through the cart page (no cart API), also after a failed step. */
export async function emptyCartViaPage(page: Page): Promise<void> {
  if (new URL(page.url()).pathname !== '/cart') await page.goto('/cart');
  // Each remove link reloads the cart page; the guard stops a runaway loop
  for (let i = 0; i < 5 && (await removeLinks(page).count()) > 0; i++) {
    const loaded = page.waitForEvent('load');
    await removeLinks(page).first().click();
    await loaded;
  }
  await expect(emptyCartMessage(page), 'cart emptied').toContainText(EMPTY_CART);
}
