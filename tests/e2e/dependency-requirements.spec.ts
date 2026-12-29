import { expect, test, type Page } from '@playwright/test';

const run = async (page: Page, tab: string) => {
  await page.goto('/tools/repo-dependency-studio#' + tab);
  await page.getByRole('button', { name: '分析依赖', exact: true }).click();
  await expect(page.getByText('未解析安装版本', { exact: true }).first()).toBeVisible();
};

test('PyPI keeps incompatible declared constraints and environment markers visible in both views', async ({ page }) => {
  const first = 'demo-child==1.0';
  const second = 'demo-child>=2; python_version >= "3.12"';
  await page.route('https://pypi.org/pypi/**', route => route.fulfill({ json: {
    info: route.request().url().endsWith('/requests/json')
      ? { version: '4.5', requires_dist: [first, second] }
      : { version: '2.0', requires_dist: [] },
  } }));
  await run(page, 'pypi-deps');
  await expect(page.getByText(first, { exact: true })).toBeVisible();
  await expect(page.getByText(second, { exact: true })).toBeVisible();
  await expect(page.getByText('仓库最新 2.0', { exact: true })).toHaveCount(2);
  await page.getByRole('button', { name: '列表', exact: true }).click();
  const row = page.getByRole('row').filter({ hasText: 'demo-child' });
  await expect(row).toHaveCount(1);
  for (const text of [first, second, '未解析安装版本', '仓库最新 2.0']) await expect(row).toContainText(text);
  await page.getByLabel('包名', { exact: true }).fill('other-root');
  await expect(row).toHaveCount(0);
});

test('NuGet keeps framework groups separate and never chooses an exclusive upper bound', async ({ page }) => {
  const requests: string[] = [];
  await page.route('https://**.nuget.org/**', route => {
    const path = new URL(route.request().url()).pathname;
    requests.push(path);
    const root = path.includes('/newtonsoft.json/');
    if (path === '/v3/index.json') return route.fulfill({ json: { resources: [] } });
    if (path === '/query') return route.fulfill({ json: { data: [] } });
    const versions = root ? ['4.5.0'] : ['1.0.0', '2.0.0'];
    if (path.includes('flatcontainer')) return route.fulfill({ json: { versions } });
    const dependencyGroups = root ? [
      { targetFramework: 'net6.0', dependencies: [{ id: 'Child', range: '[1.0.0]' }] },
      { targetFramework: 'net8.0', dependencies: [{ id: 'Child', range: '(,1.0.0)' }] },
    ] : [];
    return route.fulfill({ json: { items: [{ items: versions.map(version => ({ catalogEntry: { version, dependencyGroups } })) }] } });
  });
  await run(page, 'nuget-deps');
  await expect(page.getByText('net6.0 · Child · [1.0.0]')).toBeVisible();
  await expect(page.getByText('net8.0 · Child · (,1.0.0)')).toBeVisible();
  await expect(page.getByText(/仓库最新 2\.0\.0 · 读取的版本 1\.0\.0/)).toHaveCount(1);
  await expect(page.getByText('仓库最新 2.0.0', { exact: true })).toHaveCount(1);
  expect(requests.filter(path => path.endsWith('/child/index.json'))).toHaveLength(2);
});

test('Rust shows the requested range, target and optionality alongside the latest crate', async ({ page }) => {
  await page.route('https://corsproxy.io/**', route => {
    const url = decodeURIComponent(route.request().url());
    if (url.endsWith('/dependencies')) return route.fulfill({ json: { dependencies: [
      { crate_id: 'child', kind: 'normal', req: '^1', optional: true, target: 'cfg(unix)' },
      { crate_id: 'test-only', kind: 'dev', req: '2' },
    ] } });
    return route.fulfill({ json: { crate: { max_version: url.endsWith('/child') ? '2.0.0' : '4.5.0' } } });
  });
  await run(page, 'rust-deps');
  await expect(page.getByText('child · ^1 · cfg(unix) · optional')).toBeVisible();
  await expect(page.getByText('仓库最新 2.0.0', { exact: true })).toBeVisible();
  await expect(page.getByText('test-only')).toHaveCount(0);
});
