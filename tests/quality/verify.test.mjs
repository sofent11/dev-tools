// @vitest-environment node
import { expect, it } from 'vitest';
import { verify } from '../../scripts/verify.mjs';

it('requires every release gate including audit, build, budget and browser tests', () => {
  const checks = [
    'typecheck', 'lint', 'check:i18n', 'check:routes', 'check:catalog', 'check:modules', 'check:docs',
    'assets:check', 'test:unit', 'audit:prod', 'build', 'check:bundle', 'test:e2e',
  ];
  const success = verify(() => 0);
  expect(success.ok).toBe(true);
  expect([...success.results.keys()]).toEqual(checks);
  for (const failed of checks) {
    const result = verify(check => check === failed ? 1 : 0);
    expect(result.ok).toBe(false);
    expect(result.results.get(failed)).toBe('failed');
  }
});

it('reports independent failures without stopping at the first failure', () => {
  const { results, ok } = verify(check => ['lint', 'audit:prod', 'test:e2e'].includes(check) ? 1 : 0);
  expect(ok).toBe(false);
  expect(results.get('build')).toBe('passed');
  expect(results.get('check:bundle')).toBe('passed');
  expect([...results.values()].filter(status => status === 'failed')).toHaveLength(3);
});

it('skips only the stale build consumers when the build could not run', () => {
  const calls = [];
  const { results, ok } = verify(check => {
    calls.push(check);
    return check === 'build' ? null : 0;
  });
  expect(ok).toBe(false);
  expect(calls).toHaveLength(11);
  for (const check of ['check:bundle', 'test:e2e']) {
    expect(calls).not.toContain(check);
    expect(results.get(check)).toBe('blocked by build');
  }
});
