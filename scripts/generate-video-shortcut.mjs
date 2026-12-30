import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createVideoShortcut, shortcutFilename, shortcutManifest } from './video-shortcut.mjs';

if (process.platform !== 'darwin') {
  throw new Error('Signing a .shortcut requires macOS with the Shortcuts app.');
}

const root = fileURLToPath(new URL('../', import.meta.url));
const output = join(root, 'public/shortcuts', shortcutFilename);
const manifest = join(root, 'src/video-shortcut.json');
const temp = mkdtempSync(join(root, '.video-shortcut-'));

try {
  const json = join(temp, 'workflow.json');
  const unsigned = join(temp, 'unsigned.shortcut');
  const signed = join(temp, shortcutFilename);
  const metadata = join(temp, 'manifest.json');
  writeFileSync(json, JSON.stringify(createVideoShortcut()));
  execFileSync('plutil', ['-convert', 'binary1', '-o', unsigned, '--', json], { stdio: 'inherit' });
  execFileSync('shortcuts', ['sign', '--mode', 'anyone', '--input', unsigned, '--output', signed], { stdio: 'inherit' });

  const archive = readFileSync(signed);
  if (archive.toString('ascii', 0, 4) !== 'AEA1') throw new Error('Unexpected signed shortcut format');
  writeFileSync(metadata, JSON.stringify(shortcutManifest(archive), null, 2) + '\n');
  chmodSync(signed, 0o644);

  // Keep the last working download in place until signing succeeds.
  mkdirSync(join(root, 'public/shortcuts'), { recursive: true });
  renameSync(signed, output);
  renameSync(metadata, manifest);
  console.log('Generated', output, 'and', manifest);
} finally {
  rmSync(temp, { recursive: true, force: true });
}
