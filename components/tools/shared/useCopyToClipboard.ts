import { notifyToast } from './notifyToast';
import { useCallback, useLayoutEffect, useRef, useState } from 'react';

export const useCopyToClipboard = (source?: string) => {
  const [copiedText, setCopiedText] = useState<string>();
  const version = useRef(0);
  const timer = useRef<number | undefined>(undefined);

  useLayoutEffect(() => () => {
    version.current++;
    window.clearTimeout(timer.current);
  }, []);

  const copy = useCallback(async (text: string) => {
    if (!text) return;
    const request = ++version.current;
    window.clearTimeout(timer.current);
    setCopiedText(undefined);
    try {
      await navigator.clipboard.writeText(text);
      if (request !== version.current) return;
      setCopiedText(text);
      timer.current = window.setTimeout(() => setCopiedText(undefined), 1800);
    } catch (error) {
      if (request !== version.current) return;
      notifyToast({ title: '复制失败', description: (error as Error).message, tone: 'error' });
    }
  }, []);

  return { copied: copiedText !== undefined && (source === undefined || copiedText === source), copy };
};
