import { expect, test, type Page } from '@playwright/test';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const changeTool = async (page: Page, name: string) => {
  await page.locator('.studio-current').click();
  await page.locator('.studio-catalog-grid').getByRole('button', { name: new RegExp(name) }).click();
};

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('locale', 'zh-CN'));
});

test('an oversized edit warns, evicts its previous draft and remains usable until navigation', async ({ page }) => {
  await page.goto('/tools/data-format-studio#json');
  const input = page.getByLabel('原始 JSON', { exact: true });
  await input.fill('{"v":"old"}');
  const oversized = '{"v":"' + 'x'.repeat(1_000_000) + '"}';
  await input.fill(oversized);
  await expect(page.getByText(/超过单项草稿上限/)).toBeVisible();
  expect((await input.inputValue()).length).toBe(oversized.length);
  await changeTool(page, 'XML 工具');
  await expect(page.getByLabel('XML 输入', { exact: true })).toBeVisible();
  await changeTool(page, 'JSON 格式化');
  await expect(input).toHaveValue('');
  await expect(button(page, '暂存')).toBeDisabled();
});

test('SQLite restores the query as pending without displaying or replaying another SQL statement', async ({ page }) => {
  await page.goto('/tools/sql-database-studio#sqlite-sandbox');
  const input = page.getByLabel('SQL 查询终端');
  const run = button(page, '执行 SQL (Ctrl+Enter)');
  await expect(page.getByRole('cell', { name: 'Alice', exact: true })).toBeVisible();
  await input.fill('SELECT 42 AS answer;');
  await expect(page.locator('tbody')).toHaveCount(0);
  await run.click();
  await expect(page.getByRole('cell', { name: '42' })).toBeVisible();
  await changeTool(page, 'SQL 格式化');
  await changeTool(page, 'SQLite WASM 沙箱');
  await expect(input).toHaveValue('SELECT 42 AS answer;');
  await expect(run).toBeEnabled();
  await expect(page.locator('tbody')).toHaveCount(0);
  await expect(page.getByText('等待 SQL 查询运行...')).toBeVisible();
  await input.fill('DELETE FROM users;');
  await changeTool(page, 'SQL 格式化');
  await changeTool(page, 'SQLite WASM 沙箱');
  await expect(input).toHaveValue('DELETE FROM users;');
  await expect(run).toBeEnabled();
  await input.fill('SELECT count(*) FROM users;');
  await run.click();
  await expect(page.getByRole('cell', { name: '2', exact: true })).toBeVisible();
});

test('multipart HTTP drafts restore the actual method, headers, body and encoding as one request', async ({ page }) => {
  const endpoint = 'http://127.0.0.1:4173/test-response';
  await page.route(endpoint, route => route.fulfill({ json: { status: 'fixture-result' } }));
  await page.goto('/tools/network-diagnostics-studio#http');
  const method = page.locator('main select').filter({ hasText: 'GET' }).first();
  const mode = page.locator('main select').filter({ hasText: 'multipart/form-data' });
  const url = page.getByPlaceholder('https://api.example.com/data');
  await method.selectOption('POST');
  await url.fill(endpoint);
  await mode.selectOption('form-data');
  await page.locator('main textarea').nth(0).fill('{"X-Test":"preserved","Content-Type":"application/json"}');
  await page.locator('main textarea').nth(1).fill('layout=demo');
  await changeTool(page, 'User Agent');
  await changeTool(page, 'HTTP 请求');
  await expect(method).toHaveValue('POST');
  await expect(mode).toHaveValue('form-data');
  await expect(url).toHaveValue(endpoint);
  await expect(page.locator('main textarea').nth(1)).toHaveValue('layout=demo');
  const sent = page.waitForRequest(endpoint);
  await button(page, '发送请求').click();
  const request = await sent;
  expect(request.method()).toBe('POST');
  expect(request.headers()['x-test']).toBe('preserved');
  expect(request.headers()['content-type']).toMatch(/^multipart\/form-data; boundary=/);
  expect(request.postData()).toContain('name="layout"\r\n\r\ndemo');
  const response = page.locator('main textarea[readonly]');
  await expect(response).toHaveValue(/fixture-result/);
  await url.fill(endpoint + '-changed');
  await expect(response).toHaveValue('');
  await expect(button(page, '复制响应')).toBeDisabled();
});

test('editing the data or schema invalidates a successful or pending validation', async ({ page }) => {
  await page.goto('/tools/data-format-studio#json-schema');
  const data = page.getByLabel('JSON 数据', { exact: true });
  const schema = page.getByLabel('Schema 定义', { exact: true });
  const success = page.getByText('支持的规则检查通过。');
  await schema.fill('{"type":"number","minimum":10}');
  await data.fill('20');
  await button(page, '校验数据').click();
  await expect(success).toBeVisible();
  await data.fill('3');
  await expect(success).toHaveCount(0);
  await button(page, '校验数据').click();
  await expect(page.getByRole('alert')).toBeVisible();
  await schema.fill('{"type":"number"}');
  await expect(page.getByRole('alert')).toHaveCount(0);

  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/schema.worker-*.js', async route => { await gate; await route.continue(); });
  const workerStarted = page.waitForRequest('**/schema.worker-*.js');
  await button(page, '校验数据').click();
  await workerStarted;
  await schema.fill('{"type":"string"}');
  release();
  await button(page, '校验数据').click();
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(success).toHaveCount(0);
});

test('a rejected clipboard write cannot report success and invalid URL input clears an old result', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', {
    value: { writeText: async () => { throw new Error('clipboard denied by fixture'); } },
  }));
  await page.goto('/tools/data-format-studio#json');
  await page.getByLabel('原始 JSON', { exact: true }).fill('{"x":1}');
  await button(page, '格式化').click();
  await button(page, '复制结果').click();
  await expect(page.getByText('clipboard denied by fixture')).toBeVisible();
  await expect(button(page, '已复制')).toHaveCount(0);

  await page.goto('/tools/encoding-binary-studio#url');
  await button(page, '解码').click();
  const input = page.getByLabel('URL 编码输入', { exact: true });
  const output = page.getByLabel('解码文本', { exact: true });
  await input.fill('a%20b');
  await button(page, '开始解码').click();
  await expect(output).toHaveValue('a b');
  await input.fill('100%');
  await button(page, '开始解码').click();
  await expect(output).toHaveValue('');
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(button(page, '复制结果')).toBeDisabled();
});

test('HTTP code export preserves raw body tokens and only copies the current valid snippet', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/tools/network-diagnostics-studio#http');
  await page.locator('main select').filter({ hasText: 'GET' }).first().selectOption('POST');
  const body = ' {\n  "id": 9007199254740993, "n": 0.10000000000000001, "v": "数据"\n} ';
  await page.locator('main textarea').nth(1).fill(body);
  await button(page, '导出请求代码').click();
  const snippet = page.locator('main pre').first();
  const copy = button(page, '复制请求代码');
  for (const language of ['FETCH', 'AXIOS', 'PYTHON']) {
    await button(page, language).click();
    const text = (await snippet.textContent())!;
    expect(text).toContain(JSON.stringify(body));
    expect(text).not.toContain('9007199254740992');
    await copy.click();
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(text);
  }
  await page.locator('main select').filter({ hasText: 'multipart/form-data' }).selectOption('form-data');
  await page.locator('main textarea').nth(1).fill('tag=a\ntag=b');
  await expect(snippet).toContainText('files=files');
  await expect(snippet).toContainText('"tag"');
  await expect(snippet).not.toContainText('Content-Type');
  await page.locator('main textarea').first().fill('{');
  await expect(copy).toBeDisabled();
  await expect(snippet).toContainText('请求头 JSON 无效');
});
