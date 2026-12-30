import { expect, test, type Page } from '@playwright/test';
import axe from 'axe-core';
import catalog from '../../src/tool-catalog.json' with { type: 'json' };

declare global {
  interface Window { axe: typeof axe; }
}

test.use({ viewport: { width: 1366, height: 768 } });

const checkAccessibility = async (page: Page) => {
  const failures = await page.evaluate(async () => {
    const audit = window.axe;
    const results = await audit.run(document, {
      resultTypes: ['violations'],
      runOnly: { type: 'rule', values: [
        'aria-allowed-attr', 'aria-required-attr', 'aria-valid-attr-value', 'aria-valid-attr',
        'button-name', 'link-name', 'summary-name', 'image-alt', 'aria-input-field-name',
        'label', 'select-name', 'label-content-name-mismatch', 'color-contrast',
        'nested-interactive', 'duplicate-id-aria', 'scrollable-region-focusable', 'tabindex', 'target-size',
      ] },
    });
    return results.violations.flatMap(violation => violation.nodes.map(node => ({
      rule: violation.id, target: node.target, problem: node.failureSummary,
    })));
  });
  expect(failures).toEqual([]);
};

const checkControls = async (page: Page) => {
  const problems = await page.locator('.studio-page').evaluate(root => {
    const controls = root.querySelectorAll<HTMLElement>('button, input, select, textarea, summary, a[href], [role="button"]');
    const issues = [];
    for (const el of controls) {
      if (el.offsetWidth < 5 || el.offsetHeight < 5 || !el.checkVisibility({ visibilityProperty: true })) continue;
      const name = el.getAttribute('aria-label') || el.getAttribute('title') || el.id || el.innerText.slice(0, 40) || el.tagName;
      if (el.matches('button, select') && el.offsetHeight < 24) issues.push('Small target: ' + name);
      if (el.matches(':disabled')) continue;
      // Looking only for horizontal overflow misses panels stacked on top of
      // each other. Hit-test after scrolling each nested workspace into view.
      el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
      const box = el.getBoundingClientRect();
      const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
      if (!el.contains(hit) && hit?.closest('label')?.control !== el) issues.push('Obscured: ' + name + ' by ' + hit?.tagName + '.' + hit?.className);
    }
    if (root.scrollWidth > root.clientWidth + 1) issues.push('Workspace overflows horizontally');
    if (document.documentElement.scrollHeight > innerHeight + 1 || window.scrollY) issues.push('The tool scrolls the entire application');
    return issues;
  });
  expect(problems).toEqual([]);
};

test.beforeEach(async ({ page, baseURL }) => {
  // Keep empty-state checks local, including tools with optional remote assets.
  await page.route('**/*', route => route.request().url().startsWith(baseURL + '/') ? route.continue() : route.abort());
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await expect(page.locator('.directory-link')).toHaveCount(catalog.length);
  await page.addScriptTag({ content: axe.source });
});

test('directory, details, search and collapsed sidebar have accessible controls in both themes', async ({ page }) => {
  for (const theme of ['light', 'dark']) {
    if (theme === 'dark') await page.locator('.theme-action').click();
    await checkAccessibility(page);
    await page.locator('.density-switch button').last().click();
    await checkAccessibility(page);
    await page.getByRole('searchbox').fill('json');
    await checkAccessibility(page);
    await page.keyboard.press('Escape');
    await page.locator('.rail-collapse').click();
    await checkAccessibility(page);
    await page.locator('.density-switch button').first().click();
    await page.locator('.rail-collapse').click();
    await page.locator('.locale-action').click();
  }
});

test('secondary operations and populated byte and Unicode tables work in the dark theme', async ({ page }) => {
  test.setTimeout(75_000);
  await page.locator('.theme-action').click();
  await expect(page.locator('html')).toHaveClass(/dark/);
  for (const query of ['二维码识别', 'PDF 转图片', '表情包拆分', '图片矢量化', 'CSS 渐变', '圆角', '毛玻璃', 'hex-viewer', 'unicode-inspector']) {
    await test.step(query, async () => {
      const search = page.getByRole('searchbox');
      await search.fill(query);
      const path = await page.locator('.catalog-page-link').first().getAttribute('href');
      await search.press('Enter');
      await expect(page).toHaveURL(path!);
      await expect(page.locator('.studio-page > :not(.workspace-loading)').first()).toBeVisible();
      if (query === 'hex-viewer' || query === 'unicode-inspector') {
        await page.getByRole('button', { name: '载入示例', exact: true }).click();
        if (query === 'unicode-inspector') await page.getByLabel('显示 UTF-16 编码').check();
        await expect(page.locator('.studio-page tbody')).toBeVisible();
      }
      await checkAccessibility(page);
      await page.setViewportSize({ width: 390, height: 844 });
      await expect(page.locator('#studio-tool-select')).toBeVisible();
      await checkControls(page);
      await checkAccessibility(page);
      await page.setViewportSize({ width: 1366, height: 768 });
    });
  }
});

for (const studio of new Set(catalog.map(tool => tool.studioId))) {
  test(studio + ' opens every directory entry with named, reachable controls', async ({ page }) => {
    test.setTimeout(75_000);
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    for (const tool of catalog.filter(tool => tool.studioId === studio)) {
      await test.step(tool.name, async () => {
        await page.locator('.directory-link[href="' + tool.route + '"]').click();
        await expect(page).toHaveURL(tool.route);
        await expect(page.locator('.studio-current')).toHaveText(tool.name);
        await expect(page.locator('.studio-page > :not(.workspace-loading)').first()).toBeVisible();
        await expect(page.getByText('Unable to open this tool')).toHaveCount(0);
        await checkAccessibility(page);
        await checkControls(page);
        await page.setViewportSize({ width: 390, height: 844 });
        await expect(page.locator('#studio-tool-select')).toHaveValue(tool.id);
        await checkControls(page);
        await page.setViewportSize({ width: 1366, height: 768 });
        await page.goBack();
        await expect(page.locator('.directory-link')).toHaveCount(catalog.length);
      });
    }
    expect(errors).toEqual([]);
  });
}
