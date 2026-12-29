import { expect, test, type Page } from '@playwright/test';

const open = async (page: Page) => {
  await page.addInitScript(() => localStorage.setItem('locale', 'zh-CN'));
  await page.goto('/tools/data-format-studio#json');
  await page.getByText('从暂存箱载入', { exact: true }).first().click();
};
const add = (page: Page, name: string, sensitive = false) =>
  page.evaluate(data => dispatchEvent(new CustomEvent('add-scratchpad-item', { detail: data })), {
    name, content: JSON.stringify({ name }), type: 'json', sensitive,
  });
const option = (page: Page, name: string) => page.locator('main details select option').filter({ hasText: name });

test('two tabs retain concurrent writes, propagate changes and isolate session-only records', async ({ context, page }) => {
  const second = await context.newPage();
  await Promise.all([open(page), open(second)]);
  await Promise.all([add(page, 'first.json'), add(second, 'second.json')]);
  for (const tab of [page, second]) {
    await expect(option(tab, 'first.json')).toHaveCount(1);
    await expect(option(tab, 'second.json')).toHaveCount(1);
  }
  await add(page, 'only-here.json', true);
  await expect(option(page, 'only-here.json')).toHaveCount(1);
  await second.reload();
  await second.getByText('从暂存箱载入', { exact: true }).first().click();
  await expect(option(second, 'first.json')).toHaveCount(1);
  await expect(option(second, 'second.json')).toHaveCount(1);
  await expect(option(second, 'only-here.json')).toHaveCount(0);
  await second.locator('main details select').selectOption({ label: 'first.json · 1KB' });
  await expect(second.getByLabel('原始 JSON', { exact: true })).toHaveValue('{"name":"first.json"}');
  await second.getByLabel('打开全局数据暂存箱').click();
  const dialog = second.getByRole('dialog', { name: '全局数据暂存箱' });
  await dialog.getByRole('button', { name: 'first.json', exact: true }).click();
  const rename = dialog.getByRole('textbox');
  await rename.fill('renamed.json');
  await rename.press('Enter');
  await expect(option(page, 'renamed.json')).toHaveCount(1);
  await expect(option(page, 'only-here.json')).toHaveCount(1);
  await dialog.getByTitle('删除', { exact: true }).first().click();
  await expect(page.locator('main details select option')).toHaveCount(3);
  await add(page, 'third.json');
  await expect(option(second, 'third.json')).toHaveCount(1);
  await expect(second.locator('main details select option')).toHaveCount(3);
  await page.reload();
  await expect(page.locator('main details select option')).toHaveCount(3);
  await expect(option(page, 'only-here.json')).toHaveCount(0);
  await dialog.getByRole('button', { name: '清空暂存箱', exact: true }).click();
  await dialog.getByRole('button', { name: '确认清空全部暂存内容', exact: true }).click();
  await expect(page.locator('main details select')).toHaveCount(0);
  await page.reload();
  await expect(page.getByLabel('原始 JSON', { exact: true })).toBeVisible();
  await expect(page.locator('main details select')).toHaveCount(0);
});

test('blocked IndexedDB retains separate small texts across tabs and reloads', async ({ context, page }) => {
  await context.addInitScript(() => {
    const openDb = indexedDB.open.bind(indexedDB);
    indexedDB.open = (name, version) => {
      if (name === 'devtoolbox-scratchpad-db') throw new DOMException('Test storage blocked', 'SecurityError');
      return openDb(name, version);
    };
  });
  const second = await context.newPage();
  await Promise.all([open(page), open(second)]);
  await Promise.all([add(page, 'a.json'), add(second, 'b.json')]);
  await expect(option(page, 'b.json')).toHaveCount(1);
  await expect(option(second, 'a.json')).toHaveCount(1);
  await page.reload();
  await expect(page.locator('main details select option')).toHaveCount(3);
});
