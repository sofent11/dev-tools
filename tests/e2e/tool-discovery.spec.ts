import { expect, test, type Page } from '@playwright/test';
import catalog from '../../src/tool-catalog.json' with { type: 'json' };

const directory = (page: Page) => page.locator('.directory-link');
const finder = (page: Page) => page.getByRole('searchbox');
const results = (page: Page) => page.getByRole('navigation', { name: '搜索结果' }).getByRole('link');
const rail = (page: Page, name: string) => page.locator('aside').getByRole('link', { name, exact: true });
const tool = (page: Page, id: string) => page.locator('.directory-link[href$="#' + id + '"]');

test('the compact desktop directory exposes every tool as a usable deep link in the first screen', async ({ page }) => {
  await page.goto('/');
  await expect(directory(page)).toHaveCount(catalog.length);
  expect((await directory(page).evaluateAll(links => links.map(link => link.getAttribute('href')))).sort())
    .toEqual(catalog.map(entry => entry.route).sort());
  await expect(page.locator('.studio-page')).toHaveCount(0);
  for (const [width, height] of [[1280, 720], [1366, 768], [1440, 900], [1920, 1080]]) {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => document.fonts.ready);
    const blocked = await directory(page).evaluateAll(links => links.filter(link => {
      const r = link.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return r.height < 24 || r.top < 0 || r.bottom > innerHeight || r.right > innerWidth || !link.contains(hit);
    }).map(link => link.getAttribute('href')));
    expect(blocked, width + ' × ' + height).toEqual([]);
  }
});

test('category, direct link, browser history and old URLs agree on what is open', async ({ page }) => {
  await page.goto('/');
  await rail(page, '数据与数据库').click();
  await expect(page).toHaveURL(/\/\?category=data$/);
  await expect(directory(page)).toHaveCount(catalog.filter(t => ['data-format-studio', 'sql-database-studio'].includes(t.studioId)).length);
  await expect(tool(page, 'json-diff').locator('small')).not.toBeEmpty();
  await tool(page, 'json-diff').click();
  await expect(page).toHaveURL(/\/tools\/data-format-studio#json-diff$/);
  await expect(page.locator('.studio-current')).toHaveText('JSON 结构化对比');
  await page.goBack();
  await expect(rail(page, '数据与数据库')).toHaveAttribute('aria-current', 'page');
  await page.goBack();
  await expect(directory(page)).toHaveCount(catalog.length);
  await page.goForward();
  await page.goForward();
  await expect(page.getByText('结构化差异', { exact: true })).toBeVisible();
  await page.goto('/?tab=csv');
  await expect(page.locator('.studio-current')).toHaveText('CSV ↔ JSON');
  await page.goto('/#json');
  await expect(page.getByLabel('原始 JSON', { exact: true })).toBeVisible();
});

test('search supports keyboard selection and ignores Enter during input composition', async ({ page }) => {
  await page.goto('/');
  await expect(directory(page).first()).toBeVisible();
  await page.keyboard.press('/');
  const input = finder(page);
  await expect(input).toBeFocused();
  await input.fill('json');
  const list = results(page);
  await expect(list.first()).toHaveAttribute('href', /#json$/);
  await input.press('ArrowUp');
  await expect(list.last()).toHaveAttribute('data-selected', 'true');
  await input.press('ArrowDown');
  await expect(list.first()).toHaveAttribute('data-selected', 'true');
  await input.press('ArrowDown');
  const next = await list.nth(1).getAttribute('href');
  await expect(list.nth(1)).toHaveAttribute('data-selected', 'true');
  await input.dispatchEvent('keydown', { key: 'Enter', isComposing: true });
  await expect(input).toBeFocused();
  await expect(page.locator('.tool-directory')).toBeVisible();
  await input.press('Enter');
  await expect(page).toHaveURL(next!);
  await expect(input).toHaveValue('');
  await page.keyboard.press('Meta+k');
  await input.fill('sjc');
  await expect(list.first()).toHaveAttribute('href', /#unix-time-studio$/);
  await input.press('Enter');
  await expect(page).toHaveURL(/#unix-time-studio$/);
});

test('desktop categories preview tools without navigation and support keyboard and pointer selection', async ({ page }) => {
  await page.goto('/tools/data-format-studio#json');
  const editor = page.getByLabel('原始 JSON', { exact: true });
  await editor.fill('{"draft":"keep"}');
  const network = rail(page, '接口与网络');
  const preview = page.locator('.category-preview');
  const links = preview.getByRole('link');
  await network.hover();
  await expect(links.first()).toBeVisible();
  await expect(editor).toBeFocused();
  await expect(page).toHaveURL(/#json$/);
  await page.keyboard.press('Escape');
  await expect(preview).toHaveCount(0);
  await network.press('ArrowRight');
  await expect(links.first()).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(links.last()).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(links.first()).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(network).toBeFocused();
  await expect(preview).toHaveCount(0);
  await editor.hover();
  await network.hover();
  await preview.getByRole('link', { name: 'HTTP 请求', exact: true }).click();
  await expect(preview).toHaveCount(0);
  await expect(page).toHaveURL(/#http$/);
  await page.goBack();
  await expect(page).toHaveURL(/#json$/);
  await expect(editor).toHaveValue('{"draft":"keep"}');
});

test('back restores the browsing position separately for each directory layout', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 700 });
  await page.goto('/');
  const scrollTop = () => page.locator('.directory-scroll').evaluate(element => element.scrollTop);
  await page.getByRole('button', { name: '详细', exact: true }).click();
  const target = tool(page, 'sm-crypto');
  await target.scrollIntoViewIfNeeded();
  const position = await scrollTop();
  expect(position).toBeGreaterThan(0);
  await target.click();
  await expect(page).toHaveURL(/#sm-crypto$/);
  await page.goBack();
  await expect(target).toBeInViewport();
  expect(await scrollTop()).toBe(position);
  await page.getByRole('button', { name: '紧凑', exact: true }).click();
  expect(await scrollTop()).toBe(0);
  await page.getByRole('button', { name: '详细', exact: true }).click();
  expect(await scrollTop()).toBe(position);
});

test('search never hijacks typing, restores editor focus on Escape and recovers from no matches', async ({ page }) => {
  await page.goto('/tools/data-format-studio#json');
  const editor = page.getByLabel('原始 JSON', { exact: true });
  await editor.fill('path');
  await editor.press('End');
  await editor.press('/');
  await expect(editor).toHaveValue('path/');
  await editor.press('Control+k');
  const input = finder(page);
  await expect(input).toBeFocused();
  await input.fill('并不存在的工具49');
  await input.press('Enter');
  await expect(page.getByText('未找到相关工具', { exact: true })).toBeVisible();
  await page.locator('.finder-empty').getByRole('button', { name: '清空搜索' }).click();
  await expect(input).toHaveValue('');
  await expect(input).toBeFocused();
  await input.fill('JSON 美化');
  await expect(results(page).first()).toContainText('当前工具');
  await input.press('Escape');
  await expect(editor).toBeFocused();
  await expect(editor).toHaveValue('path/');
  await input.fill('时间戳');
  await page.mouse.click(10, 400);
  await expect(results(page)).toHaveCount(0);
  await expect(page).toHaveURL(/#json$/);
});

test('favorites sync between tabs and recent visits store only registered IDs for this tab', async ({ page, context }) => {
  await page.goto('/');
  await expect(directory(page)).toHaveCount(catalog.length);
  const other = await context.newPage();
  await other.goto('/?view=favorites');
  await expect(other.getByText('还没有收藏的工具')).toBeVisible();
  const star = page.getByRole('button', { name: '收藏 JSON 格式化', exact: true });
  await star.focus();
  await star.press('Space');
  await expect(tool(other, 'json')).toBeVisible();
  await expect(page.locator('.rail-shortcuts a')).toHaveCount(6);
  await expect(page.locator('.rail-shortcuts a[href$="#unix-time-studio"]')).toHaveCount(1);
  await expect(page).toHaveURL('/');
  await page.reload();
  await page.locator('.rail-shortcuts a[href$="#json"]').click();
  await expect(page.getByRole('button', { name: '取消收藏 JSON 格式化' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: '取消收藏 JSON 格式化' }).click();
  await expect(tool(other, 'json')).toHaveCount(0);
  await page.goto('/tools/data-format-studio?prefs=not-a-tool-id#csv');
  await finder(page).fill('JSON美化');
  await finder(page).press('Enter');
  await rail(page, '最近使用').click();
  await expect(directory(page)).toHaveText(['JSON 格式化美化与压缩', /CSV ↔ JSON/]);
  await page.reload();
  await expect(directory(page)).toHaveCount(2);
  expect(await page.evaluate(() => JSON.parse(sessionStorage.getItem('devtoolbox:recent-tools')!)))
    .toEqual(['data-format-studio#json', 'data-format-studio#csv']);
  await rail(other, '最近使用').click();
  await expect(other.getByText('还没有使用记录')).toBeVisible();
  await page.getByRole('button', { name: '清空最近使用' }).click();
  await page.reload();
  await expect(page.getByText('还没有使用记录')).toBeVisible();
});

test('layout preferences survive a reload while links still work in either language', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '详细', exact: true }).click();
  await expect(tool(page, 'json').locator('small')).toHaveText('美化与压缩');
  await page.getByRole('button', { name: '收起侧栏' }).click();
  await page.getByRole('button', { name: 'Switch to English' }).click();
  await page.getByRole('button', { name: 'Switch to dark mode' }).click();
  await page.reload();
  await expect(page.locator('html')).toHaveClass(/dark/);
  await expect(page.getByRole('button', { name: 'Details', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: 'Expand sidebar' })).toBeVisible();
  await expect(page.locator('.directory-groups')).not.toContainText(/[\u3400-\u9fff]/);
  await rail(page, 'Favorites').click();
  await expect(page.getByText('No favorites yet')).toBeVisible();
  await finder(page).fill('时间与时区工作室');
  await finder(page).press('Enter');
  await expect(page).toHaveURL(/#unix-time-studio$/);
  await page.getByRole('button', { name: 'Switch to Chinese' }).click();
  await expect(page.locator('.studio-current')).toHaveText('时间戳与时区转换');
  await page.getByRole('button', { name: '展开侧栏' }).click();
  await page.locator('.brand-home').click();
  await expect(page.getByRole('button', { name: '详细', exact: true })).toHaveAttribute('aria-pressed', 'true');
});

test('favorites tolerate blocked storage, stale identifiers and duplicates', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('devtoolbox:favorite-tools', JSON.stringify(['bad#id', 'data-format-studio#csv', 'data-format-studio#csv', null]));
    sessionStorage.setItem('devtoolbox:recent-tools', '{malformed');
    Storage.prototype.setItem = () => { throw new DOMException('blocked', 'SecurityError'); };
  });
  await page.goto('/?view=favorites');
  await expect(directory(page)).toHaveCount(1);
  await tool(page, 'csv').click();
  await page.getByRole('button', { name: '取消收藏 CSV ↔ JSON' }).click();
  await expect(page.getByText('浏览器存储不可用，收藏仅在本次打开期间有效。')).toBeVisible();
  await rail(page, '我的收藏').click();
  await expect(directory(page)).toHaveCount(0);
  await rail(page, '最近使用').click();
  await expect(tool(page, 'csv')).toBeVisible();
});

test('the mobile drawer traps focus, closes on escape and leads back to a working tool picker', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const menu = page.getByRole('button', { name: '打开工具目录', exact: true });
  await menu.click();
  await expect(page.getByRole('button', { name: '关闭工具目录', exact: true })).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(page.locator('aside a').first()).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(page.locator('aside a').last()).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menu).toBeFocused();
  await menu.click();
  await rail(page, '数据与数据库').click();
  await expect(menu).toHaveAttribute('aria-expanded', 'false');
  await tool(page, 'csv').click();
  await page.getByLabel('选择工具', { exact: true }).selectOption('json');
  await expect(page.getByLabel('原始 JSON', { exact: true })).toBeVisible();
  await menu.click();
  await rail(page, '数据与数据库').press('ArrowRight');
  await expect(page.locator('.category-preview')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await finder(page).fill('二维码');
  await results(page).first().click();
  await expect(page).toHaveURL(/#qrcode$/);
  await expect(finder(page)).toHaveValue('');
});

test('global search opens a second tab on request, and the local picker stays scoped to its studio', async ({ page, context }) => {
  await page.goto('/tools/data-format-studio#json');
  await finder(page).fill('二维码');
  const opened = context.waitForEvent('page');
  await finder(page).press('Control+Enter');
  const tab = await opened;
  await expect(tab).toHaveURL(/#qrcode$/);
  await tab.close();
  await expect(page).toHaveURL(/#json$/);
  await page.keyboard.press('Escape');
  await page.locator('.studio-current').click();
  const local = page.getByLabel('查找当前工作室的工具', { exact: true });
  await expect(local).toBeFocused();
  await local.fill('二维码');
  await expect(page.locator('.studio-catalog-grid button')).toHaveCount(0);
  await local.fill('json对比');
  await local.press('Enter');
  await expect(page).toHaveURL(/#json-diff$/);
  await page.locator('.studio-current').click();
  await expect(local).toBeFocused();
  await local.press('Escape');
  await expect(page.locator('.studio-current')).toBeFocused();
});

test('search opens the requested operation, and its link survives reload and history navigation', async ({ page }) => {
  await page.goto('/');
  const search = finder(page);
  const action = (name: string) => page.locator('.studio-page').getByRole('button', { name, exact: true });
  await search.fill('二维码识别');
  const path = '/tools/generator-utility-studio?panel=decode#qrcode';
  await expect(results(page).first()).toHaveAttribute('href', path);
  await search.press('Enter');
  await expect(page).toHaveURL(path);
  await expect(action('解析')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByLabel('二维码内容')).toBeVisible();
  await page.reload();
  await expect(action('解析')).toHaveAttribute('aria-pressed', 'true');
  await action('生成').click();
  await expect(page).toHaveURL('/tools/generator-utility-studio#qrcode');
  await page.goBack();
  await expect(action('解析')).toHaveAttribute('aria-pressed', 'true');
  await page.goForward();
  await expect(action('生成')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('.studio-current').click();
  const local = page.getByLabel('查找当前工作室的工具', { exact: true });
  await local.fill('QR decoder');
  await local.press('Enter');
  await expect(page).toHaveURL(path);
  await expect(action('解析')).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: '上一个工具' }).click();
  await expect(page).not.toHaveURL(/panel=/);
  for (const [query, panel, name] of [
    ['PDF 转 PNG', 'toImage', 'PDF 转图片'],
    ['png to svg', 'vectorizer', '图片矢量化 (Vectorizer)'],
    ['表情包拆分', 'split', '表情包拆分'],
    ['CSS 渐变', 'gradient', '渐变'],
    ['border radius', 'radius', '圆角'],
    ['毛玻璃', 'glass', '毛玻璃'],
  ]) {
    await search.fill(query);
    await results(page).first().click();
    expect(new URL(page.url()).search).toBe('?panel=' + panel);
    await expect(action(name)).toHaveAttribute('aria-pressed', 'true');
  }
  await page.goto('/tools/generator-utility-studio?panel=gradient#qrcode');
  await expect(action('生成')).toHaveAttribute('aria-pressed', 'true');
});
