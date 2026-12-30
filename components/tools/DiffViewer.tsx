import { translateUi as tr, useLocaleRender } from '../../src/i18n/render';
import { useDraftState } from './shared/useDraftState';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { runWorkerTask } from './shared/workerTask';
import type { TextDiff } from './text/textDiff';
import { Card, CardContent } from '../ui/Card';
import { Button } from '../ui/Button';
import { Split, AlignLeft, RefreshCw } from 'lucide-react';
import { ScratchpadPicker, isScratchpadTextLike } from './shared/ScratchpadControls';
import { ContentToolbar } from './shared/ContentWorkflow';

const JS_EXAMPLE_OLD = `const calculateTotal = (price, tax) => {
  console.log("Calculating total...");
  // Multiply price by (1 + tax)
  return price * (1 + tax);
};`;

const JS_EXAMPLE_NEW = `const calculateTotal = (price, tax, discount = 0) => {
  console.log("Calculating net total...");
  // Deduct discount first, then apply tax
  return (price - discount) * (1 + tax);
};`;

const JSON_EXAMPLE_OLD = `{
  "name": "DevToolbox Pro",
  "version": "1.2.0",
  "status": "active",
  "features": ["Network", "Regex"]
}`;

const JSON_EXAMPLE_NEW = `{
  "name": "DevToolbox Pro Premium",
  "version": "2.0.0",
  "status": "active",
  "features": ["Network", "Schema Mock", "Diff Suite", "Masking"],
  "license": "Commercial"
}`;

export const DiffViewer: React.FC = () => {
  useLocaleRender();
  const [oldText, setOldText] = useDraftState('components/tools/DiffViewer.tsx:DiffViewer:oldText', '');
  const [newText, setNewText] = useDraftState('components/tools/DiffViewer.tsx:DiffViewer:newText', '');
  const [layoutMode, setLayoutMode] = useState<'side-by-side' | 'unified'>('unified');
  
  const [onlyChanges, setOnlyChanges] = useState(true);
  const [renderLimit, setRenderLimit] = useState(150);

  const loadExample = (type: 'js' | 'json') => {
    if (type === 'js') {
      setOldText(JS_EXAMPLE_OLD);
      setNewText(JS_EXAMPLE_NEW);
    } else {
      setOldText(JSON_EXAMPLE_OLD);
      setNewText(JSON_EXAMPLE_NEW);
    }
    setRenderLimit(150);
  };

  const clearInputs = () => {
    setOldText('');
    setNewText('');
    setRenderLimit(150);
  };

  const [attempt, setAttempt] = useState(0);
  const request = useMemo(() => ({ oldText, newText, attempt }), [oldText, newText, attempt]);
  const active = useRef<AbortController | null>(null);
  const [finished, setFinished] = useState<{
    request: typeof request;
    result?: TextDiff;
    error?: string;
    cancelled?: boolean;
  } | null>(null);
  const empty = !oldText && !newText;
  const current = finished?.request === request ? finished : null;
  const pending = !empty && !current;
  useEffect(() => {
    if (empty) return;
    const controller = new AbortController();
    active.current = controller;
    const timer = window.setTimeout(async () => {
      if (controller.signal.aborted) return;
      try {
        const worker = new Worker(new URL('./text/textDiff.worker.ts', import.meta.url), { type: 'module' });
        const result = await runWorkerTask<TextDiff>(worker, request, { signal: controller.signal, timeoutMs: 4000 });
        if (!controller.signal.aborted) setFinished({ request, result });
      } catch (error) {
        if (!controller.signal.aborted) setFinished({ request, error: (error as Error).message });
      }
    }, 100);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [empty, request]);
  const cancel = () => {
    active.current?.abort();
    setFinished({ request, cancelled: true });
  };
  const result = current?.result;
  const displayRows = useMemo(() => {
    const rows = result?.rows ?? [];
    return onlyChanges ? rows.filter(row => row.type !== 'unchanged') : rows;
  }, [result, onlyChanges]);
  const totalRows = displayRows.length;
  const visibleRows = displayRows.slice(0, renderLimit);
  const additions = result?.additions ?? (empty ? 0 : '—');
  const deletions = result?.deletions ?? (empty ? 0 : '—');

  return (
    <Card className="h-full flex flex-col min-h-0 bg-slate-900 border-slate-800 text-slate-100">
      <CardContent className="flex-1 flex flex-col gap-4 overflow-auto min-h-0 p-6">
        
        <ContentToolbar onSample={() => loadExample('js')} onClear={clearInputs} status={pending ? tr('正在比较…') : tr('实时逐行比较')}>
          {pending && <Button size="sm" variant="ghost" onClick={cancel}>{tr("取消比较")}</Button>}
          {(current?.cancelled || current?.error) && <Button size="sm" variant="ghost" onClick={() => setAttempt(n => n + 1)}>{tr("重新比较")}</Button>}
          <Button size="sm" variant="secondary" onClick={() => { setOldText(newText); setNewText(oldText); setRenderLimit(150); }}>{tr("交换左右")}</Button><Button size="sm" variant="ghost" onClick={() => loadExample('json')}>{tr("JSON 示例")}</Button></ContentToolbar>
        {current?.error && <p role="alert" className="status-error rounded-lg p-3 text-sm">{tr(current.error)}</p>}
        {current?.cancelled && <p role="status" className="text-xs text-slate-400">{tr("已取消比较，输入保留。")}</p>}
        {result?.coarse && <p role="alert" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{tr("精细比较超出预算。已保留相同的开头和结尾，中间部分按整段替换显示和计数。")}</p>}
        {result?.limitedHighlights && <p role="status" className="text-xs text-slate-400">{tr("部分行仅显示整行变化，已省略行内高亮。")}</p>}
        {/* Input Textareas Pane */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 flex-none">
          <div className="flex flex-col min-h-0">
            <div className="flex flex-wrap justify-between items-center gap-2 mb-1 text-xs">
              <span className="font-bold text-slate-400 uppercase tracking-wider">{tr("原始文本 (Original)")}</span>
              <div className="flex items-center gap-2">
                <ScratchpadPicker
                  placeholder={tr("暂存箱载入...")}
                  filter={isScratchpadTextLike}
                  onLoad={content => {
                    if (typeof content === 'string') {
                      setOldText(content);
                      setRenderLimit(150);
                    }
                  }}
                />
                <span className="text-slate-500 font-mono">{result?.leftCount ?? (oldText ? '—' : 0)}{tr("行 |")}{oldText.length}{tr("字符")}</span>
              </div>
            </div>
            <textarea
              className="min-h-44 flex-1 w-full p-3 rounded-xl border border-slate-800 bg-slate-950 font-mono text-xs text-slate-300 focus:outline-none focus:border-primary-500 resize-none leading-relaxed transition-all overflow-auto"
              aria-label={tr("原始文本")}
              value={oldText}
              onChange={e => {
                setOldText(e.target.value);
                setRenderLimit(150);
              }}
              placeholder={tr("请输入或粘贴原始文本...")}
            />
          </div>
          <div className="flex flex-col min-h-0">
            <div className="flex flex-wrap justify-between items-center gap-2 mb-1 text-xs">
              <span className="font-bold text-slate-400 uppercase tracking-wider">{tr("修改后文本 (Modified)")}</span>
              <div className="flex items-center gap-2">
                <ScratchpadPicker
                  placeholder={tr("暂存箱载入...")}
                  filter={isScratchpadTextLike}
                  onLoad={content => {
                    if (typeof content === 'string') {
                      setNewText(content);
                      setRenderLimit(150);
                    }
                  }}
                />
                <span className="text-slate-500 font-mono">{result?.rightCount ?? (newText ? '—' : 0)}{tr("行 |")}{newText.length}{tr("字符")}</span>
              </div>
            </div>
            <textarea
              className="min-h-44 flex-1 w-full p-3 rounded-xl border border-slate-800 bg-slate-950 font-mono text-xs text-slate-300 focus:outline-none focus:border-primary-500 resize-none leading-relaxed transition-all overflow-auto"
              aria-label={tr("修改后文本")}
              value={newText}
              onChange={e => {
                setNewText(e.target.value);
                setRenderLimit(150);
              }}
              placeholder={tr("请输入或粘贴修改后的文本...")}
            />
          </div>
        </div>

        {/* Toolbar / Diff Summary Dashboard */}
        <div className="flex flex-wrap items-center justify-between gap-4 p-3 bg-slate-950 border border-slate-800 rounded-xl flex-none">
          <div className="flex flex-wrap gap-2 items-center">
            <button
              onClick={() => setLayoutMode('side-by-side')}
              className={`flex items-center gap-1.5 py-1.5 px-3 rounded-lg border text-xs font-semibold uppercase transition-all ${layoutMode === 'side-by-side' ? 'bg-primary-600 border-primary-600 text-white shadow-sm' : 'bg-slate-900 border-slate-800 text-slate-300 hover:bg-slate-800'}`}
            >
              <Split className="w-4 h-4" />
              <span>{tr("左右对照")}</span>
            </button>
            <button
              onClick={() => setLayoutMode('unified')}
              className={`flex items-center gap-1.5 py-1.5 px-3 rounded-lg border text-xs font-semibold uppercase transition-all ${layoutMode === 'unified' ? 'bg-primary-600 border-primary-600 text-white shadow-sm' : 'bg-slate-900 border-slate-800 text-slate-300 hover:bg-slate-800'}`}
            >
              <AlignLeft className="w-4 h-4" />
              <span>{tr("统一视图")}</span>
            </button>
          </div>

          <label className="flex items-center gap-2 text-xs text-slate-400"><input type="checkbox" checked={onlyChanges} onChange={event => { setOnlyChanges(event.target.checked); setRenderLimit(150); }} />{tr("仅显示改动")}</label>
          <div className="flex items-center gap-4 text-xs font-semibold text-slate-400">
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block" />
              <span>{tr("新增")}{additions}{tr("行")}</span>
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-rose-500 inline-block" />
              <span>{tr("删除")}{deletions}{tr("行")}</span>
            </span>
          </div>
        </div>

        {/* Interactive Diff Display Board */}
        <div className="flex-1 bg-slate-950 border border-slate-800 rounded-xl overflow-auto p-4 font-mono text-xs leading-5 select-text min-h-64 space-y-0.5 shadow-inner scrollbar-thin scrollbar-track-slate-950 scrollbar-thumb-slate-800">
          
          {layoutMode === 'side-by-side' ? (
            // Side-by-Side (双栏分栏) Layout
            <div className="divide-y divide-slate-900/50 min-w-[700px]">
              {visibleRows.map((row, idx) => {
                if (row.type === 'unchanged') {
                  return (
                    <div key={idx} className="flex hover:bg-slate-900/30 py-0.5 transition-colors group">
                      {/* Left: Original Line */}
                      <div className="w-1/2 flex border-r border-slate-900 pr-2">
                        <span className="w-10 text-right pr-3 text-slate-400 select-none text-[11px] leading-5">{row.left?.lineNum}</span>
                        <pre className="text-slate-400 flex-1 min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere] pl-3">{row.left?.value || ' '}</pre>
                      </div>
                      {/* Right: Modified Line */}
                      <div className="w-1/2 flex pl-2">
                        <span className="w-10 text-right pr-3 text-slate-400 select-none text-[11px] leading-5">{row.right?.lineNum}</span>
                        <pre className="text-slate-400 flex-1 min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere] pl-3">{row.right?.value || ' '}</pre>
                      </div>
                    </div>
                  );
                } else if (row.type === 'modified') {
                  return (
                    <div key={idx} className="flex bg-slate-900/10 py-0.5 group">
                      {/* Left: Modified Original (Removed word highlights) */}
                      <div className="w-1/2 flex bg-rose-950/20 hover:bg-rose-950/30 border-r border-slate-900 border-l-2 border-rose-500 pr-2 transition-colors">
                        <span className="w-10 text-right pr-3 text-rose-300 select-none text-[11px] leading-5">{row.left?.lineNum}</span>
                        <div className="text-rose-200/90 flex-1 min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere] pl-3 leading-5">
                          {row.left?.tokens?.map((tok, tIdx) => (
                            <span
                              key={tIdx}
                              className={tok.type === 'removed' ? 'bg-rose-500/40 text-rose-100 font-semibold px-0.5 rounded shadow-sm' : ''}
                            >
                              {tok.value}
                            </span>
                          )) || row.left?.value}
                        </div>
                      </div>
                      {/* Right: Modified Target (Added word highlights) */}
                      <div className="w-1/2 flex bg-emerald-950/15 hover:bg-emerald-950/25 border-l-2 border-emerald-500 pl-2 transition-colors">
                        <span className="w-10 text-right pr-3 text-emerald-300 select-none text-[11px] leading-5">{row.right?.lineNum}</span>
                        <div className="text-emerald-200/90 flex-1 min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere] pl-3 leading-5">
                          {row.right?.tokens?.map((tok, tIdx) => (
                            <span
                              key={tIdx}
                              className={tok.type === 'added' ? 'bg-emerald-500/40 text-emerald-100 font-semibold px-0.5 rounded shadow-sm' : ''}
                            >
                              {tok.value}
                            </span>
                          )) || row.right?.value}
                        </div>
                      </div>
                    </div>
                  );
                } else if (row.type === 'removed') {
                  return (
                    <div key={idx} className="flex bg-rose-950/15 hover:bg-rose-950/25 py-0.5 group">
                      {/* Left: Removed line */}
                      <div className="w-1/2 flex border-r border-slate-900 border-l-2 border-rose-500 pr-2 transition-colors">
                        <span className="w-10 text-right pr-3 text-rose-300 select-none text-[11px] leading-5">{row.left?.lineNum}</span>
                        <pre className="text-rose-300/80 flex-1 min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere] pl-3">{row.left?.value || ' '}</pre>
                      </div>
                      {/* Right: Gap */}
                      <div className="w-1/2 flex pl-2 bg-slate-900/10 select-none opacity-20">
                        <span className="w-10 text-right pr-3 text-slate-800 text-[10px] leading-5">-</span>
                        <div className="flex-1 pl-3 bg-stripes bg-[length:10px_10px]" />
                      </div>
                    </div>
                  );
                } else {
                  return (
                    <div key={idx} className="flex bg-emerald-950/10 hover:bg-emerald-950/20 py-0.5 group">
                      {/* Left: Gap */}
                      <div className="w-1/2 flex border-r border-slate-900 pr-2 bg-slate-900/10 select-none opacity-20">
                        <span className="w-10 text-right pr-3 text-slate-800 text-[10px] leading-5">-</span>
                        <div className="flex-1 pl-3 bg-stripes bg-[length:10px_10px]" />
                      </div>
                      {/* Right: Added line */}
                      <div className="w-1/2 flex border-l-2 border-emerald-500 pl-2 transition-colors">
                        <span className="w-10 text-right pr-3 text-emerald-300 select-none text-[11px] leading-5">{row.right?.lineNum}</span>
                        <pre className="text-emerald-300/80 flex-1 min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere] pl-3">{row.right?.value || ' '}</pre>
                      </div>
                    </div>
                  );
                }
              })}
            </div>
          ) : (
            // Unified (单栏合并) Layout
            <div className="divide-y divide-slate-900/50">
              {visibleRows.map((row, idx) => {
                if (row.type === 'unchanged') {
                  return (
                    <div key={idx} className="flex hover:bg-slate-900/30 py-0.5 transition-colors group">
                      <span className="w-8 text-right pr-3 text-slate-400 select-none text-[11px] leading-5">{row.left?.lineNum}</span>
                      <span className="w-8 text-right pr-3 text-slate-400 select-none text-[11px] leading-5">{row.right?.lineNum}</span>
                      <span className="w-6 text-center text-slate-700 select-none leading-5"> </span>
                      <pre className="text-slate-400 pl-3 border-l border-slate-800/80 flex-1 min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere] leading-5">{row.left?.value}</pre>
                    </div>
                  );
                } else if (row.type === 'modified') {
                  return (
                    <React.Fragment key={idx}>
                      {/* Red line */}
                      <div className="flex bg-rose-950/20 hover:bg-rose-950/30 border-l-2 border-rose-500 py-0.5 transition-colors">
                        <span className="w-8 text-right pr-3 text-rose-300 select-none text-[11px] leading-5">{row.left?.lineNum}</span>
                        <span className="w-8 text-right pr-3 text-transparent select-none text-[10px] leading-5">-</span>
                        <span className="w-6 text-center text-rose-500 font-bold select-none leading-5">-</span>
                        <div className="text-rose-200/90 pl-3 border-l border-rose-950/50 flex-1 min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere] leading-5">
                          {row.left?.tokens?.map((tok, tIdx) => (
                            <span
                              key={tIdx}
                              className={tok.type === 'removed' ? 'bg-rose-500/40 text-rose-100 font-semibold px-0.5 rounded shadow-sm' : ''}
                            >
                              {tok.value}
                            </span>
                          )) || row.left?.value}
                        </div>
                      </div>
                      {/* Green line */}
                      <div className="flex bg-emerald-950/15 hover:bg-emerald-950/25 border-l-2 border-emerald-500 py-0.5 transition-colors">
                        <span className="w-8 text-right pr-3 text-transparent select-none text-[10px] leading-5">-</span>
                        <span className="w-8 text-right pr-3 text-emerald-300 select-none text-[11px] leading-5">{row.right?.lineNum}</span>
                        <span className="w-6 text-center text-emerald-500 font-bold select-none leading-5">+</span>
                        <div className="text-emerald-200/90 pl-3 border-l border-emerald-950/50 flex-1 min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere] leading-5">
                          {row.right?.tokens?.map((tok, tIdx) => (
                            <span
                              key={tIdx}
                              className={tok.type === 'added' ? 'bg-emerald-500/40 text-emerald-100 font-semibold px-0.5 rounded shadow-sm' : ''}
                            >
                              {tok.value}
                            </span>
                          )) || row.right?.value}
                        </div>
                      </div>
                    </React.Fragment>
                  );
                } else if (row.type === 'removed') {
                  return (
                    <div key={idx} className="flex bg-rose-950/15 hover:bg-rose-950/25 border-l-2 border-rose-500 py-0.5 transition-colors group">
                      <span className="w-8 text-right pr-3 text-rose-300 select-none text-[11px] leading-5">{row.left?.lineNum}</span>
                      <span className="w-8 text-right pr-3 text-transparent select-none text-[10px] leading-5">-</span>
                      <span className="w-6 text-center text-rose-500 font-bold select-none leading-5">-</span>
                      <pre className="text-rose-300/80 pl-3 border-l border-rose-950/50 flex-1 min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere] leading-5">{row.left?.value}</pre>
                    </div>
                  );
                } else {
                  return (
                    <div key={idx} className="flex bg-emerald-950/10 hover:bg-emerald-950/20 border-l-2 border-emerald-500 py-0.5 transition-colors group">
                      <span className="w-8 text-right pr-3 text-transparent select-none text-[10px] leading-5">-</span>
                      <span className="w-8 text-right pr-3 text-emerald-300 select-none text-[11px] leading-5">{row.right?.lineNum}</span>
                      <span className="w-6 text-center text-emerald-500 font-bold select-none leading-5">+</span>
                      <pre className="text-emerald-300/80 pl-3 border-l border-emerald-950/50 flex-1 min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere] leading-5">{row.right?.value}</pre>
                    </div>
                  );
                }
              })}
            </div>
          )}

          {(empty || (result && totalRows === 0)) && (
            <div className="flex flex-col items-center justify-center py-20 text-slate-500">
              <RefreshCw className="w-10 h-10 mb-3 animate-pulse" />
              <p>{!oldText && !newText ? tr('粘贴两份文本或载入示例，逐行检查改动。') : tr('两份文本内容相同。取消“仅显示改动”可查看完整文本。')}</p>
            </div>
          )}

          {/* Chunk performance loader button */}
          {totalRows > renderLimit && (
            <div className="pt-4 pb-2 text-center">
              <button
                onClick={() => setRenderLimit(prev => prev + 300)}
                className="px-6 py-2 border border-slate-800 bg-slate-900 text-slate-300 text-xs font-semibold rounded-xl hover:bg-slate-800 active:scale-95 transition-all shadow-md"
              >{tr("展示更多差异行 (当前已加载")}{renderLimit} / {totalRows}{tr("行)")}</button>
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
};
