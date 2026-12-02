import { expect, test } from './product-fixture';

test('en la carga inicial el primer Tab llega a Saltar al contenido y tras navegar el foco va al título', async ({
  browser,
  product,
}) => {
  const context = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 1280, height: 800 } });
  try {
    const page = await context.newPage();
    await page.goto(product.url);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

    const activeOnLoad = await page.evaluate(() => {
      const active = document.activeElement;
      const heading = document.querySelector('main h1');
      return {
        tag: active?.tagName ?? null,
        headingFocused: active === heading,
      };
    });
    expect(activeOnLoad.headingFocused).toBe(false);
    expect(activeOnLoad.tag).toBe('BODY');

    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: 'Saltar al contenido' })).toBeFocused();

    await page.getByRole('link', { name: 'Iniciar sesión' }).click();
    const heading = page.getByRole('heading', { name: 'Iniciar sesión', exact: true });
    await expect(heading).toBeVisible();
    await expect.poll(() => heading.evaluate(node => node === document.activeElement)).toBe(true);
  } finally {
    await context.close();
  }
});
