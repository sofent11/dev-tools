import { describe, expect, it } from 'vitest';
import { DraftCache } from '../shared/useDraftState';

describe('session draft limits', () => {
  it('invalidates the old draft before rejecting an oversized or unserializable replacement', () => {
    const cache = new DraftCache(8, 12, 2);
    expect(cache.remember('a', 'old')).toBe(true);
    expect(cache.remember('a', '中文值')).toBe(false);
    expect(cache.get('a')).toBeUndefined();
    expect(cache.remember('a', '中文')).toBe(true); // 6 UTF-8 bytes plus the quotes
    expect(cache.remember('a', 1n)).toBe(false);
    expect(cache.get('a')).toBeUndefined();
  });

  it('evicts in last-edited order and accounts for size changes exactly', () => {
    const cache = new DraftCache(10, 12, 2);
    cache.remember('a', '1234');
    cache.remember('b', '1234');
    cache.remember('a', '12');
    cache.remember('c', '123456');
    expect(cache.get('b')).toBeUndefined();
    expect(cache.get('a')).toBe('12');
    cache.remember('a', '12345');
    expect(cache.get('c')).toBeUndefined();
    expect(cache.get('a')).toBe('12345');
  });
});
