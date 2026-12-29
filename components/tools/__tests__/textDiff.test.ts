import { describe, expect, it } from 'vitest';
import { compareText, type TextDiff } from '../text/textDiff';

function replay(result: TextDiff, side: 'left' | 'right') {
  let number = 0;
  return result.rows.flatMap(row => {
    const cell = row[side];
    if (!cell) return [];
    expect(cell.lineNum).toBe(++number);
    if (cell.tokens) expect(cell.tokens.map(token => token.value).join('')).toBe(cell.value);
    return [cell.value];
  }).join('\n');
}

describe('bounded text comparison', () => {
  it('compares a small edit inside 4,000 otherwise identical lines', () => {
    const lines = Array.from({ length: 4000 }, (_, i) => 'line ' + i);
    const before = lines.join('\n');
    lines[2000] += '!';
    const result = compareText(before, lines.join('\n'));
    expect(result).toMatchObject({ coarse: false, additions: 1, deletions: 1, leftCount: 4000 });
    expect(result.rows[2000].right?.tokens?.at(-1)).toEqual({ type: 'added', value: '!' });
    expect(result.rows[3999].right?.lineNum).toBe(4000);
  });

  it('reconstructs both sides including blanks, repeated lines and unpaired additions', () => {
    const texts = ['', 'a', 'a\nb\n', 'a\n\nb', '\n', 'b\na\nb', 'a\na\na', '中 👋🏼', '中 👋🏻'];
    for (const a of texts) for (const b of texts) {
      const result = compareText(a, b);
      expect(replay(result, 'left')).toBe(a);
      expect(replay(result, 'right')).toBe(b);
      expect(result.rightCount - result.leftCount).toBe(result.additions - result.deletions);
    }
  });

  it('retains both sides in coarse mode and distinguishes it from equality or an input error', () => {
    const a = 'prefix\n' + 'a\n'.repeat(1600) + 'suffix';
    const b = 'prefix\n' + 'b\n'.repeat(1600) + 'suffix';
    const result = compareText(a, b);
    expect(result).toMatchObject({ coarse: true, additions: 1600, deletions: 1600 });
    expect(replay(result, 'left')).toBe(a);
    expect(replay(result, 'right')).toBe(b);
    expect(() => compareText('\n'.repeat(20_000), '')).toThrow('20,000');
    expect(() => compareText('字'.repeat(333_334), '')).toThrow('1 MB');
  });

  it('limits inline work independently from line alignment and keeps full line values', () => {
    const a = 'a '.repeat(5000), b = 'b '.repeat(5000);
    const result = compareText(a, b);
    expect(result).toMatchObject({ coarse: false, limitedHighlights: true });
    expect(replay(result, 'left')).toBe(a);
    expect(replay(result, 'right')).toBe(b);
    const limited = compareText(('字'.repeat(250) + '\n').repeat(100), ('甲'.repeat(250) + '\n').repeat(100));
    expect(limited.limitedHighlights).toBe(true);
    expect(limited.rows[0].left?.tokens).toBeDefined();
    expect(limited.rows[99].left?.tokens).toBeUndefined();
  });
});
