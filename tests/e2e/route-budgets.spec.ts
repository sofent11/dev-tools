import { gzipSync } from 'node:zlib';
import { expect, test, type Response } from '@playwright/test';

// Count each production JS resource once, including the shell and modulepreloads.
// A shell-only budget cannot catch loading unrelated parsers via shared chunks.
for (const [studio, tab, parser, budget] of [
  ['data-format', 'json', '', 225_000],
  ['data-format', 'json-diff', '', 225_000],
  ['encoding-binary', 'hex-viewer', '', 225_000],
  ['sql-database', 'sql-format', 'sql', 300_000],
  ['data-format', 'csv', 'csv', 235_000],
  ['data-format', 'yaml', 'yaml', 240_000],
  ['data-format', 'xml', 'xml', 250_000],
] as const) {
  test(tab + ' only loads its own parsers and stays within its first-open budget', async ({ page }) => {
    const scripts = new Map<string, Response>();
    page.on('response', response => {
      const path = new URL(response.url()).pathname;
      if (path.endsWith('.js')) scripts.set(path, response);
    });
    await page.goto('/tools/' + studio + '-studio#' + tab);
    await page.locator(tab === 'hex-viewer' ? 'main input[type=file]' : 'main textarea').first().waitFor({ state: 'attached' });
    const resources = [...scripts];
    const parsers = resources.flatMap(([path]) => path.match(/\/vendor-(sql|csv|yaml|xml)-/)?.[1] || []);
    expect(parsers).toEqual(parser ? [parser] : []);
    const sizes = await Promise.all(resources.map(async ([, response]) => gzipSync(await response.body()).length));
    const total = sizes.reduce((sum, size) => sum + size, 0);
    expect(total).toBeGreaterThan(0);
    expect(total, resources.map(([path]) => path).join('\n')).toBeLessThanOrEqual(budget);
  });
}
