import React, { lazy, Suspense, useCallback, useEffect, useState, useRef, useId, useLayoutEffect } from 'react';
import { LucideIcon, ChevronDown, Search, ArrowLeft, ArrowRight, X } from 'lucide-react';
import { ToolErrorBoundary } from './ToolErrorBoundary';
import { getToolPath, useToolNavigation } from './toolNavigation';
import { follow, hrefOf, index } from '../navigation/catalog';
import { searchTools } from '../navigation/toolSearch';
import { useI18n } from '../../../src/i18n';

type EmptyProps = Record<string, never>;

export type PreloadableToolComponent = React.ComponentType<EmptyProps> & { preload?: () => Promise<void> };

type PreloadableLazyComponent = React.LazyExoticComponent<PreloadableToolComponent> & {
  preload: () => Promise<void>;
};

export const lazyNamed = <T extends Record<string, unknown>, K extends keyof T>(
  loader: () => Promise<T>,
  exportName: K,
) => {
  let loadPromise: Promise<T> | null = null;
  const loadModule = () => {
    if (!loadPromise) {
      loadPromise = loader().catch((error) => {
        loadPromise = null;
        throw error;
      });
    }
    return loadPromise;
  };

  const lazyComponent = lazy(async () => {
    const module = await loadModule();
    return { default: module[exportName] as React.ComponentType<EmptyProps> };
  }) as PreloadableLazyComponent;

  lazyComponent.preload = () => loadModule().then(() => undefined);
  return lazyComponent;
};

export interface SubTool {
  stage: 'supported' | 'experimental';
  id: string;
  name: string;
  description?: string;
  icon: LucideIcon;
  component: PreloadableToolComponent;
}

interface TabbedToolboxProps {
  title: string;
  description: string;
  tools: SubTool[];
  defaultTab?: string;
}

export const TabbedToolbox: React.FC<TabbedToolboxProps> = ({
  title,
  description,
  tools,
  defaultTab,
}) => {
  const { t } = useI18n();
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [toolSearch, setToolSearch] = useState('');
  const catalogId = useId();
  const pickerRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const { page, mode, navigate, favorite } = useToolNavigation();
  const activeTool = tools.find(tool => tool.id === page.id) || tools.find(tool => tool.id === defaultTab) || tools[0];
  const [cursor, setCursor] = useState(0);
  const activeLink = useRef<HTMLAnchorElement>(null);
  const closeCatalog = useCallback((restoreFocus = false) => {
    setCatalogOpen(false);
    setToolSearch('');
    setCursor(0);
    if (restoreFocus) activeLink.current?.focus({ preventScroll: true });
  }, []);

  const handleTabSelect = (id: string, targetMode?: string) => {
    closeCatalog();
    if ((id !== activeTool.id || mode !== targetMode) && tools.some(tool => tool.id === id)) navigate(page.studioId, id, { mode: targetMode });
    else activeLink.current?.focus({ preventScroll: true });
  };

  useLayoutEffect(() => {
    const link = activeLink.current;
    const strip = link?.parentElement;
    if (!link || !strip) return;
    const reveal = () => {
      if (!strip.clientWidth) return;
      const left = link.offsetLeft;
      if (left < strip.scrollLeft || left + link.offsetWidth > strip.scrollLeft + strip.clientWidth) {
        strip.scrollTo({ left: left - Math.max(0, (strip.clientWidth - link.offsetWidth) / 2) });
      }
    };
    reveal();
    const observer = new ResizeObserver(reveal);
    observer.observe(strip);
    observer.observe(link);
    return () => observer.disconnect();
  }, [activeTool, t]);

  useEffect(() => {
    void activeTool.component.preload?.().catch(() => { /* The render boundary reports failed imports. */ });
  }, [activeTool]);

  const ActiveComponent = activeTool?.component;

  const activeIndex = tools.findIndex(tool => tool.id === activeTool?.id);
  const visibleTools = toolSearch.trim()
    ? searchTools(index.filter(item => item.page.studioId === page.studioId), toolSearch)
      .flatMap(match => {
        const tool = tools.find(tool => tool.id === match.page.id);
        return tool ? [{ tool, target: match.mode }] : [];
      })
    : tools.map(tool => ({ tool, target: undefined }));

  useLayoutEffect(() => {
    if (catalogOpen) pickerRef.current?.querySelector('[data-highlighted="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [catalogOpen, cursor, toolSearch]);

  useEffect(() => {
    if (!catalogOpen) return;
    searchRef.current?.focus();
    const outside = (event: Event) => {
      if (!pickerRef.current?.contains(event.target as Node)) closeCatalog();
    };
    const onEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.isComposing) closeCatalog(true);
    };
    window.addEventListener('pointerdown', outside);
    window.addEventListener('focusin', outside);
    window.addEventListener('keydown', onEscape);
    return () => {
      window.removeEventListener('pointerdown', outside);
      window.removeEventListener('focusin', outside);
      window.removeEventListener('keydown', onEscape);
    };
  }, [catalogOpen, closeCatalog]);

  return (
    <div className="studio-shell flex h-full min-h-0 flex-col">
      <div className="studio-picker" ref={pickerRef}>
        <div className="studio-picker-bar">
          <div className="studio-mobile-select md:hidden">
            <label className="sr-only" htmlFor="studio-tool-select">{t('选择工具')}</label>
            <select id="studio-tool-select" value={activeTool.id} onChange={event => handleTabSelect(event.target.value)}>
              {tools.map(tool => <option key={tool.id} value={tool.id}>{t(tool.name)}</option>)}
            </select>
          </div>
          <nav aria-label={t(title)} className="studio-shortcuts">
            {tools.map((tool, i) => {
              const active = tool === activeTool;
              const href = active && mode ? hrefOf(page, mode) : getToolPath(page.studioId) + (tool.id === defaultTab ? '' : '#' + tool.id);
              return <a key={tool.id} className={'catalog-tool' + (active ? ' studio-current' : '')}
                href={href} title={t(active ? '查找当前工作室的工具' : tool.description || tool.name)}
                ref={active ? activeLink : undefined} aria-current={active ? 'page' : undefined}
                aria-expanded={active ? catalogOpen : undefined} aria-controls={active && catalogOpen ? catalogId : undefined}
                onClick={event => follow(event, () => {
                  if (!active) handleTabSelect(tool.id);
                  else if (catalogOpen) closeCatalog(true);
                  else { setCursor(i); setCatalogOpen(true); }
                })}>
                {active && <tool.icon size={16} />}
                <strong>{t(tool.name)}</strong>
                {active && <ChevronDown size={15} />}
              </a>;
            })}
          </nav>
          <div className="studio-picker-actions">
            {favorite}
            <button aria-label={t('上一个工具')} title={t('上一个工具')} disabled={activeIndex <= 0} onClick={() => handleTabSelect(tools[activeIndex - 1].id)}><ArrowLeft className="h-4 w-4" /></button>
            <button aria-label={t('下一个工具')} title={t('下一个工具')} disabled={activeIndex >= tools.length - 1} onClick={() => handleTabSelect(tools[activeIndex + 1].id)}><ArrowRight className="h-4 w-4" /></button>
          </div>
        </div>
        {catalogOpen && <section className="studio-catalog" id={catalogId} aria-label={t('工作室工具目录')}>
          <div className="studio-catalog-search">
            <Search size={16} />
            <input ref={searchRef} value={toolSearch} onChange={event => { setToolSearch(event.target.value); setCursor(0); }}
              placeholder={t('查找当前工作室的工具...')} aria-label={t('查找当前工作室的工具')}
              aria-controls={catalogId + '-options'} aria-activedescendant={visibleTools[cursor] ? catalogId + '-' + cursor : undefined}
              onKeyDown={event => {
                if (event.nativeEvent.isComposing || event.keyCode === 229 || !visibleTools.length) return;
                if (event.key === 'Enter') handleTabSelect(visibleTools[cursor].tool.id, visibleTools[cursor].target?.key);
                if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                  event.preventDefault();
                  setCursor((cursor + (event.key === 'ArrowDown' ? 1 : -1) + visibleTools.length) % visibleTools.length);
                }
              }} />
            <button aria-label={t('关闭工具目录')} onClick={() => closeCatalog(true)}><X size={16} /></button>
          </div>
          <div className="studio-catalog-grid" id={catalogId + '-options'}>{visibleTools.map(({ tool, target }, i) =>
            <button key={tool.id} id={catalogId + '-' + i} aria-pressed={tool.id === activeTool.id}
              data-highlighted={cursor === i} onClick={() => handleTabSelect(tool.id, target?.key)}>
            <tool.icon className="h-4 w-4" /><span><strong>{t(target?.label ?? tool.name)}</strong><small>{t(target ? tool.name : tool.description || '')}</small></span>
          </button>)}</div>
          {!visibleTools.length && <p className="p-5 text-center text-sm text-slate-500">{t('未找到相关工具')}</p>}
        </section>}
      </div>
      <div key={activeTool.id} className="studio-content relative flex-1 min-h-0 overflow-y-auto">
        <h1 className="sr-only">{t(activeTool.name)}</h1>
        <div className="studio-page h-full min-h-0 flex flex-col" key={activeTool.id}>
          {ActiveComponent ? <Suspense fallback={
            <div className="workspace-loading" role="status"><span className="mr-3 h-5 w-5 animate-spin rounded-full border-2 border-primary-500 border-t-transparent" />{t('正在加载')} {t(activeTool.name)}...</div>
          }><ToolErrorBoundary key={activeTool.id}><ActiveComponent /></ToolErrorBoundary></Suspense> : <div className="workspace-loading">{t('未加载工具组件')}</div>}
        </div>
      </div>
      <span className="sr-only">{t(description)}</span>
    </div>
  );
};
