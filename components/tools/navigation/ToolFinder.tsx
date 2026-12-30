import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { CornerDownLeft, Search, X } from 'lucide-react';
import { toolIcons } from '../../../src/tool-icons';
import { useI18n } from '../../../src/i18n';
import type { ToolPage } from '../shared/toolNavigation';
import { commonTools, follow, hrefOf, index, keyOf, studioOf, type CatalogActions } from './catalog';
import { searchTools, type SearchResult } from './toolSearch';

const editable = 'input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"]';

export function ToolFinder({ page, actions, open, setOpen, disabled }: {
  page?: ToolPage;
  actions: CatalogActions;
  open: boolean;
  setOpen: (open: boolean) => void;
  disabled: boolean;
}) {
  const { t } = useI18n();
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const container = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const restoreFocus = useRef(false);
  const [text, setText] = useState('');
  const [cursor, setCursor] = useState(0);
  const query = open ? text.trim() : '';
  const suggestions = [...new Set([...actions.recent.slice(0, 4), ...actions.favorites, ...actions.recent, ...commonTools])]
    .filter(tool => tool !== page).slice(0, 7);
  const results: SearchResult[] = query ? searchTools(index, query) : suggestions.map(page => ({ page }));
  const active = Math.min(cursor, results.length - 1);
  const hint = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘ K' : 'Ctrl K';

  const change = (value: string) => {
    setText(value);
    setCursor(0);
    setOpen(true);
  };

  useEffect(() => {
    if (disabled) return;
    const shortcut = (event: KeyboardEvent) => {
      if (event.isComposing || event.keyCode === 229 || event.defaultPrevented || event.altKey || event.shiftKey) return;
      const target = event.target instanceof HTMLElement ? event.target : null;
      const slash = event.key === '/' && !event.ctrlKey && !event.metaKey && !target?.closest(editable);
      const combo = event.key.toLowerCase() === 'k' && (event.ctrlKey || event.metaKey);
      if ((!slash && !combo) || target?.closest('[role="dialog"], dialog')) return;
      event.preventDefault();
      if (!open) {
        opener.current = target;
        setText('');
        setCursor(0);
        setOpen(true);
      }
      input.current?.focus();
      input.current?.select();
    };
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  }, [disabled, open, setOpen]);

  useLayoutEffect(() => {
    if (!open) {
      if (restoreFocus.current) opener.current?.focus({ preventScroll: true });
      restoreFocus.current = false;
      opener.current = null;
      return;
    }
    const list = document.getElementById(id);
    if (active === 0 && list) list.scrollTop = 0;
    else document.getElementById(id + '-' + active)?.scrollIntoView({ block: 'nearest' });
  }, [active, id, open, query]);

  const dismiss = () => {
    restoreFocus.current = true;
    setOpen(false);
    input.current?.blur();
  };
  const choose = ({ page: tool, mode }: SearchResult) => {
    opener.current = null;
    actions.openTool(tool, mode?.key);
    input.current?.blur();
  };

  return <div className="tool-finder" data-open={open} ref={container}
    onBlur={event => {
      if (!container.current?.contains(event.relatedTarget)) setOpen(false);
    }}
    onKeyDown={event => {
      if (event.nativeEvent.isComposing || event.keyCode === 229) return;
      if (event.key === 'Escape' && open) {
        event.preventDefault();
        event.stopPropagation();
        dismiss();
      }
    }}>
    {open && <div className="finder-backdrop" onPointerDown={event => {event.preventDefault(); dismiss();}} />}
    <div className="finder-input">
      <Search size={18} aria-hidden="true" />
      <input type="search" aria-label={t('搜索工具')} ref={input} value={open ? text : ''}
        placeholder={t('搜索工具、格式或用途')} autoComplete="off" spellCheck={false}
        aria-keyshortcuts="Control+k Meta+k /" aria-controls={open ? id : undefined}
        aria-activedescendant={open && active >= 0 ? id + '-' + active : undefined}
        onFocus={event => {
          if (!open) {
            opener.current = event.relatedTarget instanceof HTMLElement ? event.relatedTarget : null;
            change('');
          }
        }}
        onClick={() => { if (!open) change(''); }}
        onChange={event => change(event.target.value)}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing || event.keyCode === 229) return;
          const count = results.length;
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            if (!open) change('');
            else if (count) setCursor((active + (event.key === 'ArrowDown' ? 1 : -1) + count) % count);
          } else if (event.key === 'Enter' && open) {
            event.preventDefault();
            const target = results[active];
            if (!target) return;
            if (event.metaKey || event.ctrlKey) window.open(hrefOf(target.page, target.mode?.key), '_blank', 'noopener');
            else choose(target);
          }
        }}
      />
      {open ? <button type="button" className="finder-clear" aria-label={t(text ? '清空搜索' : '关闭搜索')}
        onMouseDown={event => event.preventDefault()}
        onClick={() => {
          if (!text) dismiss();
          else { change(''); input.current?.focus(); }
        }}><X size={16} /></button> : <kbd aria-hidden="true">{hint}</kbd>}
    </div>
    {open && <div className="finder-popover">
      <div className="finder-info" role="status">{t(query ? '搜索结果' : '快捷访问')} · {results.length}</div>
      <nav className="finder-list" id={id} aria-label={t('搜索结果')}>
        {results.map((result, i) => {
          const { page: tool, mode } = result;
          const Icon = toolIcons[keyOf(tool)];
          return <a key={keyOf(tool)} className="catalog-page-link" id={id + '-' + i} href={hrefOf(tool, mode?.key)}
            data-selected={active === i} data-current={tool === page ? 'page' : undefined}
            onMouseDown={event => { if (event.button === 0) event.preventDefault(); }}
            onClick={event => follow(event, () => choose(result))}>
            <Icon size={18} />
            <span><strong>{t(mode?.label ?? tool.name)}{tool === page && <span>{t('当前工具')}</span>}</strong><small>{t(mode ? tool.name : tool.description)}</small></span>
            <em>{t(studioOf(tool).category)}</em>
            <CornerDownLeft size={15} />
          </a>;
        })}
        {!results.length && <div className="finder-empty">
          <strong>{t('未找到相关工具')}</strong>
          <p>{t('试试工具名称、格式或用途，例如「图片压缩」「JSON 对比」。')}</p>
          <button type="button" onClick={() => { change(''); input.current?.focus(); }}>{t('清空搜索')}</button>
        </div>}
      </nav>
      <div className="finder-guide">
        <span><kbd>↑</kbd><kbd>↓</kbd> {t('选择工具')}</span>
        <span><kbd>Enter</kbd> {t('打开')}</span>
        <span><kbd>Esc</kbd> {t('关闭搜索')}</span>
      </div>
    </div>}
  </div>;
}
