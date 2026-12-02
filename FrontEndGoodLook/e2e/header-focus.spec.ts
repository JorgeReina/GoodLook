import type { Locator, Page } from '@playwright/test';
import { expect, test } from './product-fixture';

async function focusRing(target: Locator) {
  return target.evaluate(element => {
    const style = getComputedStyle(element);
    return {
      outlineStyle: style.outlineStyle,
      outlineWidth: style.outlineWidth,
      outlineColor: style.outlineColor,
      boxShadow: style.boxShadow,
    };
  });
}

async function openCatalogOnDesktop(page: Page, url: string) {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(url);
  await expect(page.getByRole('heading', { name: /Encuentra tu próximo lugar/ })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Navegación principal' })
    .getByRole('link', { name: 'Iniciar sesión', exact: true })).toBeVisible();
}

test.describe('foco de teclado en la cabecera', () => {
  test.use({ serviceWorkers: 'block', viewport: { width: 1280, height: 800 } });

  test('el enlace Material «Iniciar sesión» muestra el mismo anillo que Catálogo', async ({ page, product }) => {
    await openCatalogOnDesktop(page, product.url);

    const catalog = page.getByRole('navigation', { name: 'Navegación principal' })
      .getByRole('link', { name: 'Catálogo' });
    const login = page.getByRole('navigation', { name: 'Navegación principal' })
      .getByRole('link', { name: 'Iniciar sesión', exact: true });

    await catalog.focus();
    await expect(catalog).toBeFocused();
    const catalogRing = await focusRing(catalog);
    expect(catalogRing.outlineStyle).toBe('solid');
    expect(catalogRing.outlineWidth).toBe('3px');
    expect(catalogRing.outlineColor).toBe('rgb(23, 56, 45)');

    await page.keyboard.press('Tab');
    await expect(login).toBeFocused();
    await expect(login).toHaveClass(/mdc-button/);
    const loginRing = await focusRing(login);
    expect(loginRing.outlineStyle).not.toBe('none');
    expect(loginRing.outlineWidth).toBe('3px');
    expect(loginRing.outlineColor).toBe('rgb(23, 56, 45)');
    expect(loginRing.outlineStyle).toBe(catalogRing.outlineStyle);
    expect(loginRing.outlineWidth).toBe(catalogRing.outlineWidth);
    expect(loginRing.outlineColor).toBe(catalogRing.outlineColor);
  });
});
