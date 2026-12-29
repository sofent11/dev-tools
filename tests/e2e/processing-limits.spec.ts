import { readFile } from 'node:fs/promises';
import JSZip from 'jszip';
import { expect, test, type Locator } from '@playwright/test';

// Dispatch one paste-sized change. Playwright's insertText takes a separate
// browser editing path for every newline, obscuring the time spent in the app.
const paste = (field: Locator, value: string) => field.evaluate((element, text) => {
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
  setter.call(element, text);
  element.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertFromPaste' }));
}, value);

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('locale', 'zh-CN'));
});

test('text diff reports one edit in 4,000 lines and does not claim equality on budget errors', async ({ page }) => {
  await page.goto('/tools/text-markup-studio#diff');
  const left = page.getByLabel('原始文本', { exact: true });
  const right = page.getByLabel('修改后文本', { exact: true });
  const lines = Array.from({ length: 4000 }, (_, index) => 'line ' + index).join('\n');
  await paste(left, lines);
  await paste(right, lines + '!');
  await expect(page.locator('main')).toContainText(/新增\s*1\s*行/);
  await expect(page.locator('main')).toContainText(/删除\s*1\s*行/);
  await expect(page.getByRole('alert')).toHaveCount(0);
  await paste(left, 'a\n'.repeat(1600));
  await paste(right, 'b\n'.repeat(1600));
  await expect(page.getByRole('alert')).toContainText('整段替换');
  await expect(page.getByText(/两份文本内容相同/)).toHaveCount(0);
  await paste(left, '\n'.repeat(20_000));
  await expect(page.getByRole('alert')).toContainText('20,000');
  await expect(page.getByText(/两份文本内容相同/)).toHaveCount(0);
});

test('a pending diff can be cancelled, retried and replaced without stale completion', async ({ page }) => {
  let release!: () => void;
  const hold = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/textDiff.worker-*.js', async route => { await hold; await route.continue(); });
  await page.goto('/tools/text-markup-studio#diff');
  const worker = page.waitForRequest('**/textDiff.worker-*.js');
  const left = page.getByLabel('原始文本', { exact: true });
  await left.fill('old');
  await worker;
  await page.getByRole('button', { name: '取消比较' }).click();
  await expect(page.getByText(/已取消比较/)).toBeVisible();
  await expect(left).toHaveValue('old');
  release();
  await page.getByRole('button', { name: '重新比较' }).click();
  await expect(page.locator('main')).toContainText(/删除\s*1\s*行/);
  await page.getByLabel('修改后文本', { exact: true }).fill('old');
  await expect(page.getByText(/两份文本内容相同/)).toBeVisible();
});

test('Lottie rejects excessive metadata before loading its engine and preserves a usable previous export', async ({ page }) => {
  const fetched: string[] = [];
  page.on('request', request => {
    if (request.url().includes('lottie.min.js')) fetched.push(request.url());
  });
  await page.goto('/tools/image-media-studio#animation-frame');
  const input = page.locator('input[type=file]').first();
  const upload = (op: number, w = 16, h = 12) => input.setInputFiles({
    name: 'frames-' + op + '.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({
      v: '5.10.0', w, h, ip: 0, op, fr: 20, assets: [], layers: [
        { ty: 1, ind: 1, st: 0, ip: 0, op, sw: 16, sh: 12, sc: '#ff0000',
          ks: { o: { k: 100 }, r: { k: 0 }, p: { k: [0, 0, 0] }, a: { k: [0, 0, 0] }, s: { k: [100, 100, 100] } } },
      ],
    })),
  });
  await upload(501);
  await expect(page.getByRole('alert')).toContainText('500 帧');
  await expect(page.getByText(/FRAME 1 \//)).toHaveCount(0);
  expect(fetched).toHaveLength(0);

  await upload(2);
  await expect(page.getByText('FRAME 1 / 2')).toBeVisible();
  expect(fetched.length).toBeGreaterThan(0);
  const preview = page.locator('main canvas:visible').first();
  await expect.poll(() => preview.evaluate(el => {
    const canvas = el as HTMLCanvasElement;
    return [canvas.width, canvas.height, ...canvas.getContext('2d')!.getImageData(4, 4, 1, 1).data];
  })).toEqual([16, 12, 255, 0, 0, 255]);
  await upload(500, 1000, 1000);
  await expect(page.getByRole('alert')).toContainText('累计帧像素');
  await expect(page.getByText('FRAME 1 / 2')).toBeVisible();

  const download = async (name: string) => {
    const pending = page.waitForEvent('download');
    await page.getByRole('button', { name, exact: true }).click();
    return readFile(await (await pending).path(), { encoding: null });
  };
  const png = await download('下载单帧 PNG');
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([16, 12]);
  const zip = await JSZip.loadAsync(await download('打包 ZIP 下载'));
  const entries = Object.values(zip.files);
  expect(entries).toHaveLength(2);
  for (const entry of entries) expect(await entry.async('nodebuffer')).toEqual(png);
});
