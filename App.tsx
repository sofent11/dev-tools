import React, { Suspense, useEffect, useLayoutEffect, useState, useMemo, useRef } from 'react';
import {
  Menu, X, Sun, Moon, ClipboardList, Trash2, FolderArchive, Languages
} from 'lucide-react';
import { ScratchpadStorageHealth, ScratchpadItemCard, normalizeScratchpadFileName, getScratchpadFallbackExt } from './components/tools/shared/ScratchpadCards';
import { readPreference, writePreference } from './components/tools/shared/browserStorage';
import { ToolErrorBoundary } from './components/tools/shared/ToolErrorBoundary';
import { uniqueArchiveName } from './components/tools/shared/archive';
import { useScratchpadStore, getScratchpadItemContent } from './components/tools/shared/scratchpadStore';
import { notifyToast, type ToastTone } from './components/tools/shared/notifyToast';
import { useI18n } from './src/i18n';
import { directoryPath, getToolPath, readLocation, resolvePage, ToolNavigationContext, type DirectoryView, type LocationState, type NavigationOptions } from './components/tools/shared/toolNavigation';
import { resolveMode } from './components/tools/navigation/toolModes';
import { CatalogSidebar, FavoriteButton, ToolDirectory } from './components/tools/navigation/ToolDirectory';
import { ToolFinder } from './components/tools/navigation/ToolFinder';
import { studioOf, type CatalogActions } from './components/tools/navigation/catalog';
import { useToolLists } from './components/tools/navigation/useToolLists';

interface ToastMessage {
  id: string;
  title: string;
  description?: string;
  tone?: ToastTone;
  actionLabel?: string;
  onAction?: () => void;
}

export default function App() {
  const { locale, toggleLocale, t } = useI18n();
  const [current, setCurrent] = useState<LocationState>(readLocation);
  const page = 'page' in current ? current.page : undefined;
  const view = 'view' in current ? current.view : undefined;
  const lists = useToolLists(page);
  const { visit } = lists;
  const [finding, setFinding] = useState(false);
  const directoryPositions = useRef(new Map<string, number>());
  const [drawer, setDrawer] = useState(false);
  const [mobile, setMobile] = useState(() => window.matchMedia('(max-width: 767px)').matches);
  const [compact, setCompact] = useState(() => readPreference('devtoolbox:compact-nav') === 'yes');
  const isSidebarOpen = !mobile || drawer;
  const [isDarkMode, setIsDarkMode] = useState(() => readPreference('theme') === 'dark');
  const catalogId = 'tool-catalog';
  const sidebarRef = useRef<HTMLElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);

  // Zustand Global Scratchpad Store State
  const [isScratchpadOpen, setIsScratchpadOpen] = useState(false);
  const scratchpadDialogRef = useRef<HTMLDivElement>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [isMultiSelectMode, setIsMultiSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const scratchpadItems = useScratchpadStore((state) => state.items);
  const scratchpadStorageStatus = useScratchpadStore(state => state.storageStatus);
  const scratchpadStorageError = useScratchpadStore(state => state.lastStorageError);
  const estimateScratchpadQuota = useScratchpadStore(state => state.estimateQuota);
  const [scratchpadQuota, setScratchpadQuota] = useState<StorageEstimate | null>(null);
  const removeScratchpadItem = useScratchpadStore((state) => state.removeItem);
  const updateScratchpadItem = useScratchpadStore((state) => state.updateItem);
  const clearScratchpad = useScratchpadStore((state) => state.clearAll);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const validSelectedIds = useMemo(() => {
    const availableIds = new Set(scratchpadItems.map(item => item.id));
    return selectedIds.filter(id => availableIds.has(id));
  }, [scratchpadItems, selectedIds]);

  const handleExportZip = async (itemsToExport: typeof scratchpadItems) => {
    if (itemsToExport.length === 0 || isExporting) return;
    setIsExporting(true);
    try {
      const { default: JSZip } = await import('jszip');
      const zip = new JSZip();
      const usedNames = new Set<string>();
      for (const item of itemsToExport) {
        const ext = getScratchpadFallbackExt(item);
        const fileName = normalizeScratchpadFileName(item.name.includes('.') ? item.name : `${item.name}${ext}`, ext);
        const fileContent = await getScratchpadItemContent(item);
        zip.file(uniqueArchiveName(fileName, usedNames), fileContent);
      }
      const blobContent = await zip.generateAsync({ type: 'blob' });
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blobContent);
      link.download = `scratchpad_${Date.now()}.zip`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    } catch (err) {
      notifyToast({
        title: '打包 ZIP 失败',
        description: (err as Error).message,
        tone: 'error',
      });
    } finally { setIsExporting(false); }
  };

  useLayoutEffect(() => {
    if (isDarkMode) {
      document.documentElement.classList.add('dark');
      writePreference('theme', 'dark');
    } else {
      document.documentElement.classList.remove('dark');
      writePreference('theme', 'light');
    }
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', isDarkMode ? '#171c18' : '#f4f3eb');
  }, [isDarkMode]);

  useEffect(() => {
    const media = window.matchMedia('(min-width: 768px)');
    const syncSidebar = () => { setMobile(!media.matches); setDrawer(false); };
    media.addEventListener('change', syncSidebar);
    return () => media.removeEventListener('change', syncSidebar);
  }, []);

  useEffect(() => {
    if (!drawer || isScratchpadOpen) return;
    const menuButton = menuButtonRef.current;
    const focusFrame = window.requestAnimationFrame(() => sidebarRef.current?.querySelector<HTMLButtonElement>('.sidebar-close')?.focus({ preventScroll: true }));

    const handleCatalogKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setDrawer(false);
        return;
      }
      if (event.key !== 'Tab') return;
      const controls = Array.from(sidebarRef.current?.querySelectorAll<HTMLElement>(
        'button:not([disabled]), a[href], input:not([disabled])',
      ) || []).filter(element => element.getClientRects().length > 0);
      const first = controls[0];
      const last = controls[controls.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    };

    window.addEventListener('keydown', handleCatalogKeyDown);
    return () => {
      window.removeEventListener('keydown', handleCatalogKeyDown);
      window.cancelAnimationFrame(focusFrame);
      if (menuButton?.getClientRects().length) menuButton.focus({ preventScroll: true });
    };
  }, [drawer, isScratchpadOpen]);

  useEffect(() => {
    if (!isScratchpadOpen) return;
    void estimateScratchpadQuota().then(setScratchpadQuota);

    const opener = document.activeElement as HTMLElement | null;
    const frame = requestAnimationFrame(() => scratchpadDialogRef.current?.querySelector<HTMLButtonElement>('button')?.focus());
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { setIsScratchpadOpen(false); setConfirmClear(false); }
      if (event.key !== 'Tab') return;
      const controls = Array.from(scratchpadDialogRef.current?.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), a[href], select') || []).filter(control => control.getClientRects().length);
      const first = controls[0], last = controls.at(-1);
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => { window.removeEventListener('keydown', handleKeyDown); cancelAnimationFrame(frame); if (opener?.getClientRects().length) opener.focus(); };
  }, [isScratchpadOpen, estimateScratchpadQuota]);

  useEffect(() => {
    const handleToast = (event: Event) => {
      const detail = (event as CustomEvent<Omit<ToastMessage, 'id'>>).detail;
      const toast: ToastMessage = {
        id: crypto.randomUUID?.() || `${Date.now()}-${Math.random()}`,
        tone: detail?.tone || 'info',
        title: detail?.title || '',
        description: detail?.description,
        actionLabel: detail?.actionLabel,
        onAction: detail?.onAction,
      };
      if (!toast.title) return;
      setToasts(previous => [toast, ...previous].slice(0, 4));
      window.setTimeout(() => {
        setToasts(previous => previous.filter(item => item.id !== toast.id));
      }, toast.tone === 'error' ? 5000 : 3000);
    };

    window.addEventListener('devtoolbox-toast', handleToast);
    return () => window.removeEventListener('devtoolbox-toast', handleToast);
  }, []);

  const ActiveToolComponent = page && studioOf(page).component;
  useEffect(() => {
    const sync = () => {
      const location = readLocation();
      if ('page' in location) visit(location.page);
      setCurrent(location);
      setDrawer(false);
      setFinding(false);
    };
    window.addEventListener('popstate', sync);
    window.addEventListener('hashchange', sync);
    return () => {
      window.removeEventListener('popstate', sync);
      window.removeEventListener('hashchange', sync);
    };
  }, [visit]);

  useEffect(() => {
    const section = view === 'all' ? '全部工具' : view === 'favorites' ? '我的收藏' : view === 'recent' ? '最近使用' : view;
    document.title = t(page?.name || section || '工具目录') + ' · ' + t('程序员百宝箱');
  }, [page, view, t]);

  const openView = (target: DirectoryView) => {
    const url = new URL(directoryPath(target), window.location.href);
    if (url.href !== window.location.href) window.history.pushState(null, '', url);
    setCurrent({ view: target });
    setDrawer(false);
    setFinding(false);
  };

  const activateTool = (toolId: string, subToolId?: string, { incoming, mode: targetMode }: NavigationOptions = {}) => {
    const next = resolvePage(toolId, subToolId);
    const mode = resolveMode(next.id, targetMode);
    const url = new URL(window.location.href);
    url.pathname = getToolPath(next.studioId);
    url.hash = next.id;
    if (page?.studioId !== next.studioId) url.search = '';
    url.searchParams.delete('tab');
    if (mode) url.searchParams.set('panel', mode);
    else url.searchParams.delete('panel');
    if (url.href !== window.location.href) window.history.pushState(null, '', url);
    // Only the destination component sees this in-memory snapshot. Back, forward
    // and ordinary navigation rebuild the route without the unconsumed data.
    setCurrent({ page: next, incoming, mode });
    visit(next);
    setDrawer(false);
    setFinding(false);
  };

  const actions: CatalogActions = {
    ...lists,
    openView,
    openTool: (tool, mode) => activateTool(tool.studioId, tool.id, { mode }),
  };

  return (
    <div className="app-shell" data-i18n-root data-compact={compact && !mobile}>
      {drawer && <button className="catalog-overlay" onClick={() => setDrawer(false)}
        aria-label={t('关闭工具目录遮罩')} tabIndex={-1} />}
      <aside id={catalogId} ref={sidebarRef} aria-label={t('工具目录')}
        className={'app-sidebar' + (drawer ? ' is-open' : '')}
        inert={!isSidebarOpen || isScratchpadOpen || finding}>
        <CatalogSidebar actions={actions} view={view} page={page} compact={compact} onClose={() => setDrawer(false)}
          toggleCompact={() => {
            setCompact(!compact);
            writePreference('devtoolbox:compact-nav', !compact ? 'yes' : null);
          }} />
      </aside>

      <main className="app-main" inert={isScratchpadOpen || drawer}>
        <header className="workspace-header">
          <button type="button" className="shell-action mobile-menu" ref={menuButtonRef}
            onClick={() => setDrawer(true)} aria-label={t('打开工具目录')} aria-expanded={drawer} aria-controls={catalogId}>
            <Menu size={18} />
          </button>
          <ToolFinder actions={actions} page={page} open={finding} setOpen={setFinding}
            disabled={isScratchpadOpen || drawer} />
          <div className="workspace-actions">
            <button
              onClick={() => { setFinding(false); setIsScratchpadOpen(true); }}
              className="shell-action scratchpad-action"
              title={t('打开全局数据暂存箱')}
              aria-label={t('打开全局数据暂存箱')}
            >
              <ClipboardList className="h-4 w-4" />
              <span className="hidden lg:inline">{t('暂存箱')}</span>
              {scratchpadItems.length > 0 && <span className="scratchpad-count">{scratchpadItems.length}</span>}
            </button>
            <span className="action-divider" aria-hidden="true" />
            <button
              onClick={toggleLocale}
              className="shell-action locale-action"
              title={locale === 'zh-CN' ? 'Switch to English' : 'Switch to Chinese'}
              aria-label={locale === 'zh-CN' ? 'Switch to English' : 'Switch to Chinese'}
            >
              <Languages className="h-4 w-4" />
              <span className="hidden md:inline">{locale === 'zh-CN' ? 'English' : 'Chinese'}</span>
            </button>
            <button
              onClick={() => setIsDarkMode(!isDarkMode)}
              className="shell-action theme-action"
              title={isDarkMode ? t('切换到浅色模式') : t('切换到深色模式')}
              aria-label={isDarkMode ? t('切换到浅色模式') : t('切换到深色模式')}
            >
              {isDarkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </header>

        <div className="workspace-body" inert={finding}>
          {view ? <ToolDirectory view={view} actions={actions} positions={directoryPositions} /> : 'page' in current && ActiveToolComponent && (
            <div className="tool-workspace min-h-0 flex-1">
              <Suspense fallback={<div className="workspace-loading">{t('正在加载')} {t(current.page.name)}...</div>}>
                <ToolNavigationContext.Provider value={{
                  ...current, navigate: activateTool, dismiss: () => setCurrent({ page: current.page }),
                  favorite: <FavoriteButton page={current.page} actions={actions} />,
                }}>
                  <ToolErrorBoundary key={current.page.studioId}><ActiveToolComponent /></ToolErrorBoundary>
                </ToolNavigationContext.Provider>
              </Suspense>
            </div>
          )}
        </div>
      </main>

      {/* Global Scratchpad Drawer Drawer */}
      {isScratchpadOpen && (
        <div 
          className="fixed inset-0 z-50 bg-slate-950/40 backdrop-blur-xs transition-opacity animate-in fade-in duration-200"
          onClick={() => setIsScratchpadOpen(false)}
        >
          <div 
            className="absolute right-0 top-0 bottom-0 w-80 sm:w-96 max-w-full bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-850 shadow-2xl flex flex-col p-5 animate-in slide-in-from-right duration-250"
            ref={scratchpadDialogRef} role="dialog" aria-modal="true" aria-label={t("全局数据暂存箱")} onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3 flex-none">
              <div className="flex items-center gap-2">
                <ClipboardList className="w-5 h-5 text-primary-500 animate-pulse" />
                <div>
                  <h3 className="font-bold text-slate-800 dark:text-slate-200 text-sm">{t('全局数据暂存箱')}</h3>
                  <p className="text-[10px] text-slate-400">{t('临时保存文本/代码，打通所有 Studio')}</p>
                </div>
              </div>
              <button 
                onClick={() => setIsScratchpadOpen(false)}
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-all"
                aria-label={t('关闭全局数据暂存箱')}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <ScratchpadStorageHealth status={scratchpadStorageStatus} lastError={scratchpadStorageError} quota={scratchpadQuota} onRefresh={() => { void estimateScratchpadQuota().then(setScratchpadQuota); }} />
            {/* Header controls bar for multi-select */}
            {scratchpadItems.length > 0 && (
              <div className="flex justify-between items-center bg-slate-50 dark:bg-slate-950 p-2 rounded-xl mt-2 flex-none border border-slate-150 dark:border-slate-850 text-xs">
                <button
                  onClick={() => {
                    setIsMultiSelectMode(!isMultiSelectMode);
                    setSelectedIds([]);
                  }}
                  className="px-2.5 py-1.5 rounded-lg text-primary-600 font-bold hover:bg-slate-150 dark:hover:bg-slate-850 transition-colors"
                >
                  {isMultiSelectMode ? t('常规模式') : t('开启打包多选')}
                </button>

                {isMultiSelectMode && (
                  <div className="flex gap-1.5">
                    <button
                      onClick={() => {
                        if (validSelectedIds.length === scratchpadItems.length) {
                          setSelectedIds([]);
                        } else {
                          setSelectedIds(scratchpadItems.map(item => item.id));
                        }
                      }}
                      className="px-2 py-1 rounded bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-250 transition-colors"
                    >
                      {validSelectedIds.length === scratchpadItems.length ? t('取消') : t('全选')}
                    </button>
                    <button
                      onClick={() => {
                        const itemsToZip = scratchpadItems.filter(item => validSelectedIds.includes(item.id));
                        handleExportZip(itemsToZip);
                      }}
                      disabled={validSelectedIds.length === 0 || isExporting}
                      className="px-2.5 py-1 rounded bg-primary-600 text-white font-bold disabled:bg-slate-200 disabled:dark:bg-slate-850 disabled:text-slate-400 hover:bg-primary-700 transition-colors flex items-center gap-1 active:scale-95 transition-transform"
                    >
                      <FolderArchive className="w-3.5 h-3.5" />
                      <span>ZIP ({validSelectedIds.length})</span>
                    </button>
                  </div>
                )}
              </div>
            )}

            <div className="flex-1 overflow-y-auto py-3 space-y-3 pr-1 scrollbar-thin">
              {scratchpadItems.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-slate-400 text-xs gap-3">
                  <ClipboardList className="w-12 h-12 text-slate-300 dark:text-slate-800 stroke-1" />
                  <span className="font-bold">{t('暂存箱暂无内容')}</span>
                  <p className="text-[10px] text-slate-500 text-center max-w-[220px] leading-relaxed">
                    {t('您可以在 Mock数据、图片转换 等工具中直接点击“送入暂存箱”将数据保存到此处。')}
                  </p>
                </div>
              ) : (
                scratchpadItems.map(item => (
                    <ScratchpadItemCard 
                    key={item.id} 
                    item={item} 
                    onRemove={removeScratchpadItem} 
                    onUpdate={updateScratchpadItem}
                    isMultiSelectMode={isMultiSelectMode}
                    isSelected={validSelectedIds.includes(item.id)}
                    onToggleSelect={() => {
                      if (selectedIds.includes(item.id)) {
                        setSelectedIds(selectedIds.filter(id => id !== item.id));
                      } else {
                        setSelectedIds([...selectedIds, item.id]);
                      }
                    }}
                  />
                ))
              )}
            </div>

            {scratchpadItems.length > 0 && (
              <div className="border-t border-slate-100 dark:border-slate-800 pt-3 flex-none">
                <button
                  onClick={() => { if (confirmClear) { clearScratchpad(); setConfirmClear(false); } else setConfirmClear(true); }}
                  className="w-full flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-750 text-slate-600 dark:text-slate-300 font-bold text-xs select-none transition-all active:scale-95"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>{t(confirmClear ? '确认清空全部暂存内容' : '清空暂存箱')}</span>
                </button>
                {confirmClear && <button className="mt-2 w-full text-xs text-slate-500" onClick={() => setConfirmClear(false)}>{t("取消")}</button>}
              </div>
            )}
          </div>
        </div>
      )}

      <div className="pointer-events-none fixed right-4 top-4 z-[70] flex w-[min(24rem,calc(100vw-2rem))] flex-col gap-2" aria-live="polite" aria-atomic="true">
        {toasts.map(toast => (
          <div
            key={toast.id}
            className={`pointer-events-auto rounded-lg border bg-white px-4 py-3 text-sm shadow-lg ${
              toast.tone === 'error'
                ? 'border-red-200 text-red-800'
                : toast.tone === 'success'
                  ? 'border-emerald-200 text-emerald-800'
                  : 'border-slate-200 text-slate-700'
            }`}
          >
            <div className="font-semibold">{t(toast.title)}</div>
            {toast.description && <div className="mt-1 text-xs opacity-80">{t(toast.description)}</div>}
            {toast.actionLabel && toast.onAction && <button className="mt-2 font-semibold underline" onClick={() => { toast.onAction?.(); setToasts(previous => previous.filter(item => item.id !== toast.id)); }}>{t(toast.actionLabel)}</button>}
          </div>
        ))}
      </div>
    </div>
  );
}
