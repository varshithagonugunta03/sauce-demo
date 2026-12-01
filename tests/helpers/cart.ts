/**
 * Cart helpers shared by TC-05 and TC-08: the Grey jacket product, the store header, product and cart page
 * locators (each one produced by `playwright-cli generate-locator` on the live store), and the UI actions that
 * update and empty the cart.
 */
import type { Page } from '@playwright/test';
import { expect } from '../fixtures';

// ---- Test data (from the test cases) ----
export const GREY_JACKET = { path: '/products/grey-jacket', cartName: 'Grey jacket - Grey jacket', name: 'Grey jacket', price: 55 };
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

export const cartPage = (page: Page, variantId: string, sectionScoped = false, productName = GREY_JACKET.name) => {
  const cart = (sectionScoped ? page.locator('section#cart') : page.locator('#cart')).describe('Cart section');
  const row = cart.locator('.row').filter({ hasText: productName }).describe(`${productName} cart row`);
  const productLink = cart.getByRole('link', { name: GREY_JACKET.cartName }).describe('Grey jacket cart product link');
  return {
    productLink,
    // The variant id carries the quantity selector; sectionScoped avoids hidden drawer duplicates on TC-01.
    qty: (sectionScoped ? row.locator('input[id^="updates_"]') : cart.locator(`#updates_${variantId}`)).describe(`${productName} cart quantity input`),
    // Cart rows are plain divs with no role, label or test id, so anchor the total on the product row.
    lineTotal: row.locator('.total').describe(`${productName} cart line total`),
    total: sectionScoped ? cart.locator('.cart.total') : page.getByRole('heading', { name: 'Total £' }),
    update: sectionScoped ? cart.locator('#update') : page.getByRole('button', { name: 'Update' }),
    // The cart-page CHECK OUT control is distinct from the header's Check Out link.
    checkOut: sectionScoped ? cart.locator('#checkout') : page.getByRole('button', { name: 'Check Out' }),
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
