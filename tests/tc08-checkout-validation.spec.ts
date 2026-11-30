/**
 * TC-08 – Checkout form validation (stops before payment)
 * Source: Sauce_Demo_E2E_Test_Cases.pdf (updated 28 Nov 2026), pages 16-17.
 * Preconditions: guest user; Grey jacket x1 in the cart; never real card details; never 'Pay now' with a valid form.
 * One test walks the 24 steps on one cart and one checkout, with one test.step per PDF step.
 *
 * SAFETY - these come before everything else:
 *  1. 'Pay now' is clicked only by clickPayNowOnInvalidForm(), only for steps 6 and 10, and only after it has found
 *     a required field that is empty or marked invalid; otherwise it throws without clicking.
 *  2. A page.route safety net (helpers/checkout-safety.ts), registered before the first page load, aborts the
 *     checkout's order-placing request (GraphQL mutation SubmitForCompletion) and logs every request it aborts.
 *  3. Nothing is ever typed into the card fields; step 21 is skipped (manual - card field).
 *  4. Step 16 does not click 'Pay now' (the form is otherwise valid by then).
 *  5. No key is pressed anywhere in the checkout: Enter in a field submits the form just like 'Pay now'.
 */
import type { Locator, Page } from '@playwright/test';
import { test, expect } from './fixtures';
import {
  GREY_JACKET,
  EMPTY_CART,
  gbp,
  header,
  productPage,
  cartPage,
  emptyCartMessage,
  variantIdFromProductPage,
  typeQty,
  clickUpdate,
  emptyCartViaPage,
} from './helpers/cart';
import { blockOrderCompletion } from './helpers/checkout-safety';

// Off unless enabled in this project's .env (loaded by playwright.config.ts).
test.skip(process.env.ALLOW_CHECKOUT_FORM_TESTS !== 'true', 'ALLOW_CHECKOUT_FORM_TESTS is not true in .env');

// ---- Test data (from the test case; Grey jacket is in helpers/cart.ts) ----
const INVALID_EMAIL = 'abc'; // step 7
const CONTACT_EMAIL = 'test@example.com'; // step 8
const COUNTRY = 'United Kingdom'; // step 9
const INVALID_POSTCODE = 'XXXX'; // step 10
const DELIVERY = { lastName: 'Tester', address: '10 Downing Street', city: 'London', postcode: 'SW1A 2AA' }; // step 11
const SHIPPING = { name: 'Standard Shipping', price: 10 }; // step 12 notes: only option, auto-selected
const INVALID_DISCOUNT = 'INVALID123'; // step 13
const PHONE_LETTERS = 'abc'; // step 16
const NEW_QTY = 2; // step 18
// Messages from the PDF's actual results (steps 7, 10, 13)
const INVALID_EMAIL_ERROR = 'Enter a valid email';
const INVALID_POSTCODE_ERROR = 'Enter a valid ZIP / postal code for United Kingdom';
const INVALID_DISCOUNT_ERROR = 'Enter a valid discount code';
// PW-LOC-03 unconfirmed: the card-field errors only appear after 'Pay now' (step 6), which inspection never clicks.
// Wording taken from the checkout's own JS bundle (checkout-web assets); the PDF says "4 card fields".
const CARD_FIELD_ERRORS: (string | RegExp)[] = [
  'Enter a card number',
  'Enter a valid expiration date',
  'Enter the CVV or security code on your card',
  /^Enter your name exactly as it.s written on your card$/, // the store uses a curly apostrophe
];

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** The summary's Total cell reads "GBP" and the amount in separate elements. */
const totalText = (amount: number) => new RegExp(`GBP\\s*${escapeRegExp(gbp(amount))}`);

// ---- Locators: store header, product and cart pages are in helpers/cart.ts ----

// ---- Locators: Shopify checkout (confirmed with playwright-cli on the live checkout, 1280px wide) ----
const checkout = (page: Page) => {
  // On a wide window the order summary is the right-hand column; no 'Order summary' toggle exists at 1280px
  const summary = page.getByRole('complementary');
  const costCell = (row: string) =>
    summary
      .getByRole('table', { name: 'Cost summary' })
      .getByRole('row')
      .filter({ has: page.getByRole('rowheader', { name: row, exact: true }) })
      .getByRole('cell');
  return {
    // The shopping-bag icon at the top right, next to 'Sauce Demo'
    cartIcon: page.getByRole('banner').getByRole('link', { name: 'Cart' }),
    heading: (name: string) => page.getByRole('main').getByRole('heading', { name, exact: true }),
    email: page.getByRole('textbox', { name: 'Email' }),
    newsletter: page.getByRole('checkbox', { name: 'Email me with news and offers' }),
    country: page.getByRole('combobox', { name: 'Country/Region' }),
    lastName: page.getByRole('textbox', { name: 'Last name' }),
    address: page.getByRole('combobox', { name: 'Address' }),
    city: page.getByRole('textbox', { name: 'City' }),
    // PW-LOC-12: the label follows the country: 'PIN code' for India (the store's default here), 'Postcode' for the UK
    postcode: page.getByRole('textbox', { name: /^(PIN code|Postcode)$/ }),
    ukPostcode: page.getByRole('textbox', { name: 'Postcode', exact: true }),
    pinCode: page.getByRole('textbox', { name: 'PIN code', exact: true }),
    state: page.getByRole('combobox', { name: 'State' }),
    phone: page.getByRole('textbox', { name: 'Phone (optional)' }),
    shippingMethods: page.getByRole('group', { name: 'Choose a shipping method' }),
    payment: page.getByRole('region', { name: 'Payment' }),
    orderSummary: summary.getByRole('heading', { name: 'Order summary' }),
    // PW-LOC-12: one summary row per product, found by its name
    line: (name: string) => summary.getByRole('table', { name: 'Shopping cart' }).getByRole('row').filter({ hasText: name }),
    subtotal: costCell('Subtotal'),
    shipping: costCell('Shipping'),
    total: costCell('Total'),
    discountCode: summary.getByRole('textbox', { name: 'Discount code' }),
    applyDiscount: summary.getByRole('button', { name: 'Apply Discount Code' }),
  };
};
type Checkout = ReturnType<typeof checkout>;

// =====================================================================================================
// SAFETY 1 - 'Pay now'
// Only clickPayNowOnInvalidForm() clicks it; expectPayNowPresent() only looks at it. No other code uses it.
// =====================================================================================================
// The button's name includes the amount, e.g. "Pay now £110.00"
const payNowButton = (page: Page) => page.getByRole('button', { name: /^Pay now/ });

/** Steps 5 and 22: 'Pay now' is on the page. Looks only; never clicks. */
async function expectPayNowPresent(page: Page, message: string): Promise<void> {
  await expect.soft(payNowButton(page), message).toBeVisible();
}

type PayNowStep = 6 | 10;
const PAY_NOW_STEPS: readonly number[] = [6, 10];

/**
 * The only code that clicks 'Pay now'. Before clicking it reads the required contact and delivery fields and
 * throws, without clicking, unless at least one is empty or marked invalid (aria-invalid="true").
 * Card fields are left out on purpose: they are always empty here (nothing is typed into them), so counting them
 * would make the check pass every time.
 */
async function clickPayNowOnInvalidForm(page: Page, step: PayNowStep): Promise<string[]> {
  // The type allows only 6 and 10; this also stops a cast or a JS caller
  if (!PAY_NOW_STEPS.includes(step)) {
    throw new Error(`SAFETY: 'Pay now' may only be clicked in steps 6 and 10, not step ${step}`);
  }
  const c = checkout(page);
  const required: [string, Locator][] = [
    ['Email', c.email],
    ['Last name', c.lastName],
    ['Address', c.address],
    ['City', c.city],
    ['Postcode', c.postcode],
  ];
  const notValid: string[] = [];
  for (const [label, field] of required) {
    // A field the guard can't read unambiguously never counts as empty or invalid
    if ((await field.count()) !== 1) continue;
    const value = (await field.inputValue()).trim();
    if (value === '') notValid.push(`${label} empty`);
    else if ((await field.getAttribute('aria-invalid')) === 'true') notValid.push(`${label} invalid ('${value}')`);
  }
  if (notValid.length === 0) {
    throw new Error(
      `SAFETY: refusing to click 'Pay now' in step ${step}: every required field is filled and none is marked invalid`,
    );
  }
  test.info().annotations.push({
    type: 'safety',
    description: `Step ${step}: 'Pay now' clicked with the form not valid: ${notValid.join(', ')}`,
  });
  await payNowButton(page).click();
  return notValid;
}

// SAFETY 2 - the network safety net, blockOrderCompletion(), is in helpers/checkout-safety.ts; its self-test is
// tests/checkout-safety-net.spec.ts (@safety).

// ---- Helpers (the shared cart actions are in helpers/cart.ts) ----
/** A field shows an error: the checkout sets aria-invalid and links the message with aria-describedby. */
async function expectFieldError(field: Locator, label: string, message: string | RegExp, timeout?: number): Promise<void> {
  await expect.soft(field, `${label}: marked invalid`).toHaveAttribute('aria-invalid', 'true', { timeout });
  await expect.soft(field, `${label}: error message`).toHaveAccessibleDescription(message, { timeout });
}

/** "Click outside the box": a click on a section heading, which is not a control. */
async function clickOutside(c: Checkout, heading: string): Promise<void> {
  await c.heading(heading).click();
}

/** Waits for the checkout form after the cart's CHECK OUT button. */
async function waitForCheckout(page: Page, c: Checkout): Promise<void> {
  await page.waitForURL(/\/checkouts\//);
  // PW-RUN-08: the checkout is a client-side app that took ~5 s to render the form during inspection
  await expect(c.email, 'checkout form loaded').toBeVisible({ timeout: 30_000 });
}

test.describe('TC-08 Checkout form validation (stops before payment)', { tag: '@tc08' }, () => {
  // Precondition: guest user. Wide window, so the order summary shows on the right without 'Order summary'.
  test.use({ storageState: { cookies: [], origins: [] }, viewport: { width: 1280, height: 720 } });

  test('TC-08 steps 1-24: checkout form validation, never placing an order', async ({ page }) => {
    // PW-RUN-08: one test walks 24 steps over two checkout loads and three cart-page reloads
    test.setTimeout(180_000);

    // SAFETY 2: registered before the first page load
    const net = await blockOrderCompletion(page);
    const c = checkout(page);

    try {
      // Every step below uses this cart
      const myCart = await test.step("Step 1: Grey jacket -> Add to Cart -> 'Check Out' in the header -> CHECK OUT under the products", async () => {
        const cart = cartPage(page, await variantIdFromProductPage(page, GREY_JACKET.path));
        await productPage(page).addToCart.click();
        // Hard: the add must land before leaving the page (leaving at once left the cart empty during inspection)
        await expect(header(page).cart).toHaveText('My Cart (1)');
        await header(page).checkOut.click();
        await page.waitForURL(/\/cart$/);
        await expect.soft(cart.productLink, 'Grey jacket in the cart').toBeVisible();
        await expect.soft(cart.qty, 'Grey jacket Qty 1').toHaveValue('1');
        await cart.checkOut.click();
        await waitForCheckout(page, c);
        // Shopify checkout opens
        await expect.soft(page).toHaveTitle(/^Checkout - /);
        return cart;
      });

      await test.step('Step 2: Check the address bar', async () => {
        // HTTPS; path contains /checkouts/
        await expect.soft(page).toHaveURL(/^https:\/\/[^/]+\/checkouts\//);
      });

      await test.step('Step 3: Find the order summary on the right and check the products and totals', async () => {
        await expect.soft(c.orderSummary, 'order summary visible without opening it').toBeVisible();
        const line = c.line(GREY_JACKET.name);
        await expect.soft(line.getByRole('cell', { name: 'Quantity 1', exact: true }), 'Grey jacket x1').toBeVisible();
        await expect.soft(line.getByRole('cell', { name: gbp(55), exact: true }), 'Grey jacket £55.00').toBeVisible();
        await expect.soft(c.subtotal, 'Subtotal').toHaveText(gbp(55));
        await expect.soft(c.total, 'Total').toHaveText(totalText(55));
      });

      await test.step("Step 4: In the order summary, find the 'Shipping' line", async () => {
        // useInnerText: the cell also holds a hidden screen-reader copy of its text, which textContent includes
        await expect.soft(c.shipping, 'Shipping line').toHaveText('Enter shipping address', { useInnerText: true });
      });

      await test.step('Step 5: Check the headings on the left', async () => {
        for (const name of ['Contact', 'Delivery', 'Shipping method', 'Pay with credit card']) {
          await expect.soft(c.heading(name), `heading '${name}'`).toBeVisible();
        }
        await expectPayNowPresent(page, "'Pay now' at the bottom");
      });

      await test.step("Step 6: Leave every field empty, scroll down, click 'Pay now'", async () => {
        const fields: [string, Locator][] = [
          ['Email', c.email],
          ['Last name', c.lastName],
          ['Address', c.address],
          ['City', c.city],
          ['Postcode', c.postcode],
        ];
        for (const [label, field] of fields) await expect.soft(field, `${label} starts empty`).toHaveValue('');
        const notValid = await clickPayNowOnInvalidForm(page, 6);
        test.info().annotations.push({ type: 'site', description: `Step 6: not valid before 'Pay now': ${notValid.join(', ')}` });
        // Red errors under the empty fields (every checkout field message starts "Enter", e.g. "Enter a city")
        for (const [label, field] of fields) await expectFieldError(field, label, /Enter /);
        for (const message of CARD_FIELD_ERRORS) {
          await expect.soft(c.payment.getByText(message), `card field error: ${message}`).toBeVisible();
        }
        // Nothing charged: still on the checkout, not on an order or thank-you page
        await expect.soft(page).toHaveURL(/\/checkouts\/(?!.*(thank[-_]you|processing))/);
        await expectPayNowPresent(page, "still on the checkout with 'Pay now'");
      });

      await test.step('Step 7: In Email type an invalid email, then click outside the box', async () => {
        await c.email.fill(INVALID_EMAIL);
        await clickOutside(c, 'Contact');
        await expectFieldError(c.email, 'Email', INVALID_EMAIL_ERROR);
      });

      await test.step('Step 8: Empty the Email box and type a test email', async () => {
        await c.email.fill(CONTACT_EMAIL);
        // Click outside as in step 7, so the field is checked again
        await clickOutside(c, 'Contact');
        // Email error clears
        await expect.soft(c.email, 'Email no longer marked invalid').not.toHaveAttribute('aria-invalid', 'true');
        await expect.soft(c.email, 'Email error message gone').toHaveAccessibleDescription('');
      });

      await test.step('Step 9: Change Country/Region', async () => {
        test.info().annotations.push({
          type: 'site',
          description: `Step 9 before: country ${await c.country.inputValue()}, State box ${await c.state.count()}, PIN code box ${await c.pinCode.count()}`,
        });
        await c.country.selectOption(COUNTRY);
        // Fields change to UK format (Postcode shown, no State)
        await expect.soft(c.country).toHaveValue('GB');
        await expect.soft(c.ukPostcode, 'Postcode shown').toBeVisible();
        await expect.soft(c.state, 'no State').toHaveCount(0);
        await expect.soft(c.pinCode, 'no PIN code').toHaveCount(0);
      });

      await test.step("Step 10: In Postcode type an invalid postcode, then click 'Pay now'", async () => {
        await c.postcode.fill(INVALID_POSTCODE);
        const notValid = await clickPayNowOnInvalidForm(page, 10);
        test.info().annotations.push({ type: 'site', description: `Step 10: not valid before 'Pay now': ${notValid.join(', ')}` });
        // PW-LOC-03 unconfirmed: this error only appears after 'Pay now' (a blur shows nothing); same
        // aria-invalid / aria-describedby pattern as the Email error confirmed in step 7, wording from the PDF
        await expectFieldError(c.postcode, 'Postcode', INVALID_POSTCODE_ERROR);
        // Nothing ordered: still on the checkout
        await expect.soft(page).toHaveURL(/\/checkouts\/(?!.*(thank[-_]you|processing))/);
      });

      await test.step('Step 11: Fill in Last name, Address, City and Postcode', async () => {
        await c.lastName.fill(DELIVERY.lastName);
        await c.address.fill(DELIVERY.address);
        await c.city.fill(DELIVERY.city);
        await c.postcode.fill(DELIVERY.postcode);
        await clickOutside(c, 'Shipping method');
        // Delivery options appear under 'Shipping method'
        // PW-RUN-08: the options come from a server round trip after the address changes (~2-4 s during inspection)
        await expect.soft(c.shippingMethods, 'delivery options').toBeVisible({ timeout: 15_000 });
      });

      // From here the contact and delivery details are complete and valid: 'Pay now' is not clicked again

      await test.step("Step 12: Under 'Shipping method', select a delivery option", async () => {
        // Standard Shipping is the only option and is selected automatically; it has no radio button to click
        await expect.soft(c.shippingMethods.getByRole('heading', { name: SHIPPING.name }), SHIPPING.name).toBeVisible();
        // Shipping cost shown in the summary; Total updates (values from the PDF's step 12 notes)
        await expect.soft(c.shipping, 'Shipping cost').toHaveText(gbp(SHIPPING.price), { useInnerText: true });
        await expect.soft(c.total, 'Total incl. shipping').toHaveText(totalText(55 + SHIPPING.price));
      });

      await test.step("Step 13: Type a code in the 'Discount code' box and click 'Apply'", async () => {
        await c.discountCode.fill(INVALID_DISCOUNT);
        await c.applyDiscount.click();
        // PW-RUN-08: the code is checked by the server (~2-3 s during inspection)
        await expectFieldError(c.discountCode, 'Discount code', INVALID_DISCOUNT_ERROR, 10_000);
        // Total unchanged (the PDF's run: stayed £65.00)
        await expect.soft(c.total, 'Total unchanged').toHaveText(totalText(55 + SHIPPING.price));
      });

      await test.step('Step 14: Empty the Discount code box', async () => {
        await c.discountCode.fill('');
        // 'Apply' is greyed out / does nothing
        await expect.soft(c.applyDiscount, "'Apply' greyed out").toBeDisabled();
        // No error page
        await expect.soft(page).toHaveURL(/\/checkouts\//);
        await expect.soft(c.discountCode, 'still on the checkout').toBeVisible();
      });

      await test.step("Step 15: Click the 'Email me with news and offers' tick box twice", async () => {
        // Tick switches off, then on
        await c.newsletter.click();
        await expect.soft(c.newsletter, 'after 1st click').not.toBeChecked();
        await c.newsletter.click();
        await expect.soft(c.newsletter, 'after 2nd click').toBeChecked();
      });

      await test.step('Step 16: In Phone type letters (Pay now NOT clicked: form otherwise valid); then empty Phone', async () => {
        await c.phone.fill(PHONE_LETTERS);
        test.info().annotations.push({ type: 'site', description: `Step 16: Phone after typing '${PHONE_LETTERS}': '${await c.phone.inputValue()}'` });
        // Phone format error, or letters are refused (field is optional)
        // PW-AST-09: polled, because the two alternatives can't be one web-first assertion
        await expect
          .soft
          .poll(
            async () => !/[a-z]/i.test(await c.phone.inputValue()) || (await c.phone.getAttribute('aria-invalid')) === 'true',
            { message: 'letters refused, or a phone format error shown' },
          )
          .toBe(true);
        // SAFETY 4: no 'Pay now' here
        test.info().annotations.push({ type: 'safety', description: "Step 16: 'Pay now' not clicked (form otherwise valid)" });
        await c.phone.fill('');
        await expect.soft(c.phone, 'Phone emptied').toHaveValue('');
      });

      await test.step('Step 17: Click the shopping-bag icon at the very top right of checkout', async () => {
        await c.cartIcon.click();
        await page.waitForURL(/\/cart$/);
        // Returns to /cart with Grey jacket Qty 1
        await expect.soft(myCart.productLink, 'Grey jacket in the cart').toBeVisible();
        await expect.soft(myCart.qty, 'Qty 1').toHaveValue('1');
      });

      await test.step("Step 18: Set Qty to 2, then click 'Update'", async () => {
        await typeQty(myCart, String(NEW_QTY));
        await clickUpdate(page, myCart);
        await expect.soft(myCart.total, 'cart total').toHaveText(`Total ${gbp(NEW_QTY * GREY_JACKET.price)}`);
      });

      await test.step('Step 19: Click the CHECK OUT button under the products again', async () => {
        await myCart.checkOut.click();
        await waitForCheckout(page, c);
        // Summary shows Grey jacket x2, £110.00
        const line = c.line(GREY_JACKET.name);
        await expect.soft(line.getByRole('cell', { name: `Quantity ${NEW_QTY}`, exact: true }), 'Grey jacket x2').toBeVisible();
        await expect.soft(line.getByRole('cell', { name: gbp(110), exact: true }), 'Grey jacket £110.00').toBeVisible();
        await expect.soft(c.subtotal, 'Subtotal').toHaveText(gbp(110));
      });

      await test.step('Step 20: Check the contact and address fields (write down: kept or cleared)', async () => {
        const fields: [string, Locator, string][] = [
          ['Email', c.email, CONTACT_EMAIL],
          ['Last name', c.lastName, DELIVERY.lastName],
          ['Address', c.address, DELIVERY.address],
          ['City', c.city, DELIVERY.city],
          ['Postcode', c.postcode, DELIVERY.postcode],
        ];
        const notes: string[] = [];
        for (const [label, field, typed] of fields) {
          await expect.soft(field, `${label} field present`).toBeVisible();
          const value = (await field.count()) === 1 ? await field.inputValue() : '(no field)';
          notes.push(`${label} ${value === typed ? 'kept' : value === '' ? 'cleared' : `'${value}'`}`);
        }
        test.info().annotations.push({ type: 'site', description: `Step 20: ${notes.join(', ')}` });
      });

      // SAFETY 3: a skipped step, not test.skip(), which would end the whole test before steps 22-24
      await test.step.skip("Step 21: In Card number type 1234, then click 'Pay now' (manual - card field)", () => {
        // Never runs: nothing is ever typed into the card fields
      });
      test.info().annotations.push({ type: 'manual', description: 'Step 21: manual - card field' });

      await test.step("Step 22: Look at 'Pay now' without clicking it", async () => {
        await expectPayNowPresent(page, "'Pay now' present (not clicked)");
      });

      await test.step('Step 23: Click the shopping-bag icon to go back to the cart', async () => {
        await c.cartIcon.click();
        await page.waitForURL(/\/cart$/);
        // Cart still has Grey jacket x2
        await expect.soft(myCart.productLink, 'Grey jacket in the cart').toBeVisible();
        await expect.soft(myCart.qty, 'Qty 2').toHaveValue(String(NEW_QTY));
      });

      await test.step("Step 24: Set Qty to 0, then click 'Update'", async () => {
        await typeQty(myCart, '0');
        await clickUpdate(page, myCart);
        // Cart empty; header 'My Cart (0)'
        await expect.soft(emptyCartMessage(page), 'cart empty').toContainText(EMPTY_CART);
        await expect.soft(header(page).cart).toHaveText('My Cart (0)');
      });
    } finally {
      test.info().annotations.push({
        type: 'safety-net',
        description: `${net.aborted.length} request(s) aborted; checkout GraphQL operations seen: ${[...net.seen].join(', ') || 'none'}`,
      });
      // Step 24 normally empties the cart already; this only acts if a line is left
      await emptyCartViaPage(page);
    }
  });
});
