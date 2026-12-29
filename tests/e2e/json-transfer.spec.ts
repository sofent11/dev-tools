import { expect, test, type Page } from '@playwright/test';
import { readPersisted } from './scratchpad-helpers';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const editor = (page: Page, name: string) => page.getByLabel(name, { exact: true });
const sendTo = (page: Page, tab: string) => editor(page, '用其他工具打开').selectOption(tab);
const incoming = (page: Page) => editor(page, '待接收的 JSON');
const http = '/tools/network-diagnostics-studio#http';
const formatter = '/tools/data-format-studio#json';
const endpoint = 'http://127.0.0.1:4173/fixture-api';

test('one HTTP request reaches an exact patch without clipboard use or persistent copies', async ({ page }) => {
  const body = '{"user":"private-session-data","id":9007199254740993}';
  let requests = 0;
  await page.route(endpoint, route => {
    requests++;
    return route.fulfill({ body, contentType: 'application/json' });
  });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { value: {
      writeText: () => { document.body.dataset.copied = 'yes'; },
      readText: () => { document.body.dataset.copied = 'yes'; },
    } });
  });
  await page.goto(http);
  await page.getByPlaceholder('https://api.example.com/data').fill(endpoint);
  await button(page, '发送请求').click();
  await sendTo(page, 'json');
  await expect(incoming(page)).toContainText('HTTP 响应');
  await expect(incoming(page)).toContainText('仅当前标签页');
  await expect(editor(page, '原始 JSON')).toHaveValue('');
  await button(page, '载入内容').click();
  await expect(editor(page, '原始 JSON')).toHaveValue(body);
  await expect(incoming(page)).toHaveCount(0);
  await button(page, '格式化').click();
  await button(page, '暂存').click();
  await expect(page.getByText('结果已暂存，仅当前标签页可用')).toBeVisible();
  await sendTo(page, 'right');
  await expect(incoming(page)).toContainText('JSON 格式化');
  await expect(incoming(page)).toContainText('仅当前标签页');
  await button(page, '载入内容').click();
  await expect(editor(page, '修改 JSON · 右侧')).toHaveValue(/9007199254740993/);
  await editor(page, '原始 JSON · 左侧').fill(body.replace('993', '992'));
  await page.getByText('导出 JSON Patch · 左侧 → 右侧').click();
  await expect(page.locator('main details pre')).toContainText('"value": 9007199254740993');
  expect(await readPersisted(page)).not.toContain('private-session-data');
  expect(await page.evaluate(() => JSON.stringify([location.href, history.state, Object.entries(sessionStorage)]))).not.toContain('private-session-data');
  await expect(page.locator('body')).not.toHaveAttribute('data-copied');
  await page.goBack();
  await expect(editor(page, '原始 JSON')).toHaveValue(body);
  await page.goForward();
  await expect(editor(page, '修改 JSON · 右侧')).toHaveValue(/9007199254740993/);
  await expect(incoming(page)).toHaveCount(0);
  await page.reload();
  await expect(editor(page, '修改 JSON · 右侧')).toHaveValue('');
  expect(requests).toBe(1);
});

test('cancelling and navigating away preserve the destination draft and discard the offer', async ({ page }) => {
  await page.goto('/tools/data-format-studio#json-diff');
  const left = editor(page, '原始 JSON · 左侧');
  await left.fill('{"saved":true}');
  await page.locator('a.catalog-tool[href="/tools/data-format-studio"]').click();
  await editor(page, '原始 JSON').fill('{"new":1}');
  for (const action of ['cancel', 'leave', 'replace']) {
    await button(page, '压缩').click();
    await sendTo(page, 'left');
    await expect(incoming(page)).toBeVisible();
    await expect(left).toHaveValue('{"saved":true}');
    if (action === 'cancel') {
      await button(page, '取消传递').click();
      await expect(left).toHaveValue('{"saved":true}');
    } else if (action === 'leave') {
      await page.goBack();
      await expect(editor(page, '原始 JSON')).toBeVisible();
      await page.goForward();
      await expect(left).toHaveValue('{"saved":true}');
    } else {
      await button(page, '替换当前输入').click();
      await expect(left).toHaveValue('{"new":1}');
    }
    await expect(incoming(page)).toHaveCount(0);
    await page.goBack();
    await expect(editor(page, '原始 JSON')).toHaveValue('{"new":1}');
  }
});

test('JSON samples feed real schema validation and type generation', async ({ page }) => {
  await page.goto(formatter);
  const sample = '{"orderId":"9007199254740993","active":true}';
  await editor(page, '原始 JSON').fill(sample);
  await button(page, '压缩').click();
  await sendTo(page, 'json-schema');
  await button(page, '载入内容').click();
  await expect(editor(page, 'JSON 数据')).toHaveValue(sample);
  await button(page, '从样例生成 Schema').click();
  await expect(editor(page, 'Schema 定义')).toHaveValue(/orderId/);
  await button(page, '校验数据').click();
  await expect(page.getByText('支持的规则检查通过。')).toBeVisible();
  await page.goBack();
  await button(page, '压缩').click();
  await sendTo(page, 'json2ts');
  await button(page, '载入内容').click();
  await button(page, '生成代码').click();
  await expect(editor(page, '生成的代码')).toHaveValue(/orderId.*string/);
  await expect(editor(page, '生成的代码')).toHaveValue(/active.*boolean/);
});

test('editing a request or receiving non-JSON prevents sending an old response', async ({ page }) => {
  await page.route(endpoint, route => route.fulfill({ json: { valid: true } }));
  await page.route(endpoint + '-text', route => route.fulfill({ body: 'plain text' }));
  await page.goto(http);
  const url = page.getByPlaceholder('https://api.example.com/data');
  await url.fill(endpoint);
  await button(page, '发送请求').click();
  const select = editor(page, '用其他工具打开');
  await expect(select).toBeVisible();
  await url.fill(endpoint + '-text');
  await expect(select).toHaveCount(0);
  await button(page, '发送请求').click();
  await expect(page.locator('main textarea[readonly]').first()).toHaveValue(/plain text/);
  await expect(select).toHaveCount(0);
});
