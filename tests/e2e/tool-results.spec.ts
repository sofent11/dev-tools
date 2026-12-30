import { expect, test, type Page } from '@playwright/test';
import QRCode from 'qrcode';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

test('JSON branches expand from the keyboard and a merge can be undone independently', async ({ page }) => {
  await page.goto('/tools/data-format-studio#json-diff');
  await button(page, '载入示例').click();
  const branch = page.locator('.studio-page button[aria-expanded]').first();
  await expect(branch).toHaveAttribute('aria-expanded', 'true');
  const version = page.getByText('root.version', { exact: true });
  await expect(version).toBeVisible();
  await branch.press('Space');
  await expect(version).toBeHidden();
  await branch.press('Enter');
  await expect(version).toBeVisible();
  const left = page.getByLabel('原始 JSON · 左侧');
  const right = page.getByLabel('修改 JSON · 右侧');
  const original = await left.inputValue();
  const other = await right.inputValue();
  await version.locator('../..').getByTitle('将此差异项合并到左侧').click();
  const merged = JSON.parse(original);
  merged.version = JSON.parse(other).version;
  expect(JSON.parse(await left.inputValue())).toEqual(merged);
  await expect(right).toHaveValue(other);
  await button(page, '撤销上次合并').click();
  await expect(left).toHaveValue(original);
});

test('long changed lines fit their columns in both diff layouts', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/tools/text-markup-studio#diff');
  const line = 'x'.repeat(190);
  await page.getByLabel('原始文本', { exact: true }).fill(line + ' before');
  await page.getByLabel('修改后文本', { exact: true }).fill(line + ' after');
  for (const mode of ['左右对照', '统一视图']) {
    await button(page, mode).click();
    const value = page.locator('.studio-page .whitespace-pre-wrap').filter({ hasText: line + ' after' });
    await expect(value).toHaveCount(1);
    expect(await value.evaluate(el => el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 1)).toBe(true);
  }
});

test('hex offsets, arrow navigation across pages and the selected byte stay in sync', async ({ page }) => {
  await page.goto('/tools/encoding-binary-studio#hex-viewer');
  const file = { name: 'example.bin', mimeType: 'application/octet-stream', buffer: Buffer.alloc(515, 65) };
  const upload = page.locator('input[type=file]');
  await upload.setInputFiles(file);
  const offset = page.getByLabel('跳转偏移', { exact: true });
  await offset.fill('0x1ff');
  await offset.press('Enter');
  const cell = page.locator('[data-offset="511"]');
  await expect(cell).toHaveAttribute('aria-pressed', 'true');
  await expect(cell).toBeInViewport();
  await cell.press('ArrowRight');
  const current = page.locator('[data-offset="512"]');
  await expect(current).toBeFocused();
  await expect(current).toBeInViewport();
  const info = page.getByRole('status', { name: '选定字节明细' });
  await expect(info).toContainText('位置 (Index):512');
  await expect(info).toContainText('0x41');
  await current.press('End');
  await expect(page.locator('[data-offset="514"]')).toBeFocused();
  await upload.setInputFiles(file);
  await expect(offset).toHaveValue('');
  await expect(info).toHaveCount(0);
  await expect(page.locator('[data-offset="0"]')).toHaveAttribute('tabindex', '0');
});

test('QR file selection works by keyboard, permits a retry and invalidates stale output', async ({ page }) => {
  await page.goto('/tools/generator-utility-studio#qrcode');
  await button(page, '解析').click();
  const input = page.locator('input[type=file]');
  const decoded = page.getByLabel('二维码内容');
  const chooser = page.waitForEvent('filechooser');
  await input.press('Enter');
  const image = { name: 'retry.png', mimeType: 'image/png', buffer: await QRCode.toBuffer('qr-fixture') };
  await (await chooser).setFiles(image);
  await expect(decoded).toHaveValue('qr-fixture');
  await expect(input).toHaveValue('');
  await input.setInputFiles({ ...image, buffer: Buffer.from('invalid') });
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(decoded).toHaveValue('');
  await expect(button(page, '复制结果')).toBeDisabled();
  await input.setInputFiles(image);
  await expect(decoded).toHaveValue('qr-fixture');
  await expect(page.getByRole('alert')).toBeHidden();
});

test('the 3D canvas and current tool follow changes in the available work area', async ({ page }) => {
  await page.goto('/tools/cad-geometry-studio#3d-csg');
  // Navigation finishes before the lazy workbench mounts its initial scene.
  // Start measuring layout only once the scene controls are visible.
  await page.getByRole('group', { name: '选择实体 基准立方体 A', exact: true }).waitFor();
  const canvas = page.locator('.studio-page canvas').first();
  await expect(canvas).toBeVisible();
  const expectCanvasToFit = () => expect.poll(() =>
    canvas.evaluate(el => Math.abs(el.parentElement!.clientWidth - el.clientWidth)),
  ).toBeLessThan(2);
  await expectCanvasToFit();
  const initial = await canvas.evaluate(el => el.clientWidth);
  await button(page, '收起侧栏').click();
  await expect.poll(() => canvas.evaluate(el => el.clientWidth)).toBeGreaterThan(initial);
  await expectCanvasToFit();
  await page.setViewportSize({ width: 1024, height: 700 });
  await button(page, '展开侧栏').click();
  await expectCanvasToFit();
  await expect(page.locator('.studio-current')).toBeInViewport({ ratio: 1 });
});

test('hex navigation follows visible rows and keeps the same byte on resize', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto('/tools/encoding-binary-studio#hex-viewer');
  await button(page, '载入示例').click();
  const table = page.locator('.studio-page table');
  const row = table.locator('tbody tr').first().locator('[data-offset]');
  const cell = (offset: number) => table.locator('[data-offset="' + offset + '"]');
  await expect(row).toHaveCount(16);
  await table.getByRole('button', { name: 'ASCII 0 · A' }).click();
  await expect(cell(0)).toBeFocused();
  await cell(0).press('ArrowDown');
  await expect(cell(16)).toBeFocused();
  for (const [width, columns] of [[1024, 8], [390, 8], [320, 4], [1366, 16]]) {
    await page.setViewportSize({ width, height: 768 });
    await expect(row).toHaveCount(columns);
    await expect(cell(16)).toBeFocused();
    await expect(cell(16)).toHaveAttribute('aria-pressed', 'true');
    expect(await table.evaluate(el => el.parentElement!.scrollWidth - el.parentElement!.clientWidth)).toBeLessThanOrEqual(1);
    expect(await page.evaluate(() => document.documentElement.scrollHeight - innerHeight)).toBeLessThanOrEqual(1);
    for (const [key, index] of [['ArrowDown', 16 + columns], ['ArrowUp', 16], ['End', 15 + columns], ['Home', 16]] as const) {
      await page.keyboard.press(key);
      await expect(cell(index)).toBeFocused();
    }
  }
});

test('all Unicode fields fit a narrow panel with both UTF-16 columns enabled', async ({ page }) => {
  await page.goto('/tools/encoding-binary-studio#unicode-inspector');
  await page.getByLabel('待分析文本', { exact: true }).fill('中A🙂');
  await page.getByLabel('显示 UTF-16 编码').check();
  const region = page.getByRole('region', { name: '字符详情', exact: true });
  await expect(region.locator('tbody tr')).toHaveCount(3);
  for (const width of [320, 390, 1024, 1366]) {
    await page.setViewportSize({ width, height: 768 });
    const cells = region.locator('tbody tr').first().locator('td');
    await expect(cells).toHaveCount(7);
    await expect(cells.last()).toBeVisible();
    await expect(cells.nth(1)).toHaveText('U+4E2D');
    expect(await region.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    await cells.last().scrollIntoViewIfNeeded();
    await expect(page.locator('.workspace-header')).toBeInViewport();
    if (width <= 390) await expect(cells.last().locator('span')).toBeVisible();
  }
});
