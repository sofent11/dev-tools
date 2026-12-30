import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import shortcut from '../../src/video-shortcut.json' with { type: 'json' };

const route = '/tools/image-media-studio#video-download';
const file = '/shortcuts/' + shortcut.filename + '?v=' + shortcut.sha256.slice(0, 12);

test('desktop search jumps directly to the shortcut, including after reload and Back', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('locale', 'zh-CN'));
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/');
  const finder = page.getByRole('searchbox');
  await finder.fill('下载视频快捷指令');
  await finder.press('Enter');
  await expect(page).toHaveURL('/tools/image-media-studio?panel=shortcut#video-download');
  const download = page.getByRole('link', { name: '下载快捷指令' });
  await expect(download).toBeInViewport({ ratio: 1 });
  await page.reload();
  await expect(download).toBeInViewport({ ratio: 1 });
  await page.locator('summary').filter({ hasText: 'iPhone 快捷指令' }).click();
  await expect(page).toHaveURL(route);
  await expect(download).toBeHidden();
  await page.goBack();
  await expect(download).toBeInViewport({ ratio: 1 });
});

test('iPhone shortcut download delivers the signed file and replacement instructions on a narrow screen', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.addInitScript(() => localStorage.setItem('locale', 'zh-CN'));
  await page.goto(route);
  const panel = page.locator('details').filter({ hasText: 'iPhone 快捷指令' });
  await panel.locator('summary').click();
  await expect(panel).toContainText('已安装旧版时，请选择替换');
  await expect(panel).toContainText('按最近添加排序');
  expect(await panel.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
  const link = panel.getByRole('link', { name: '下载快捷指令' });
  await expect(link).toHaveAttribute('href', file);
  await expect(link.locator('button')).toHaveCount(0);
  const pending = page.waitForEvent('download');
  await link.click();
  const downloaded = await pending;
  expect(downloaded.suggestedFilename()).toBe(shortcut.name + '.shortcut');
  const actual = await readFile(await downloaded.path());
  expect(actual.toString('ascii', 0, 4)).toBe('AEA1');
  expect(actual.equals(await readFile('public/shortcuts/' + shortcut.filename))).toBe(true);
});

test('desktop can copy the same download link without the page URL, private Worker or token', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.addInitScript(() => {
    localStorage.setItem('locale', 'en-US');
    localStorage.setItem('video-catch-worker-endpoint', 'https://private.example');
  });
  await page.goto(route);
  await page.locator('details').first().locator('summary').click();
  await page.locator('input[type=password]').fill('test-credential');
  const panel = page.locator('details').filter({ hasText: 'iPhone Shortcut' });
  await panel.locator('summary').click();
  await expect(panel).toContainText('Choose Replace');
  await expect(panel).toContainText(shortcut.workerEndpoint);
  await expect(panel.getByRole('link', { name: 'Download shortcut' })).toHaveAttribute('href', file);
  await panel.getByRole('button', { name: 'Copy download link' }).click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(new URL(file, page.url()).href);
});
