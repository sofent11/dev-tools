import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import {
  ArrowLeft, Box, Braces, Check, Clock3, GalleryVerticalEnd, Grid2X2, History, Images, LayoutList,
  Network, Paintbrush, PanelLeftClose, PanelLeftOpen, ShieldCheck, Star, TextCursorInput, Trash2, X,
} from 'lucide-react';
import { Category } from '../../../types';
import { toolIcons } from '../../../src/tool-icons';
import { useI18n } from '../../../src/i18n';
import { directoryPath, type DirectoryView, type ToolPage } from '../shared/toolNavigation';
import { readPreference, writePreference } from '../shared/browserStorage';
import { commonTools, follow, groups, hrefOf, index, keyOf, studioOf, type CatalogActions } from './catalog';

const categoryIcons = {
  [Category.DATA]: Braces, [Category.TEXT_MARKUP]: TextCursorInput, [Category.NETWORK]: Network,
  [Category.FRONTEND]: Paintbrush, [Category.FILE_MEDIA]: Images, [Category.SECURITY]: ShieldCheck,
  [Category.SYSTEM]: Clock3, [Category.CAD]: Box,
};
const sections = {
  all: { name: '全部工具', icon: Grid2X2 },
  favorites: { name: '我的收藏', icon: Star },
  recent: { name: '最近使用', icon: History },
};
const collection = (view: DirectoryView, actions: CatalogActions) =>
  view === 'favorites' ? actions.favorites : view === 'recent' ? actions.recent :
    groups.find(group => group.category === view)?.pages ?? [];

// Keep the same visual and tab order. Pair longer and shorter groups to keep
// the compact four-column view within a laptop screen.
const displayOrder = [
  Category.DATA, Category.FILE_MEDIA, Category.TEXT_MARKUP, Category.CAD,
  Category.NETWORK, Category.FRONTEND, Category.SYSTEM, Category.SECURITY,
];
const ordered = [...groups].sort((a, b) => displayOrder.indexOf(a.category) - displayOrder.indexOf(b.category));
const columns = Array.from({ length: Math.ceil(ordered.length / 2) }, (_, i) => ordered.slice(i * 2, i * 2 + 2));
const colorIndex = (category: Category) => groups.findIndex(group => group.category === category);

interface NavProps {
  actions: CatalogActions;
  view?: DirectoryView;
  page?: ToolPage;
  compact: boolean;
  toggleCompact: () => void;
  onClose: () => void;
}

function CategoryLinks({ actions, view, page }: Pick<NavProps, 'actions' | 'view' | 'page'>) {
  const { t } = useI18n();
  const id = useId();
  const panel = useRef<HTMLDivElement>(null);
  const delay = useRef<number | undefined>(undefined);
  const [preview, setPreview] = useState<{
    group: typeof groups[number];
    anchor: HTMLAnchorElement;
    keyboard: boolean;
  } | null>(null);
  const cancel = useCallback(() => window.clearTimeout(delay.current), []);
  const close = useCallback(() => { cancel(); setPreview(null); }, [cancel]);
  const leave = () => {
    cancel();
    if (!panel.current?.contains(document.activeElement)) delay.current = window.setTimeout(close, 180);
  };

  useLayoutEffect(() => {
    if (!preview || !panel.current) return;
    const anchor = preview.anchor.getBoundingClientRect();
    const top = Math.min(anchor.top - 48, window.innerHeight - panel.current.offsetHeight - 12);
    panel.current.style.top = Math.max(12, top) + 'px';
    if (preview.keyboard) panel.current.querySelector('a')?.focus({ preventScroll: true });
  }, [preview]);

  useEffect(() => {
    if (!preview) return;
    const onEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.isComposing) {
        if (panel.current?.contains(document.activeElement)) preview.anchor.focus({ preventScroll: true });
        close();
      }
    };
    const outside = (event: Event) => {
      if (!panel.current?.contains(event.target as Node) && !preview.anchor.contains(event.target as Node)) close();
    };
    window.addEventListener('pointerdown', outside);
    window.addEventListener('focusin', outside);
    window.addEventListener('keydown', onEscape);
    window.addEventListener('resize', close);
    return () => {
      window.removeEventListener('pointerdown', outside);
      window.removeEventListener('focusin', outside);
      window.removeEventListener('keydown', onEscape);
      window.removeEventListener('resize', close);
    };
  }, [preview, close]);

  useEffect(() => cancel, [cancel]);

  return <>
    <div className="rail-links">
      <h2>{t('工具分类')}</h2>
      {groups.map(group => {
        const { category, pages } = group;
        const Icon = categoryIcons[category];
        return <a href={directoryPath(category)} key={category} title={t(category)} aria-label={t(category)}
          aria-current={view === category ? 'page' : undefined}
          aria-keyshortcuts={page ? 'ArrowRight' : undefined}
          aria-expanded={page ? preview?.group === group : undefined}
          aria-controls={preview?.group === group ? id : undefined}
          data-related={page && studioOf(page).category === category || undefined}
          onPointerEnter={event => {
            if (!page || event.pointerType !== 'mouse' || !window.matchMedia('(min-width: 768px) and (hover: hover)').matches) return;
            cancel();
            const anchor = event.currentTarget;
            delay.current = window.setTimeout(() => {
              if (!anchor.closest('[inert]')) setPreview({ group, anchor, keyboard: false });
            }, 220);
          }}
          onPointerLeave={leave}
          onKeyDown={event => {
            if (page && event.key === 'ArrowRight' && !event.altKey && !event.metaKey && !event.ctrlKey && window.matchMedia('(min-width: 768px)').matches) {
              event.preventDefault();
              cancel();
              setPreview({ group, anchor: event.currentTarget, keyboard: true });
            }
          }}
          onClick={event => follow(event, () => { close(); actions.openView(category); })}>
          <Icon size={17} /><span>{t(category)}</span><small aria-hidden="true" data-count={pages.length} />
        </a>;
      })}
    </div>
    {preview && <div id={id} ref={panel} className="category-preview" role="region" aria-label={t(preview.group.category)}
      onPointerEnter={cancel} onPointerLeave={leave}
      onKeyDown={event => {
        if (event.altKey || event.metaKey || event.ctrlKey) return;
        if (event.key === 'ArrowLeft') {
          event.preventDefault();
          preview.anchor.focus({ preventScroll: true });
          close();
        } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
          event.preventDefault();
          const links = Array.from(event.currentTarget.querySelectorAll('a'));
          const delta = event.key === 'ArrowUp' ? -1 : 1;
          links[(links.indexOf(event.target as HTMLAnchorElement) + delta + links.length) % links.length]?.focus();
        }
      }}>
      <h2>{t(preview.group.category)}<span>{preview.group.pages.length}</span></h2>
      <div className="category-options">
        {preview.group.pages.map(item => {
          const Icon = toolIcons[keyOf(item)];
          return <a key={keyOf(item)} href={hrefOf(item)} title={t(item.description)} data-active={page === item || undefined}
            onClick={event => follow(event, () => { close(); actions.openTool(item); })}>
            <Icon size={16} />{t(item.name)}{page === item && <Check size={14} aria-label={t('当前工具')} />}
          </a>;
        })}
      </div>
    </div>}
  </>;
}

export function CatalogSidebar({ actions, view, page, compact, toggleCompact, onClose }: NavProps) {
  const { t } = useI18n();
  const shortcuts = [...new Set([...actions.favorites, ...commonTools])].slice(0, 6);
  const Collapse = compact ? PanelLeftOpen : PanelLeftClose;
  return <>
    <div className="rail-brand">
      <a className="brand-home" href={directoryPath()} onClick={event => follow(event, () => actions.openView('all'))} aria-label={'Toolbox. · ' + t('程序员百宝箱')}>
        <span className="brand-symbol" aria-hidden="true"><i /><i /><i /><i /></span>
        <span className="brand-wordmark" data-i18n-skip>Toolbox<span>.</span></span>
      </a>
      <button className="rail-collapse" type="button" onClick={toggleCompact}
        aria-label={t(compact ? '展开侧栏' : '收起侧栏')} title={t(compact ? '展开侧栏' : '收起侧栏')}>
        <Collapse size={17} />
      </button>
      <button className="sidebar-close" type="button" onClick={onClose} aria-label={t('关闭工具目录')}><X size={18} /></button>
    </div>
    <nav className="rail-sections" aria-label={t('工具目录')}>
      <div className="rail-links">
        {(['all', 'favorites', 'recent'] as const).map(key => {
          const { name, icon: Icon } = sections[key];
          const count = key === 'all' ? index.length : actions[key].length;
          return <a key={key} href={directoryPath(key)} aria-current={view === key ? 'page' : undefined}
            title={t(name)} aria-label={t(name)} onClick={event => follow(event, () => actions.openView(key))}>
            <Icon size={17} />
            <span>{t(name)}</span><small aria-hidden="true" data-count={count} />
          </a>;
        })}
      </div>
      <CategoryLinks key={page?.id} view={view} page={page} actions={actions} />
      <div className="rail-links rail-shortcuts">
        <h2>{t(actions.favorites.length ? '快捷访问' : '常用工具')}</h2>
        {shortcuts.map(item => {
          const Icon = toolIcons[keyOf(item)];
          return <a key={keyOf(item)} href={hrefOf(item)} title={t(item.name)} data-active={page === item || undefined}
            onClick={event => follow(event, () => actions.openTool(item))}>
            <Icon size={16} /><span>{t(item.name)}</span>
            {actions.favorites.includes(item) && <Star className="rail-star" size={12} fill="currentColor" aria-hidden="true" />}
          </a>;
        })}
      </div>
    </nav>
  </>;
}

export function FavoriteButton({ page, actions }: {page: ToolPage; actions: CatalogActions}) {
  const { t } = useI18n();
  const saved = actions.favorites.includes(page);
  const label = t(saved ? '取消收藏' : '收藏') + ' ' + t(page.name);
  return <button type="button" className="favorite-action" aria-label={label} aria-pressed={saved} title={label}
    onClick={() => actions.toggleFavorite(page)}>
    <Star size={15} fill={saved ? 'currentColor' : 'none'} />
  </button>;
}

function ToolRow({ page, actions, detailed }: {page: ToolPage; actions: CatalogActions; detailed: boolean}) {
  const { t } = useI18n();
  const Icon = toolIcons[keyOf(page)];
  return <li className="directory-row" data-group={colorIndex(studioOf(page).category)}>
    <a className="directory-link" href={hrefOf(page)}
      title={t(page.name) + ' · ' + t(page.description)} onClick={event => follow(event, () => actions.openTool(page))}>
      <Icon size={16} />
      <span>
        <strong>{t(page.name)}</strong>
        {detailed && <small>{t(page.description)}</small>}
      </span>
    </a>
    <FavoriteButton page={page} actions={actions} />
  </li>;
}

export function ToolDirectory({ view, actions, positions }: {
  view: DirectoryView;
  actions: CatalogActions;
  positions: React.RefObject<Map<string, number>>;
}) {
  const { t } = useI18n();
  const [showDetails, setShowDetails] = useState(() => readPreference('devtoolbox:tool-details') === 'yes');
  const all = view === 'all';
  const detailed = !all || showDetails;
  const scroll = useRef<HTMLDivElement>(null);
  const positionKey = view + String(detailed);
  useLayoutEffect(() => {
    if (scroll.current) scroll.current.scrollTop = positions.current.get(positionKey) ?? 0;
  }, [positionKey, positions]);
  const title = view === 'all' || view === 'favorites' || view === 'recent' ? sections[view].name : view;
  const pages = collection(view, actions);
  const list = (tools: ToolPage[]) => <ul className="directory-list">
    {tools.map(page => <ToolRow key={keyOf(page)} page={page} actions={actions} detailed={detailed} />)}
  </ul>;
  const back = <a href={directoryPath()} onClick={event => follow(event, () => actions.openView('all'))}
    className="directory-back"><ArrowLeft size={15} />{t('全部工具')}</a>;
  return <div className="tool-directory" data-detailed={detailed} data-view={view} aria-labelledby="directory-title">
    <div className="directory-heading">
      <h1 id="directory-title">{t(title)}<span>{all ? index.length : pages.length}</span></h1>
      {all ? <div className="density-switch" role="group" aria-label={t('目录视图')}>
        {[false, true].map(detail => {
          const Icon = detail ? LayoutList : GalleryVerticalEnd;
          return <button key={String(detail)} aria-pressed={detail === showDetails} onClick={() => {
            setShowDetails(detail);
            writePreference('devtoolbox:tool-details', detail ? 'yes' : null);
          }}><Icon size={15} />{t(detail ? '详细' : '紧凑')}</button>;
        })}
      </div> : <div className="directory-options">
        {view === 'recent' && pages.length > 0 &&
          <button className="directory-back" onClick={actions.clearRecent}><Trash2 size={14} />{t('清空最近使用')}</button>}
        {back}
      </div>}
    </div>
    <div className="directory-scroll" key={positionKey} ref={scroll}
      onScroll={event => positions.current.set(positionKey, event.currentTarget.scrollTop)}>
      {all ? <div className="directory-groups">
        {columns.map(column => <div key={column[0].category} className="directory-column">
          {column.map(({ category, pages }) => {
            const Icon = categoryIcons[category];
            return <section key={category} className="directory-group" data-group={colorIndex(category)}>
              <h2>
                <a href={directoryPath(category)} onClick={event => follow(event, () => actions.openView(category))}>
                  <Icon size={17} />{t(category)}<span>{pages.length}</span>
                </a>
              </h2>
              {list(pages)}
            </section>;
          })}
        </div>)}
      </div> : pages.length ? list(pages) : <section className="directory-empty">
        {view === 'favorites' ? <Star size={28} /> : <History size={28} />}
        <h2>{t(view === 'favorites' ? '还没有收藏的工具' : '还没有使用记录')}</h2>
        <p>{t(view === 'favorites' ? '点击工具旁的星标，就能在这里和侧栏快速找到它。' : '在这个标签页中打开的工具将显示在这里。')}</p>
        {back}
      </section>}
    </div>
  </div>;
}
