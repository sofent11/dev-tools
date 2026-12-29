import { describe, expect, it } from 'vitest';
import { applyPatch, type Operation } from 'fast-json-patch';
import { buildDiff, generateJsonPatch, toJsonPointer, type JsonValue } from '../data/jsonDiffCore';

function checkReplay(source: JsonValue, target: JsonValue) {
  const patch = JSON.parse(JSON.stringify(generateJsonPatch(buildDiff(source, target)))) as Operation[];
  // Validate every operation against the intermediate document, including array bounds.
  expect(applyPatch(source, patch, true, false).newDocument).toEqual(target);
}

describe('JSON diff path handling', () => {
  it('replays all 78 array truncations including double-digit indices', () => {
    for (let size = 1; size <= 12; size++) {
      const source = Array.from({ length: size }, (_, index) => index);
      for (let length = 0; length < size; length++) checkReplay(source, source.slice(0, length));
    }
  });

  it('replays nested removals, additions, escaped keys, and root replacements', () => {
    const source = { '01': [[1, 2, 3], 4, 5], 'x/y~': { '1': [0, 1, 2] }, '': true };
    const target = { '01': [[false]], 'x/y~': { '1': [], '0': null }, '': false };
    checkReplay(source, target);
    checkReplay(target, source);
    checkReplay(false, null);
    checkReplay(null, ['ok']);
  });

  it('escapes JSON Pointer segments for special object keys', () => {
    expect(toJsonPointer(['a.b', 'x/y', 'tilde~key', 0])).toBe('/a.b/x~1y/tilde~0key/0');
  });

  it('generates valid patch paths for keys with dots, brackets, slash, and tilde', () => {
    const diff = buildDiff(
      { 'a.b': { 'x/y': 1 }, list: ['a', 'b'], 'tilde~key': true },
      { 'a.b': { 'x/y': 2 }, list: ['a'], 'tilde~key': false },
    );

    expect(generateJsonPatch(diff)).toEqual([
      { op: 'remove', path: '/list/1' },
      { op: 'replace', path: '/a.b/x~1y', value: 2 },
      { op: 'replace', path: '/tilde~0key', value: false },
    ]);
  });
});
