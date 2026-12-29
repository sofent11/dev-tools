import { createHash, createHmac } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import catalog from '../../src/tool-catalog.json' with { type: 'json' };

const open = async (page: Page, id: string) => {
  await page.goto(catalog.find(tool => tool.id === id)!.route);
  await expect(page.locator('main .studio-page')).toBeVisible();
};
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

test('organization results filter the two synthetic records without using an external account', async ({ page }) => {
  const member = { login: 'sample-user' };
  const record = (login: string, nodes: typeof member[]) => ({ login, membersWithRole: { nodes } });
  await page.route('https://api.github.com/graphql', route => {
    const data = route.request().postDataJSON().variables.login
      ? { organization: record('parent', [member]) }
      : { search: { nodes: [record('first-child', [member]), record('second-child', [])] } };
    return route.fulfill({ json: { data } });
  });
  await open(page, 'github-org-research');
  await page.locator('main input[type=password]').fill('test-fixture-only');
  await button(page, '查找组织关联').click();
  await expect(page.locator('main tbody tr')).toHaveCount(2);
  await page.getByLabel('关联线索', { exact: true }).selectOption('parent');
  await expect(page.locator('main tbody tr')).toHaveCount(1);
  await expect(page.locator('main tbody tr')).toContainText('first-child');
  await page.getByLabel('关联线索', { exact: true }).selectOption('none');
  await expect(page.locator('main tbody tr')).toContainText('second-child');
});

test('Base64 round trips UTF-8 and rejects invalid input without exporting stale text', async ({ page }) => {
  await open(page, 'base64');
  const text = 'Hello 👋，世界';
  await page.getByLabel('原始文本', { exact: true }).fill(text);
  await button(page, '开始编码').click();
  await expect(page.getByLabel('编码结果', { exact: true })).toHaveValue(Buffer.from(text).toString('base64'));
  await button(page, '反向转换').click();
  await button(page, '开始解码').click();
  await expect(page.getByLabel('解码文本', { exact: true })).toHaveValue(text);
  await page.getByLabel('Base64 输入', { exact: true }).fill('##');
  await button(page, '开始解码').click();
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(button(page, '复制结果')).toBeDisabled();
});

test('WebSocket local mock echoes the frame and disables sends after disconnect', async ({ page }) => {
  await open(page, 'websocket-sse');
  await page.getByLabel(/启用本地 Mock/).check();
  await button(page, '建立连接').click();
  const send = button(page, '发送数据帧');
  await expect(send).toBeEnabled();
  await page.locator('main textarea').first().fill('test-message');
  await send.click();
  await expect(page.locator('main')).toContainText('"received": "test-message"');
  await button(page, '断开连接').click();
  await expect(send).toBeDisabled();
});

test('HTTP probe records a completed local request and resets its samples after pause', async ({ page }) => {
  let calls = 0;
  await page.route('**/probe-fixture?**', route => {
    calls++;
    return route.fulfill({ status: 200, body: 'ok' });
  });
  await open(page, 'ping');
  await page.locator('main .studio-page select').first().selectOption('custom');
  await page.getByPlaceholder('https://api.myhost.com/health').fill('http://127.0.0.1:4173/probe-fixture?example=1');
  await page.locator('main .studio-page select').last().selectOption('5000');
  await button(page, '开启探测').click();
  await expect(page.locator('main')).toContainText('1次采样');
  await button(page, '暂停探测').click();
  await expect(page.locator('main')).toContainText('已暂停');
  expect(calls).toBe(1);
  await button(page, '重置').click();
  await expect(page.locator('main')).toContainText('0次采样');
});

test('user agent identifies mobile input then restores the current browser', async ({ page }) => {
  await open(page, 'useragent');
  const input = page.getByPlaceholder('粘贴 User Agent 文本');
  await input.fill('Mozilla/5.0 (Linux; Android 14) Mobile');
  await expect(page.getByText('Android', { exact: true })).toBeVisible();
  await expect(page.getByText('移动设备', { exact: true })).toBeVisible();
  await button(page, '使用当前浏览器').click();
  await expect(input).toHaveValue(await page.evaluate(() => navigator.userAgent));
});

test('device information updates the window size independently of the screen', async ({ page }) => {
  await open(page, 'device');
  for (const [width, height] of [[1024, 700], [790, 641]]) {
    await page.setViewportSize({ width, height });
    await expect(page.locator('main')).toContainText(width + ' x ' + height);
  }
});

test('color conversion gives red RGB and black on white contrast', async ({ page }) => {
  await open(page, 'color');
  const hex = page.locator('main input[maxlength="6"]');
  await hex.fill('ff0000');
  await expect(page.locator('main')).toContainText('rgba(255, 0, 0, 1.00)');
  await hex.fill('000000');
  await expect(page.locator('main')).toContainText('21.00');
});

test('CSS generator changes its output property when switching from shadow to gradient', async ({ page }) => {
  await open(page, 'css-generator');
  const main = page.locator('main');
  await expect(main).toContainText('box-shadow: 0px 18px');
  await button(page, '渐变').click();
  await expect(main).toContainText('background: linear-gradient(');
  await expect(main).not.toContainText('box-shadow:');
});

test('SVG CSS preserves quotes, whitespace and non-ASCII characters through the data URI', async ({ page }) => {
  await open(page, 'svg-css');
  const svg = '<svg xmlns="http://www.w3.org/2000/svg"><text>50%  甲 &amp; "乙"</text></svg>';
  await page.locator('main textarea').first().fill(svg);
  for (const [mode, property] of [['背景图', 'background-image'], ['蒙版', 'mask-image']]) {
    await button(page, mode).click();
    const css = await page.locator('main textarea').last().inputValue();
    expect(css).toContain(property);
    expect(decodeURIComponent(css.match(/data:image\/svg\+xml,([^"]+)/)![1])).toBe(svg);
  }
});

const uploadPng = async (page: Page, transparent = false) => {
  const base64 = await page.evaluate(cutout => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 64;
    const context = canvas.getContext('2d')!;
    context.fillStyle = '#ff0000';
    context.fillRect(0, 0, cutout ? 32 : 64, 64);
    return canvas.toDataURL().split(',')[1];
  }, transparent);
  const buffer = Buffer.from(base64, 'base64');
  await page.locator('main input[type=file]').setInputFiles({ name: 'red.png', mimeType: 'image/png', buffer });
  return buffer;
};

test('image Base64 preserves every PNG byte when changing embedding mode', async ({ page }) => {
  await open(page, 'image-base64');
  const bytes = await uploadPng(page);
  const output = page.locator('main textarea');
  await expect(output).toHaveValue(/^data:image\/png;base64,/);
  expect(Buffer.from((await output.inputValue()).split(',')[1], 'base64')).toEqual(bytes);
  await button(page, 'Base64').click();
  await expect(output).toHaveValue(bytes.toString('base64'));
});

test('image palette counts only visible pixels in a half-transparent red fixture', async ({ page }) => {
  await open(page, 'image-colors');
  await uploadPng(page, true);
  await expect(page.locator('main pre')).toHaveText('#ff0000');
  await button(page, 'CSS 变量').click();
  await expect(page.locator('main pre')).toHaveText('--color-1: #ff0000;');
});

test('perler grid totals and color count change with the selected size', async ({ page }) => {
  await open(page, 'perler-beads');
  await uploadPng(page);
  for (const [name, size] of [['入门 · 32 格', 32], ['精细 · 64 格', 64]] as const) {
    await button(page, name).click();
    await expect(page.locator('main')).toContainText((size * size) + ' 颗 · 1 色');
    await expect(button(page, '下载图纸')).toBeEnabled();
  }
});

test('hash output agrees with Node for UTF-8 input and resets on empty', async ({ page }) => {
  await open(page, 'hash');
  const text = '本地 fixture';
  await page.locator('main textarea').fill(text);
  const digest = createHash('sha256').update(text).digest('hex');
  await expect(page.getByText(digest, { exact: true })).toBeVisible();
  await page.locator('main textarea').clear();
  await expect(page.getByText(digest, { exact: true })).toHaveCount(0);
});

test('HMAC output follows the current local test message', async ({ page }) => {
  await open(page, 'hmac');
  const key = 'fixture-key';
  await page.getByPlaceholder('Secret key...').fill(key);
  for (const text of ['synthetic message', '测试']) {
    await page.getByPlaceholder('Message to sign...').fill(text);
    await expect(page.locator('main textarea[readonly]')).toHaveValue(createHmac('sha256', key).update(text).digest('hex'));
  }
});

test('Basic Auth encodes UTF-8 form fields without sending them', async ({ page }) => {
  await open(page, 'basic-auth');
  await page.locator('main input:not([type=password])').fill('测试');
  await page.locator('main input[type=password]').fill('fixture');
  await expect(page.locator('main')).toContainText('Authorization: Basic ' + Buffer.from('测试:fixture').toString('base64'));
});

test('SM3 standard library and browser runtime agree for the same test text', async ({ page }) => {
  await open(page, 'sm-crypto');
  await page.getByRole('button', { name: /SM3 杂凑计算/ }).click();
  const text = '验证 UTF-8';
  await page.locator('main textarea').fill(text);
  await expect(page.locator('main')).toContainText(createHash('sm3').update(text).digest('hex').toUpperCase());
});

test('UUID batch size and version agree with selected controls', async ({ page }) => {
  await open(page, 'uuid');
  for (const count of [5, 1]) {
    await page.locator('main input[type=number]').fill(String(count));
    await button(page, '重新生成').click();
    const ids = (await page.locator('main').innerText()).match(/\b[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}\b/gi);
    expect(ids).toHaveLength(count);
  }
});

test('chmod presets and clearing every permission agree with octal and symbolic modes', async ({ page }) => {
  await open(page, 'chmod');
  await button(page, '可执行文件 · 755').click();
  await expect(page.locator('main')).toContainText('-rwxr-xr-x');
  const bits = page.locator('main input[type=checkbox]');
  await expect(bits).toHaveCount(9);
  for (const bit of await bits.all()) await bit.uncheck();
  await expect(page.locator('main')).toContainText('chmod 000 filename');
  await expect(page.locator('main')).toContainText('----------');
});
