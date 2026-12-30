import { useCallback, useEffect, useState } from 'react';
import { byKey, keyOf } from './catalog';
import type { ToolPage } from '../shared/toolNavigation';
import { notifyToast } from '../shared/notifyToast';

const FAVORITES = 'devtoolbox:favorite-tools';
const RECENT = 'devtoolbox:recent-tools';
const RECENT_LIMIT = 12;

function read(key: string) {
  try {
    const storage = key === FAVORITES ? localStorage : sessionStorage;
    const value: unknown = JSON.parse(storage.getItem(key) || '[]');
    if (!Array.isArray(value)) return [];
    return [...new Set(value)].flatMap(id => typeof id === 'string' ? byKey.get(id)?.page ?? [] : []);
  } catch { return []; }
}

function withVisit(pages: ToolPage[], page: ToolPage) {
  if (pages[0] === page) return pages;
  return [page, ...pages.filter(item => item !== page)].slice(0, RECENT_LIMIT);
}

export function useToolLists(initialTool?: ToolPage) {
  const [favorites, setFavorites] = useState(() => read(FAVORITES));
  const [recent, setRecent] = useState(() => {
    const list = read(RECENT).slice(0, RECENT_LIMIT);
    return initialTool ? withVisit(list, initialTool) : list;
  });
  const visit = useCallback((page: ToolPage) => setRecent(list => withVisit(list, page)), []);
  useEffect(() => {
    const sync = (event: StorageEvent) => {
      if (event.key === FAVORITES || event.key === null) setFavorites(read(FAVORITES));
    };
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, []);
  useEffect(() => {
    // Store only registered keys, never the actual URL, input, file or search.
    try {
      if (recent.length) sessionStorage.setItem(RECENT, JSON.stringify(recent.map(keyOf)));
      else sessionStorage.removeItem(RECENT);
    } catch { /* The tab can still use its in-memory list. */ }
  }, [recent]);
  const toggleFavorite = (page: ToolPage) => {
    const next = favorites.includes(page) ? favorites.filter(item => item !== page) : [page, ...favorites];
    setFavorites(next);
    try { localStorage.setItem(FAVORITES, JSON.stringify(next.map(keyOf))); }
    catch { notifyToast({ title: '浏览器存储不可用，收藏仅在本次打开期间有效。', tone: 'info' }); }
  };
  return { favorites, recent, visit, toggleFavorite, clearRecent: () => setRecent([]) };
}
