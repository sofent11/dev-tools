import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('locale', 'zh-CN'));
});

test('SVG optimization retains CSS-selected color and geometry renders math with KaTeX', async ({ page }) => {
  await page.goto('/tools/frontend-style-studio#svg-optimizer');
  await page.locator('main textarea').first().fill('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><style>g > rect.ink {fill: #123456}</style><g><rect class="ink" width="10" height="10"/></g></svg>');
  const download = page.waitForEvent('download');
  await button(page, '下载 SVG').click();
  const svg = await readFile(await (await download).path(), 'utf8');
  expect(svg).toContain('#123456');
  expect(svg).not.toContain('.ink');
  await page.goto('/tools/cad-geometry-studio#smart-geometry');
  await expect(page.locator('.markdown-body .katex-html').first()).toBeVisible();
  await expect(page.locator('.markdown-body .katex math annotation').first()).toHaveText('\\triangle ABC');
  await expect(page.locator('.katex-error')).toHaveCount(0);
});
