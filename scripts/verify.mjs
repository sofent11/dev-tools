import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const checks = [
  'typecheck', 'lint', 'check:i18n', 'check:routes', 'check:catalog', 'check:modules', 'check:docs',
  'assets:check', 'test:unit', 'audit:prod', 'build', 'check:bundle', 'test:e2e',
];

export function verify(run) {
  const results = new Map();
  for (const check of checks) {
    // Never run a budget check or launch Playwright against an older dist.
    if ((check === 'check:bundle' || check === 'test:e2e') && results.get('build') !== 'passed') {
      results.set(check, 'blocked by build');
      continue;
    }
    results.set(check, run(check) === 0 ? 'passed' : 'failed');
  }
  return { results, ok: [...results.values()].every(status => status === 'passed') };
}

if (resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const npm = process.env.npm_execpath;
  if (!npm) throw new Error('Run this script with npm run verify');
  const { results, ok } = verify(check => {
    if (process.env.GITHUB_ACTIONS) console.log('::group::' + check);
    const child = spawnSync(process.execPath, [npm, 'run', check], { stdio: 'inherit' });
    if (child.error) console.error(child.error);
    if (process.env.GITHUB_ACTIONS) console.log('::endgroup::');
    if (child.signal === 'SIGINT' || child.signal === 'SIGTERM') process.kill(process.pid, child.signal);
    return child.status;
  });

  console.log('\nRelease checks');
  for (const [name, status] of results) console.log('  ' + name.padEnd(18) + status);
  if (!ok) process.exitCode = 1;
}
