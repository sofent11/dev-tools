import { expect, test, type Page } from '@playwright/test';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const editor = (page: Page, name: string) => page.getByLabel(name, { exact: true });

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('locale', 'zh-CN'));
});

const readPersisted = (page: Page) => page.evaluate(async () => {
  const name = 'devtoolbox-scratchpad-db';
  const local = Object.entries(localStorage);
  if (!(await indexedDB.databases()).some(db => db.name === name)) return JSON.stringify(local);
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(name);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  try {
    const records = await Promise.all(Array.from(db.objectStoreNames, store => new Promise<unknown[]>((resolve, reject) => {
      const request = db.transaction(store).objectStore(store).getAll();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    })));
    return JSON.stringify({ local, records });
  } finally { db.close(); }
});

for (const [tool, input, content] of [
  ['json', '原始 JSON', '{"id":"session-fixture"}'],
  ['csv', 'CSV 输入', 'id,name\n1,session-fixture'],
  ['yaml', 'YAML 输入', 'id: session-fixture'],
  ['markdown', 'Markdown 输入', '# session-fixture'],
]) {
  test(tool + ' keeps derived scratchpad items session-only after edits and reuse', async ({ page }) => {
    const route = tool === 'markdown' ? 'text-markup' : 'data-format';
    await page.goto('/tools/' + route + '-studio#' + tool);
    await expect(editor(page, input)).toBeVisible();
    await page.evaluate(value => {
      for (const detail of [
        { name: 'ordinary.txt', content: 'keep-after-reload', type: 'text' },
        { name: 'session-fixture.txt', content: value, type: 'text', sensitive: true },
      ]) dispatchEvent(new CustomEvent('add-scratchpad-item', { detail }));
    }, content);
    const picker = page.locator('main details').filter({ hasText: '从暂存箱载入' }).last();
    await picker.locator('summary').click();
    const options = picker.locator('select option');
    await expect(options).toHaveCount(3);
    await picker.locator('select').selectOption({ label: 'session-fixture.txt · 1KB' });
    await expect(editor(page, input)).toHaveValue(content);
    await expect(page.getByText('敏感内容和处理结果仅限当前标签页，刷新后清除。')).toBeVisible();
    await editor(page, input).fill(content + '\n');
    if (tool === 'json') {
      await button(page, '格式化').click();
      await button(page, '继续处理').click();
      await page.locator('a[href="/tools/text-markup-studio"]').first().click();
      await expect(editor(page, '原始文本')).toBeVisible();
      await page.locator('a[href="/tools/data-format-studio"]').first().click();
      await button(page, '压缩').click();
      await expect(editor(page, '压缩结果')).toHaveValue(content);
    } else if (tool !== 'markdown') {
      await button(page, '转换').click();
      await button(page, '反向转换').click();
      await button(page, '转换').click();
    }
    await button(page, tool === 'markdown' ? '暂存 HTML' : '暂存').click();
    await expect(options).toHaveCount(4);
    const records = await readPersisted(page);
    expect(records).toContain('keep-after-reload');
    expect(records).not.toContain('session-fixture');
    await page.reload();
    await picker.locator('summary').click();
    await expect(options).toHaveCount(2);
    await expect(options.last()).toContainText('ordinary.txt');
  });
}
