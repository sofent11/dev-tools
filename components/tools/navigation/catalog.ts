import type { MouseEvent } from 'react';
import { Category } from '../../../types';
import { getToolPath, type ToolPage, type DirectoryView } from '../shared/toolNavigation';
import { buildIndex } from './toolSearch';

export const index = buildIndex();
export const keyOf = (page: ToolPage) => page.studioId + '#' + page.id;
export const hrefOf = (page: ToolPage, mode?: string) =>
  getToolPath(page.studioId) + (mode ? '?panel=' + encodeURIComponent(mode) : '') + '#' + page.id;
export const byKey = new Map(index.map(entry => [keyOf(entry.page), entry]));
// Lead with requests in Network and time utilities in System. Preserve studio
// order within each block and keep each tool in exactly one category.
const directoryOrder = (page: ToolPage) => {
  if (page.studioId === 'network-diagnostics-studio' || page.studioId === 'time-ops-studio') return -1;
  return page.id === 'arithmancy' ? 1 : 0;
};
export const groups = Object.values(Category).map(category => ({
  category,
  pages: index.filter(entry => entry.studio.category === category).map(entry => entry.page)
    .sort((a, b) => directoryOrder(a) - directoryOrder(b)),
}));
export const studioOf = (page: ToolPage) => byKey.get(keyOf(page))!.studio;

const shortcuts = ['json', 'unix-time-studio', 'base64', 'regex', 'http', 'uuid'];
export const commonTools = shortcuts.map(id => index.find(item => item.page.id === id)?.page)
  .filter((page): page is ToolPage => !!page);

export function follow(event: MouseEvent<HTMLAnchorElement>, open: () => void) {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  open();
}

export interface CatalogActions {
  favorites: ToolPage[];
  recent: ToolPage[];
  toggleFavorite: (page: ToolPage) => void;
  clearRecent: () => void;
  openTool: (page: ToolPage, mode?: string) => void;
  openView: (view: DirectoryView) => void;
}
