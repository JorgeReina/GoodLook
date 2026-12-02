import type { Locator, Page } from '@playwright/test';
import { expect, test } from './product-fixture';
import { registerAndLogin } from './product-data';

const keyboardRing = {
  outlineStyle: 'solid',
  outlineWidth: '3px',
  outlineColor: 'rgb(23, 56, 45)',
} as const;

async function focusRing(target: Locator) {
  return target.evaluate(element => {
    const style = getComputedStyle(element);
    return {
      outlineStyle: style.outlineStyle,
      outlineWidth: style.outlineWidth,
      outlineColor: style.outlineColor,
    };
  });
}

async function expectKeyboardRing(target: Locator) {
  await expect(target).toBeFocused();
  expect(await target.evaluate(element => element.matches(':focus-visible'))).toBe(true);
  expect(await focusRing(target)).toEqual(keyboardRing);
}

async function tabOnto(page: Page, from: Locator, onto: Locator) {
  await from.focus();
  await page.keyboard.press('Tab');
  await expectKeyboardRing(onto);
}

async function expectNoRingAfterMouseClick(target: Locator) {
  await target.evaluate(element => {
    element.blur();
    element.addEventListener('click', event => {
      event.preventDefault();
      event.stopImmediatePropagation();
    }, { capture: true });
  });
  await target.click();
  await expect(target).toBeFocused();
  expect(await target.evaluate(element => element.matches(':focus-visible'))).toBe(false);
  expect((await focusRing(target)).outlineStyle).toBe('none');
}

async function expectRingWhileHoldingSpace(page: Page, target: Locator) {
  await target.evaluate(element => {
    element.closest('form')?.addEventListener('submit', event => event.preventDefault(), { capture: true });
  });
  expect(await target.evaluate(element => element.matches(':active'))).toBe(false);
  await page.keyboard.down(' ');
  try {
    expect(await target.evaluate(element => element.matches(':active'))).toBe(true);
    expect(await focusRing(target)).toEqual(keyboardRing);
  } finally {
    await page.keyboard.up(' ');
  }
}

function mainNav(page: Page) {
  return page.getByRole('navigation', { name: 'Navegación principal' });
}

test.describe('foco de teclado en botones Material', () => {
  test.use({ serviceWorkers: 'block', viewport: { width: 1280, height: 800 } });

  test('el enlace outlined «Iniciar sesión» muestra el anillo con Tab, no con el ratón', async ({ page, product }) => {
    await page.goto(product.url);
    await expect(page.getByRole('heading', { name: /Encuentra tu próximo lugar/ })).toBeVisible();
    const login = mainNav(page).getByRole('link', { name: 'Iniciar sesión', exact: true });
    await expect(login).toBeVisible();
    await expect(login).toHaveClass(/mdc-button/);

    await tabOnto(page, mainNav(page).getByRole('link', { name: 'Catálogo' }), login);
    await expectNoRingAfterMouseClick(login);
  });

  test('el botón filled «Iniciar sesión» de /acceso y Espacio mantenida conservan el anillo', async ({ page, product }) => {
    await page.goto(product.url + 'acceso');
    await expect(page.getByRole('heading', { name: 'Iniciar sesión' })).toBeVisible();
    const submit = page.getByRole('button', { name: 'Iniciar sesión', exact: true });
    await expect(submit).toHaveClass(/mdc-button/);

    await tabOnto(page, page.getByLabel('Contraseña', { exact: true }), submit);
    await expectRingWhileHoldingSpace(page, submit);
    await expectNoRingAfterMouseClick(submit);
  });

  test('«Cerrar sesión» muestra el anillo con Tab y no con el ratón', async ({ page, product }) => {
    await registerAndLogin(page.context(), product.origin, 'Persona de prueba');
    await page.goto(product.url);
    const logout = mainNav(page).getByRole('button', { name: 'Cerrar sesión' });
    await expect(logout).toBeVisible();
    await expect(logout).toHaveClass(/mdc-button/);

    await tabOnto(page, mainNav(page).getByRole('link', { name: 'Registrar negocio' }), logout);
    await expectNoRingAfterMouseClick(logout);
  });
});
