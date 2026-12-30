import { expect, test } from '@playwright/test';

test('search, picker and browser history agree on exactly one current page', async ({ page }) => {
  await page.goto('/tools/data-format-studio?tab=json-diff&mode=demo');
  const selected = page.locator('nav [aria-current=page]');
  const search = page.getByRole('searchbox', { name: '搜索工具' });
  await search.fill('JSON');
  await expect(page).toHaveURL(/mode=demo#json-diff$/);
  await expect(selected).toHaveCount(1);
  await expect(selected).toHaveAttribute('href', /#json-diff$/);
  await expect(selected).toBeInViewport();
  await page.locator('a.catalog-page-link[href$="#json-schema"]').click();
  await expect(page.locator('.studio-current strong')).toHaveText('JSON Schema');
  await expect(page).toHaveURL(/mode=demo#json-schema$/);
  await expect(selected).toHaveAttribute('href', /#json-schema$/);
  await page.getByRole('button', { name: '上一个工具' }).click();
  await expect(selected).toHaveAttribute('href', /#json2ts$/);
  await search.fill('SQL 格式化');
  await page.locator('a.catalog-page-link[href$="#sql-format"]').click();
  await expect(page.getByLabel('输入 SQL')).toBeVisible();
  await search.fill('JSON');
  await page.goBack();
  await expect(selected).toHaveAttribute('href', /#json2ts$/);
  await expect(page.locator('.studio-current strong')).toHaveText('JSON 转代码');
  await page.goBack();
  await expect(selected).toHaveAttribute('href', /#json-schema$/);
  await page.goForward();
  await page.goForward();
  await expect(page).toHaveURL(/sql-database-studio#sql-format$/);
  await expect(page.getByLabel('输入 SQL')).toBeVisible();
  await search.fill('');
  await expect(selected).toHaveAttribute('href', /sql-database-studio$/);
});

for (const viewport of [{ width: 390, height: 844 }, { width: 1366, height: 768 }]) {
  test('editors and copy actions are usable at ' + viewport.width + '×' + viewport.height, async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.setViewportSize(viewport);
    const copy = (name: string) => page.getByRole('button', { name, exact: true }).click();
    const clipboard = () => page.evaluate(() => navigator.clipboard.readText());
    for (const [route, label, output, input, expected] of [
      ['sql-database-studio#sql-format', '输入 SQL', 'SQL 输出', "SELECT   'a  b';", "SELECT 'a  b';"],
      ['data-format-studio#json', '原始 JSON', '压缩结果', '{ "id": 9007199254740993 }', '{"id":9007199254740993}'],
    ]) {
      await page.goto('/tools/' + route);
      const editor = page.getByLabel(label, { exact: true });
      await expect(editor).toBeInViewport({ ratio: 0.95 });
      const area = (await editor.boundingBox())!;
      const caption = (await page.locator('main label').filter({ hasText: label }).first().boundingBox())!;
      expect(area.height).toBeGreaterThanOrEqual(180);
      expect(area.y).toBeGreaterThanOrEqual(caption.y + caption.height);
      await editor.fill(input);
      await copy('压缩');
      const result = page.getByLabel(output, { exact: true });
      await expect(result).toHaveValue(expected);
      await result.scrollIntoViewIfNeeded();
      await expect(result).toBeInViewport({ ratio: 0.95 });
      await copy('复制结果');
      await expect.poll(clipboard).toBe(expected);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
    }

    if (viewport.width === 390) await page.locator('#studio-tool-select').selectOption('json-diff');
    else {
      await page.locator('.studio-current').click();
      await page.locator('.studio-catalog-grid button').filter({ hasText: 'JSON 结构化对比' }).click();
    }
    await page.getByLabel('原始 JSON · 左侧').fill('[1,2,3]');
    await page.getByLabel('修改 JSON · 右侧').fill('[1]');
    const summary = page.getByText('导出 JSON Patch · 左侧 → 右侧');
    if (viewport.width > 1000) await expect(summary).toBeInViewport();
    await summary.click();
    const patch = page.locator('main details pre');
    await patch.scrollIntoViewIfNeeded();
    await expect(patch).toBeInViewport({ ratio: 0.95 });
    await copy('复制 Patch');
    await expect.poll(clipboard).toBe(await patch.textContent());
    expect(JSON.parse(await clipboard())).toEqual([{ op: 'remove', path: '/2' }, { op: 'remove', path: '/1' }]);
  });
}
