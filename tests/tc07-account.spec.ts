/**
 * TC-07 – Account: registration, login and password recovery
 * Source: Sauce_Demo_E2E_Test_Cases.pdf (updated 28 Nov 2026), pages 13-14.
 * One test per step (steps 6-9 are one chain), so each step carries its own skip / expected-failure status.
 */
import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { test, expect } from './fixtures';

// Off unless enabled in this project's .env (loaded by playwright.config.ts).
test.skip(process.env.ALLOW_ACCOUNT_TESTS !== 'true', 'ALLOW_ACCOUNT_TESTS is not true in .env');

function requireEnv(name: 'TEST_EMAIL' | 'TEST_PASSWORD' | 'UNREGISTERED_EMAIL'): string {
  const value = process.env[name];
  if (!value) throw new Error(`Set ${name} in .env`);
  return value;
}

// ---- Status reasons ----
const MANUAL = 'manual - creates real account / needs inbox';
const LOGIN_CAPTCHA = 'blocked by hCaptcha on login';
const CAPTCHA = 'blocked by hCaptcha';
const D13 =
  'D-13 - possibly caused by hCaptcha intercepting the submit: a submit made before hCaptcha has loaded is dropped silently (no puzzle, no message, no navigation)';
const LOG_OUT_NOT_FOUND =
  'Log Out link not found - either the saved session expired (re-login and re-save) or the header changed. Check the screenshot.';

// ---- Test data (from the test case) ----
const AUTH_FILE = path.join(__dirname, '..', '.auth', 'customer.json');
const INVALID_EMAIL = 'abc'; // step 4
const SHORT_PASSWORD = '1'; // step 5
const FIRST_NAME = 'TC07'; // step 6 "Name"
const LAST_NAME = 'Tester';
const PRODUCT_PATH = '/products/grey-jacket'; // step 16 "Grey jacket"
const PRODUCT_NAME = 'Grey jacket';
const LOGIN_ERROR = 'Incorrect email or password'; // steps 13 and 14
const MASKING_SAMPLE = 'masking-check'; // step 23 "type something"

/** Same inbox as TEST_EMAIL (plus-addressing), unique per run. */
function uniqueOwnedEmail(): string {
  const [local, domain] = requireEnv('TEST_EMAIL').split('@');
  return `${local}${local.includes('+') ? '-' : '+'}tc07-${Date.now()}@${domain}`;
}

// ---- Locators (each one produced by `playwright-cli generate-locator` on the live store) ----
const header = (page: Page) => ({
  signUp: page.getByRole('link', { name: 'Sign up' }),
  logIn: page.getByRole('link', { name: 'Log In' }),
  logOut: page.getByRole('link', { name: 'Log Out' }),
  // Scoped to the header: the account page breadcrumb also has a "My Account" link
  myAccount: page.getByRole('banner').getByRole('link', { name: 'My Account' }),
  // PW-LOC-12: generated as getByRole('link', { name: 'My Cart (0)' }); the count varies, so any count matches
  cart: page.getByRole('link', { name: /^My Cart \(\d+\)$/ }),
});

const registerPage = (page: Page) => ({
  heading: page.getByRole('heading', { name: 'Create Account' }),
  firstNameLabel: page.getByText('First Name'),
  lastNameLabel: page.getByText('Last Name'),
  emailLabel: page.getByText('Email Address'),
  passwordLabel: page.getByText('Password'),
  // PW-LOC-10: each <label for> points at a wrapper <div> that reuses the input's id, so the inputs
  // have no accessible name; generate-locator fell back to the stable name attribute.
  firstName: page.locator('input[name="customer[first_name]"]'),
  lastName: page.locator('input[name="customer[last_name]"]'),
  email: page.locator('input[name="customer[email]"]'),
  password: page.locator('input[name="customer[password]"]'),
  create: page.getByRole('button', { name: 'Create' }),
});

const loginPage = (page: Page) => ({
  heading: page.getByRole('heading', { name: 'Customer Login' }),
  email: page.getByRole('textbox', { name: 'Email Address' }),
  password: page.getByRole('textbox', { name: 'Password' }),
  forgotPassword: page.getByRole('link', { name: 'Forgot your password?' }),
  signIn: page.getByRole('button', { name: 'Sign In' }),
});

const recoverForm = (page: Page) => ({
  heading: page.getByRole('heading', { name: 'Reset Password' }),
  // PW-LOC-10: the "Email" label points at another id, so the input has no accessible name; generated as its id
  email: page.locator('#recover-email'),
  // Generated as text: a role locator for "Submit" would also match the header search button
  submit: page.getByText('Submit'),
  cancel: page.getByRole('link', { name: 'Cancel' }),
});

const productPage = (page: Page) => ({
  heading: page.getByRole('heading', { name: PRODUCT_NAME }),
  addToCart: page.getByRole('button', { name: 'Add to Cart' }),
});

// hCaptcha, which the store adds to its account forms. It loads when a form field is first clicked or typed in;
// a submit made before it has loaded is dropped with no puzzle and no message.
const hcaptcha = (page: Page) => ({
  // Shown once hCaptcha has loaded
  badge: page.getByRole('img', { name: 'Protected by hCaptcha' }),
  // PW-LOC-13: the puzzle is inside hCaptcha's own frame; this button exists only while a puzzle is shown
  challenge: page
    .locator('iframe[title="hCaptcha challenge"]')
    .contentFrame()
    .getByRole('button', { name: 'Refresh Challenge.' }),
});
// PW-RUN-08: the puzzle is fetched from hCaptcha's servers after the submit; it took 2.0-2.6 s in trial runs
const CHALLENGE_TIMEOUT = 15_000;

// PW-LOC-03 unconfirmed: only rendered after a server-side submit, which hCaptcha intercepts.
// PW-LOC-10: CSS because Shopify's default_errors output (<div class="errors"><ul><li>) has no role or label;
// the theme styles `.errors ul li` in theme.scss.css.
const formErrors = (page: Page) => page.locator('.errors');
// PW-LOC-03 unconfirmed: only shown after a successful recovery submit; wording from step 21.
const recoverySent = (page: Page) => page.getByText(/we've sent you an email/i);

// ---- Helpers ----
async function signIn(page: Page, email: string, password: string): Promise<void> {
  const login = loginPage(page);
  await page.goto('/account/login');
  await login.email.fill(email);
  await login.password.fill(password);
  await login.signIn.click();
}

type CartLine = { key: string; quantity: number };

/** The cart through the store's own Ajax endpoint (the one the theme's Shopify.getCart reads). */
async function readCart(page: Page): Promise<CartLine[]> {
  const res = await page.request.get('/cart.js');
  await expect(res).toBeOK();
  const cart = (await res.json()) as { items: CartLine[] };
  return cart.items.map(({ key, quantity }) => ({ key, quantity }));
}

/** PW-DAT-03: put every cart line back to its quantity before the test (0 removes a line the test added). */
async function restoreCart(page: Page, before: CartLine[]): Promise<void> {
  for (const line of await readCart(page)) {
    const original = before.find((b) => b.key === line.key)?.quantity ?? 0;
    if (line.quantity === original) continue;
    // Same endpoint and form encoding as the theme's Shopify.changeItem (jquery.theme.js)
    const res = await page.request.post('/cart/change.js', { form: { id: line.key, quantity: original } });
    await expect(res).toBeOK();
  }
}

test.describe('TC-07 Account: registration, login and password recovery', { tag: '@tc07' }, () => {
  test.describe('signed out', () => {
    // PW-AUTH-03: registration and login are under test, so these start with no session
    test.use({ storageState: { cookies: [], origins: [] } });

    test('TC-07 step 1: Click Sign up in the header', async ({ page }) => {
      await page.goto('/');
      await header(page).signUp.click();
      await expect(page).toHaveURL(/\/account\/register$/);
      await expect(registerPage(page).heading).toBeVisible();
    });

    test('TC-07 step 2: Check the form fields', async ({ page }) => {
      const register = registerPage(page);
      await page.goto('/account/register');
      await expect(register.firstNameLabel).toBeVisible();
      await expect(register.firstName).toBeVisible();
      await expect(register.lastNameLabel).toBeVisible();
      await expect(register.lastName).toBeVisible();
      await expect(register.emailLabel).toBeVisible();
      await expect(register.email).toBeVisible();
      await expect(register.passwordLabel).toBeVisible();
      await expect(register.password).toBeVisible();
      await expect(register.create).toBeVisible();
    });

    test('TC-07 step 3: Click Create with every field empty', { tag: '@captcha', annotation: { type: 'issue', description: D13 } }, async ({ page }) => {
      const register = registerPage(page);
      const captcha = hcaptcha(page);
      await page.goto('/account/register');
      // Click into a field (left empty) and let hCaptcha load, as a person pausing before submitting would
      await register.firstName.click();
      await expect(captcha.badge).toBeVisible();
      const url = page.url();
      await register.create.click();
      // Observed: an hCaptcha puzzle appears and the page stays where it is
      await expect(captcha.challenge).toBeVisible({ timeout: CHALLENGE_TIMEOUT });
      await expect(page).toHaveURL(url);
      // No account created
      await expect(header(page).logIn).toBeVisible();
    });

    test('TC-07 step 4: Type an invalid email and a password, click Create', async ({ page }) => {
      const register = registerPage(page);
      await page.goto('/account/register');
      await register.email.fill(INVALID_EMAIL);
      await register.password.fill(requireEnv('TEST_PASSWORD'));
      await register.create.click();
      // Email format error: the box is type="email", so the browser blocks the submit with its own
      // message ("include an '@'"), whose wording varies by browser and locale.
      await expect(register.email).not.toHaveJSProperty('validationMessage', '');
      await expect(page).toHaveURL(/\/account\/register$/);
    });

    test('TC-07 step 5: Type a valid email with a 1-character password, click Create', async ({ page }) => {
      // Run once with playwright-cli on 29 Nov 2026: an hCaptcha image challenge appeared after Create
      test.skip(true, CAPTCHA);
      const register = registerPage(page);
      await page.goto('/account/register');
      await register.email.fill(`tc07-step5-${Date.now()}@example.com`);
      await register.password.fill(SHORT_PASSWORD);
      await register.create.click();
      // Password length error
      await expect(formErrors(page)).toContainText(/password.*(too short|minimum|length)/i);
    });

    test('TC-07 steps 6-9: Register, check the header, log out, register again with the same email', async ({ page }) => {
      test.skip(true, MANUAL);
      // PW-DAT-03: the storefront cannot delete a customer, so the account created in step 6 stays
      const register = registerPage(page);
      const email = uniqueOwnedEmail();
      const password = requireEnv('TEST_PASSWORD');

      await test.step('Step 6: Fill every field correctly and click Create', async () => {
        await page.goto('/account/register');
        await register.firstName.fill(FIRST_NAME);
        await register.lastName.fill(LAST_NAME);
        await register.email.fill(email);
        await register.password.fill(password);
        await register.create.click();
        // Account created
        await expect(formErrors(page)).toHaveCount(0);
        await expect(page).not.toHaveURL(/\/account\/register$/);
      });

      await test.step('Step 7: Check the header', async () => {
        await expect(header(page).logOut).toBeVisible();
        await expect(header(page).myAccount).toBeVisible();
      });

      await test.step('Step 8: Click Log Out', async () => {
        await header(page).logOut.click();
        await expect(header(page).logIn).toBeVisible();
      });

      await test.step('Step 9: Click Sign up and register again with the same email', async () => {
        await header(page).signUp.click();
        await register.firstName.fill(FIRST_NAME);
        await register.lastName.fill(LAST_NAME);
        await register.email.fill(email);
        await register.password.fill(password);
        await register.create.click();
        // "Email already taken" style error
        await expect(formErrors(page)).toContainText(/taken/i);
      });
    });

    test('TC-07 step 10: Click Log In in the header', async ({ page }) => {
      await page.goto('/');
      await header(page).logIn.click();
      await expect(page).toHaveURL(/\/account\/login$/);
    });

    test('TC-07 step 11: Check the form fields', async ({ page }) => {
      const login = loginPage(page);
      await page.goto('/account/login');
      await expect(login.email).toBeVisible();
      await expect(login.password).toBeVisible();
      await expect(login.forgotPassword).toBeVisible();
      await expect(login.signIn).toBeVisible();
    });

    test('TC-07 step 12: Click Sign In with both fields empty', { tag: '@captcha', annotation: { type: 'issue', description: D13 } }, async ({ page }) => {
      const login = loginPage(page);
      const captcha = hcaptcha(page);
      await page.goto('/account/login');
      // Click into a field (left empty) and let hCaptcha load, as a person pausing before submitting would
      await login.email.click();
      await expect(captcha.badge).toBeVisible();
      const url = page.url();
      await login.signIn.click();
      // Observed: an hCaptcha puzzle appears and the page stays where it is
      await expect(captcha.challenge).toBeVisible({ timeout: CHALLENGE_TIMEOUT });
      await expect(page).toHaveURL(url);
      // Not signed in
      await expect(header(page).logIn).toBeVisible();
    });

    test('TC-07 step 13: Sign in with an email that has no account', async ({ page }) => {
      test.skip(true, LOGIN_CAPTCHA);
      await signIn(page, requireEnv('UNREGISTERED_EMAIL'), `${requireEnv('TEST_PASSWORD')}-wrong`);
      await expect(formErrors(page)).toContainText(LOGIN_ERROR);
    });

    test('TC-07 step 14: Sign in with the right email and a wrong password', async ({ page }) => {
      test.skip(true, LOGIN_CAPTCHA);
      await signIn(page, requireEnv('TEST_EMAIL'), `${requireEnv('TEST_PASSWORD')}-wrong`);
      // Exactly the same error as step 13 (does not reveal that the account exists)
      await expect(formErrors(page)).toContainText(LOGIN_ERROR);
    });

    test('TC-07 step 15: Sign in with the right email and password', async ({ page }) => {
      test.skip(true, LOGIN_CAPTCHA);
      await signIn(page, requireEnv('TEST_EMAIL'), requireEnv('TEST_PASSWORD'));
      // Signed in; account page shown
      await expect(header(page).logOut).toBeVisible();
      await expect(page).toHaveURL(/\/account$/);
    });

    test('TC-07 step 17: Click Log Out', async ({ page }) => {
      test.skip(true, LOGIN_CAPTCHA);
      await test.step('Precondition: signed in (step 15)', async () => {
        await signIn(page, requireEnv('TEST_EMAIL'), requireEnv('TEST_PASSWORD'));
        await expect(header(page).logOut).toBeVisible();
      });
      await header(page).logOut.click();
      // Signed out
      await expect(header(page).logIn).toBeVisible();
    });

    test('TC-07 step 18: Sign in again', async ({ page }) => {
      test.skip(true, LOGIN_CAPTCHA);
      const cartLink = header(page).cart;
      let cartBefore: CartLine[] | undefined;
      try {
        await test.step('Precondition: signed in with Grey jacket added (steps 15-16)', async () => {
          await signIn(page, requireEnv('TEST_EMAIL'), requireEnv('TEST_PASSWORD'));
          await expect(header(page).logOut).toBeVisible();
          cartBefore = await readCart(page);
          await page.goto(PRODUCT_PATH);
          await productPage(page).addToCart.click();
        });
        const countBeforeLogout = await cartLink.textContent();

        await test.step('Precondition: logged out (step 17)', async () => {
          await header(page).logOut.click();
          await expect(header(page).logIn).toBeVisible();
        });

        await test.step('Step 18: Sign in again', async () => {
          await signIn(page, requireEnv('TEST_EMAIL'), requireEnv('TEST_PASSWORD'));
          // Signed in
          await expect(header(page).logOut).toBeVisible();
          // "Note whether the cart kept the item": an observation, recorded rather than asserted
          const countAfter = await cartLink.textContent();
          test.info().annotations.push({
            type: 'Step 18 note',
            description: `Cart kept the item: ${countAfter === countBeforeLogout ? 'yes' : 'no'} (${countBeforeLogout} -> ${countAfter})`,
          });
        });
      } finally {
        if (cartBefore) await restoreCart(page, cartBefore);
      }
    });

    test("TC-07 step 19: Log out, open Log In, click 'Forgot your password?'", async ({ page }) => {
      // Starts signed out, so there is no session to log out of
      const recover = recoverForm(page);
      await page.goto('/account/login');
      await loginPage(page).forgotPassword.click();
      // Password recovery form appears
      await expect(recover.heading).toBeVisible();
      await expect(recover.email).toBeVisible();
    });

    test('TC-07 step 20: Submit recovery with an email that has no account', { tag: '@captcha', annotation: { type: 'issue', description: D13 } }, async ({ page }) => {
      const recover = recoverForm(page);
      const captcha = hcaptcha(page);
      await page.goto('/account/login');
      await loginPage(page).forgotPassword.click();
      await recover.email.fill(requireEnv('UNREGISTERED_EMAIL'));
      // Typing loads hCaptcha; wait for it, as a person pausing before submitting would
      await expect(captcha.badge).toBeVisible();
      const url = page.url();
      await recover.submit.click();
      // Observed: an hCaptcha puzzle appears and the page stays where it is (no error page)
      await expect(captcha.challenge).toBeVisible({ timeout: CHALLENGE_TIMEOUT });
      await expect(page).toHaveURL(url);
    });

    test("TC-07 step 21: Click 'Forgot your password?' again and submit with your test email", async ({ page }) => {
      test.skip(true, MANUAL);
      const recover = recoverForm(page);
      await page.goto('/account/login');
      await loginPage(page).forgotPassword.click();
      await recover.email.fill(requireEnv('TEST_EMAIL'));
      await recover.submit.click();
      // "We've sent you an email" style confirmation
      await expect(recoverySent(page)).toBeVisible();
    });

    test("TC-07 step 22: Click 'Forgot your password?', then 'Cancel'", async ({ page }) => {
      const login = loginPage(page);
      const recover = recoverForm(page);
      await page.goto('/account/login');
      await login.forgotPassword.click();
      await expect(recover.heading).toBeVisible();
      await recover.cancel.click();
      // Back to the login form
      await expect(login.heading).toBeVisible();
      await expect(recover.heading).toBeHidden();
    });

    test('TC-07 step 23: Type something in the Password box', async ({ page }) => {
      const login = loginPage(page);
      await page.goto('/account/login');
      await login.password.fill(MASKING_SAMPLE);
      await expect(login.password).toHaveValue(MASKING_SAMPLE);
      // Shows dots, not the letters (masked)
      await expect(login.password).toHaveAttribute('type', 'password');
    });
  });

  test.describe('saved session (.auth/customer.json)', () => {
    // Saved by hand after solving the login hCaptcha. Tests here must never log out: that would end the saved session.
    test.use({ storageState: AUTH_FILE });

    test.beforeAll(() => {
      if (!fs.existsSync(AUTH_FILE)) {
        throw new Error('No saved session at .auth/customer.json - log in with playwright-cli and save it first');
      }
    });

    test('TC-07 step 16: Add any product to the cart', async ({ page }) => {
      const product = productPage(page);
      const cartLink = header(page).cart;

      await page.goto(PRODUCT_PATH);
      await expect(header(page).logOut, LOG_OUT_NOT_FOUND).toBeVisible();
      await expect(product.heading).toBeVisible();

      const cartBefore = await readCart(page);
      try {
        await expect(cartLink).toHaveText(/^My Cart \(\d+\)$/);
        const countBefore = Number((await cartLink.textContent())?.match(/\d+/)?.[0]);
        await product.addToCart.click();
        // Header count goes up by 1
        await expect(cartLink).toHaveText(`My Cart (${countBefore + 1})`);
      } finally {
        await restoreCart(page, cartBefore);
      }
    });
  });
});
