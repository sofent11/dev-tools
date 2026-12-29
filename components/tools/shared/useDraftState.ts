import { useLayoutEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { notifyToast } from './notifyToast';

// Only JSON-serializable tool inputs belong here, never files or worker handles.
export class DraftCache {
  private drafts = new Map<string, { value: unknown; bytes: number }>();
  private totalBytes = 0;

  constructor(private itemLimit = 1_000_000, private totalLimit = 8_000_000, private maxItems = 300) {}

  get(key: string) {
    return this.drafts.get(key)?.value;
  }

  private remove(key: string) {
    this.totalBytes -= this.drafts.get(key)?.bytes ?? 0;
    this.drafts.delete(key);
  }

  remember(key: string, value: unknown): boolean {
    // Invalidate the previous revision even if this revision cannot fit.
    this.remove(key);
    let serialized: string;
    try { serialized = JSON.stringify(value); } catch { return false; }
    if (!serialized || serialized.length > this.itemLimit) return false;
    const bytes = new TextEncoder().encode(serialized).byteLength;
    if (bytes > this.itemLimit || bytes > this.totalLimit) return false;
    this.drafts.set(key, { value, bytes });
    this.totalBytes += bytes;
    while (this.totalBytes > this.totalLimit || this.drafts.size > this.maxItems) {
      const oldest = this.drafts.keys().next().value;
      if (oldest === undefined) break;
      this.remove(oldest);
    }
    return true;
  }
}

const drafts = new DraftCache();

export function useDraftState<T>(key: string, initial: T | (() => T)): [T, Dispatch<SetStateAction<T>>] {
  const [value, setValue] = useState<T>(() => {
    const saved = drafts.get(key);
    if (saved !== undefined) return saved as T;
    return typeof initial === 'function' ? (initial as () => T)() : initial;
  });
  const previous = useRef(value);
  const warned = useRef(false);
  useLayoutEffect(() => {
    if (Object.is(previous.current, value)) return;
    previous.current = value;
    const saved = drafts.remember(key, value);
    if (!saved && !warned.current) {
      notifyToast({ title: '内容超过单项草稿上限，切换工具后不会保留。', tone: 'info' });
    }
    warned.current = !saved;
  }, [key, value]);
  return [value, setValue];
}
