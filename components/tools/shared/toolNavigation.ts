import { createContext, useContext } from 'react';
import { resolveToolRoute, TOOLS } from '../registry';
import catalog from '../../../src/tool-catalog.json';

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

type ToolPage = typeof catalog[number];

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
}

interface ToolNavigation extends ActivePage {
  navigate: (studioId: string, tabId?: string, incoming?: JsonTransfer) => void;
  dismiss: () => void;
}

export const ToolNavigationContext = createContext<ToolNavigation | null>(null);
export function useToolNavigation() {
  const navigation = useContext(ToolNavigationContext);
  if (!navigation) throw new Error('Tool navigation is unavailable');
  return navigation;
}
