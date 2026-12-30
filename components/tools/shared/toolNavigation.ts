import { createContext, useContext, type ReactNode } from 'react';
import { resolveToolRoute, TOOLS } from '../registry';
import catalog from '../../../src/tool-catalog.json';
import { Category } from '../../../types';
import { resolveMode } from '../navigation/toolModes';

const TOOL_ROUTE_PREFIX = 'tools';

const getBasePath = () => {
  const base = import.meta.env.BASE_URL || '/';
  if (base === '/') return '';

  const withoutTrailingSlash = base.endsWith('/') ? base.slice(0, -1) : base;
  return withoutTrailingSlash.startsWith('/') ? withoutTrailingSlash : `/${withoutTrailingSlash}`;
};

const getAppPathname = () => {
  const basePath = getBasePath();
  const pathname = window.location.pathname;

  if (basePath && pathname.startsWith(basePath)) {
    return pathname.slice(basePath.length) || '/';
  }

  return pathname || '/';
};

export const getToolPath = (studioId: string) => getBasePath() + '/' + TOOL_ROUTE_PREFIX + '/' + encodeURIComponent(studioId);

export type ToolPage = typeof catalog[number];
export type DirectoryView = 'all' | 'favorites' | 'recent' | Category;
export type LocationState = ActivePage | { view: DirectoryView };

const categories = Object.entries(Category);

export function directoryPath(view: DirectoryView = 'all') {
  const root = getBasePath() + '/';
  if (view === 'all') return root;
  const id = categories.find(([, name]) => name === view)?.[0].toLowerCase();
  return root + (id ? '?category=' + id : '?view=' + view);
}

export function readLocation(): LocationState {
  const { hash, searchParams } = new URL(window.location.href);
  // The root used to accept ?tab= and #tool links. Never turn those into a
  // directory visit or push the previous default tool into a new user's history.
  if (getAppPathname() === '/' && !hash && !searchParams.has('tab')) {
    const view = searchParams.get('view');
    const category = categories.find(([key]) => key.toLowerCase() === searchParams.get('category'));
    return { view: view === 'favorites' || view === 'recent' ? view : category?.[1] ?? 'all' };
  }
  const page = readToolPage();
  return { page, mode: resolveMode(page.id, searchParams.get('panel')) };
}

export function resolvePage(studioId: string, ...candidates: (string | undefined | null)[]): ToolPage {
  const pages = catalog.filter(page => page.studioId === studioId);
  for (const id of candidates) {
    const page = pages.find(page => page.id === id);
    if (page) return page;
  }
  const fallback = pages.find(page => page.isDefault);
  if (!fallback) throw new Error('Missing default tool for ' + studioId);
  return fallback;
}

function decode(segment: string) {
  try { return decodeURIComponent(segment); } catch { return segment; }
}

// Only the application owns history. A studio being unmounted must never
// normalize another studio's history entry to its own default tab.
export function readToolPage(): ToolPage {
  const url = new URL(window.location.href);
  const segments = getAppPathname().split('/').filter(Boolean).map(decode);
  const candidate = segments[0] === TOOL_ROUTE_PREFIX ? segments[1] : segments[0];
  const mapping = resolveToolRoute(candidate);
  const page = resolvePage(mapping?.studioId || TOOLS[0].id, mapping?.subToolId, decode(url.hash.slice(1)), url.searchParams.get('tab'));
  if (mapping && candidate !== mapping.studioId) url.pathname = getToolPath(page.studioId);
  url.searchParams.delete('tab');
  url.hash = page.id;
  if (url.href !== window.location.href) window.history.replaceState(null, '', url);
  return page;
}

export interface JsonTransfer {
  text: string;
  source: 'http' | 'json';
  version: number;
  sensitive: boolean;
  side?: 'left' | 'right';
}

export interface ActivePage {
  page: ToolPage;
  incoming?: JsonTransfer;
  mode?: string;
}

export type NavigationOptions = Omit<ActivePage, 'page'>;

interface ToolNavigation extends ActivePage {
  favorite: ReactNode;
  navigate: (studioId: string, tabId?: string, options?: NavigationOptions) => void;
  dismiss: () => void;
}

export const ToolNavigationContext = createContext<ToolNavigation | null>(null);
export function useToolNavigation() {
  const navigation = useContext(ToolNavigationContext);
  if (!navigation) throw new Error('Tool navigation is unavailable');
  return navigation;
}

export function useToolMode<T extends string>(initial: T) {
  const { page, mode, navigate } = useToolNavigation();
  const select = (next: T) => {
    if (next !== (mode ?? initial)) navigate(page.studioId, page.id, { mode: next });
  };
  return [mode ?? initial, select] as const;
}
