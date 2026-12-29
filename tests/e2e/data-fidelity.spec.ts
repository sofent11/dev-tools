import { expect, test, type Page } from '@playwright/test';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const editor = (page: Page, name: string) => page.getByLabel(name, { exact: true });

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('locale', 'zh-CN'));
});

test('adjacent large IDs stay distinct through formatting, patch export, merge and undo', async ({ page }) => {
  const original = '{"id":9007199254740992,"n":1.00e+20}';
  const target = '{"id":9007199254740993,"n":1.00e+20}';
  await page.goto('/tools/data-format-studio#json');
  await editor(page, '原始 JSON').fill(target);
  await button(page, '格式化').click();
  await expect(editor(page, '格式化结果')).toHaveValue('{\n  "id": 9007199254740993,\n  "n": 1.00e+20\n}');
  await button(page, '压缩').click();
  await expect(editor(page, '压缩结果')).toHaveValue(target);
  await button(page, '暂存').click();
  await editor(page, '打开全局数据暂存箱').click();
  const dialog = page.getByRole('dialog', { name: '全局数据暂存箱' });
  await expect(dialog).toContainText('9007199254740993');
  await editor(page, '关闭全局数据暂存箱').click();
  await page.goto('/tools/data-format-studio#json-diff');
  const left = editor(page, '原始 JSON · 左侧');
  await left.fill(original);
  await editor(page, '修改 JSON · 右侧').fill(target);
  await page.getByText('导出 JSON Patch · 左侧 → 右侧').click();
  const patch = page.locator('main details pre');
  await expect(patch).toContainText('"path": "/id"');
  await expect(patch).toContainText('"value": 9007199254740993');
  await page.getByTitle('将此差异项合并到左侧').last().click();
  await expect(left).toHaveValue(/9007199254740993[\s\S]*1.00e\+20/);
  await expect(patch).toHaveText('[]');
  await button(page, '撤销上次合并').click();
  await expect(left).toHaveValue(original);
});

test('CSV includes fields first seen in later rows and invalidates failed exports', async ({ page }) => {
  await page.goto('/tools/data-format-studio#csv');
  await button(page, 'JSON → CSV').click();
  const input = editor(page, 'JSON 输入');
  await input.fill('[{"id":1},{"id":2,"extra":"x"}]');
  await button(page, '转换').click();
  await expect(editor(page, 'CSV 输出')).toHaveValue('id,extra\n1,\n2,x');
  for (const value of ['[{"a":[1]}]', '[']) {
    await input.fill(value);
    await button(page, '转换').click();
    await expect(page.getByRole('alert')).toBeVisible();
    await expect(editor(page, 'CSV 输出')).toHaveValue('');
    await expect(button(page, '暂存')).toBeDisabled();
    await expect(button(page, '反向转换')).toBeDisabled();
  }
});
