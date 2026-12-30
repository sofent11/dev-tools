import { ReceiveJson } from './shared/JsonTransfer';
import { parseExactJson, stringifyExactJson } from './data/jsonText';
import { translateUi as tr, useLocaleRender } from '../../src/i18n/render';
import { assertJsonBudget } from './text/contentCore';
import { useCopyToClipboard } from './shared/useCopyToClipboard';
import { useDraftState } from './shared/useDraftState';
import React, { useMemo, useState, useCallback } from 'react';
import { notifyToast } from './shared/notifyToast';
import { Card, CardContent } from '../ui/Card';
import { Button } from '../ui/Button';
import { ContentEditor, ContentToolbar } from './shared/ContentWorkflow';

import {
  buildDiff,
  deleteValueAtPath,
  generateJsonPatch,
  previewValue,
  setValueAtPath,
  type DiffNode,
} from './data/jsonDiffCore';

export { buildDiff, generateJsonPatch, toJsonPointer } from './data/jsonDiffCore';

interface JsonDiffContextProps {
  onMergeLeft: (node: DiffNode) => void;
  onMergeRight: (node: DiffNode) => void;
}
const JsonDiffContext = React.createContext<JsonDiffContextProps | null>(null);

const DiffTree: React.FC<{ node: DiffNode; depth?: number; hideSame?: boolean }> = ({ node, depth = 0, hideSame = false }) => {
  useLocaleRender();
  const [isOpen, setIsOpen] = useState(() => node.kind !== 'same');
  const context = React.useContext(JsonDiffContext);

  const color = {
    same: 'border-slate-200 bg-white text-slate-600',
    added: 'border-emerald-200 bg-emerald-50 text-emerald-800',
    removed: 'border-red-200 bg-red-50 text-red-800',
    changed: 'border-amber-200 bg-amber-50 text-amber-900',
  }[node.kind];

  const hasChildren = node.children && node.children.length > 0;
  if (hideSame && node.kind === 'same') return null;

  const summary = <>
    {hasChildren && <span aria-hidden="true" className="text-xs">{isOpen ? '▼' : '▶'}</span>}
    <code className="break-all font-semibold">{node.key}</code>
    <span className="rounded border border-current/20 px-1.5 py-0.5 text-[11px] font-bold uppercase">{node.kind}</span>
    <span className="break-all font-mono text-xs">{node.displayPath}</span>
  </>;
  const summaryClass = "flex min-w-0 flex-1 flex-wrap items-center gap-2 text-left";
  return (
    <div className="space-y-1">
      <div
        className={`rounded-lg border px-3 py-2 text-sm ${color}`}
        style={{ marginLeft: depth ? Math.min(depth * 16, 96) : 0 }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          {hasChildren ? (
            <button type="button" aria-expanded={isOpen} onClick={() => setIsOpen(!isOpen)}
              className={summaryClass + " min-h-8 basis-40 rounded hover:underline"}>
              {summary}
            </button>
          ) : <div className={summaryClass + " basis-40"}>{summary}</div>}
          <div className="flex flex-wrap items-center gap-2">
            {node.kind !== 'same' && context && (
              <div className="flex flex-wrap items-center gap-1">
                <button
                  onClick={() => context.onMergeLeft(node)}
                  className="min-h-8 rounded border border-blue-200 bg-blue-50 px-2 py-1 text-xs font-semibold text-blue-800 hover:bg-blue-100"
                  title={tr("将此差异项合并到左侧")}
                >{tr("← 合并至左")}</button>
                <button
                  onClick={() => context.onMergeRight(node)}
                  className="min-h-8 rounded border border-indigo-200 bg-indigo-50 px-2 py-1 text-xs font-semibold text-indigo-800 hover:bg-indigo-100"
                  title={tr("将此差异项合并到右侧")}
                >{tr("合并至右 →")}</button>
              </div>
            )}
            {hasChildren && !isOpen && (
              <span className="text-xs font-medium">
                ({node.children!.length}{tr("个属性已折叠)")}</span>
            )}
          </div>
        </div>
        {!node.children && (
          <div className="mt-1.5 grid gap-1.5 font-mono text-xs md:grid-cols-2 border-t border-slate-100/60 pt-1.5">
            <div className="break-all"><span className="font-semibold text-rose-800 mr-1">{tr("左:")}</span> {previewValue(node.left)}</div>
            <div className="break-all"><span className="font-semibold text-emerald-800 mr-1">{tr("右:")}</span> {previewValue(node.right)}</div>
          </div>
        )}
      </div>
      {hasChildren && isOpen && (
        <div className="space-y-1">
          {node.children!.map(child => (
            <DiffTree key={child.displayPath} node={child} depth={depth + 1} hideSame={hideSame} />
          ))}
        </div>
      )}
    </div>
  );
};

const sampleLeft = `{
  "name": "devtoolbox",
  "version": 1,
  "features": ["json", "hash"],
  "enabled": true
}`;

const sampleRight = `{
  "enabled": true,
  "name": "devtoolbox",
  "version": 2,
  "features": ["json", "hash", "cron"]
}`;

export const JsonDiffTool: React.FC = () => {
  useLocaleRender();
  const [left, setLeft] = useDraftState('components/tools/DataTools.tsx:JsonDiffTool:left', '');
  const [right, setRight] = useDraftState('components/tools/DataTools.tsx:JsonDiffTool:right', '');
  const [hideSame, setHideSame] = useState(true);
  const [beforeMerge, setBeforeMerge] = useState<{ left: string; right: string } | null>(null);

  const result = useMemo(() => {
    try {
      if (!left.trim() || !right.trim()) return { diff: null, error: '' };
      if (left.length + right.length > 2_000_000) throw new Error('JSON diff input limit: 2 MB');
      const leftJson = parseExactJson(left);
      const rightJson = parseExactJson(right);
      assertJsonBudget(leftJson);
      assertJsonBudget(rightJson);
      const diff = buildDiff(leftJson, rightJson);
      const patch = generateJsonPatch(diff);
      return { diff, count: patch.length, patch: stringifyExactJson(patch, 2), error: '' };
    } catch (error) {
      return { diff: null, error: (error as Error).message };
    }
  }, [left, right]);

  const patchCopy = useCopyToClipboard(result.patch ?? '');
  const merge = useCallback((node: DiffNode, intoLeft: boolean) => {
    if (!result.diff) return;
    const original = intoLeft ? result.diff.left : result.diff.right;
    const incoming = intoLeft ? node.right : node.left;
    if (original === undefined) return;
    try {
      const merged = incoming === undefined
        ? deleteValueAtPath(original, node.path)
        : setValueAtPath(original, node.path, incoming);
      setBeforeMerge({ left, right });
      (intoLeft ? setLeft : setRight)(stringifyExactJson(merged, 2));
    } catch (error) {
      notifyToast({ title: (error as Error).message, tone: 'error' });
    }
  }, [result.diff, left, right, setLeft, setRight]);

  const contextValue = useMemo<JsonDiffContextProps>(() => ({
    onMergeLeft: node => merge(node, true),
    onMergeRight: node => merge(node, false),
  }), [merge]);

  return <Card className="flex h-full min-h-0 flex-col"><CardContent className="min-h-0 flex-1 space-y-4 overflow-auto">
    <ReceiveJson value={{ left, right }} onAccept={({ text, side }) => { (side === 'right' ? setRight : setLeft)(text); setBeforeMerge(null); }} />
    <ContentToolbar onSample={() => { setLeft(sampleLeft); setRight(sampleRight); setBeforeMerge(null); }} onClear={() => { setLeft(''); setRight(''); setBeforeMerge(null); }} status="实时结构比较">
      <Button size="sm" variant="secondary" onClick={() => { setLeft(right); setRight(left); setBeforeMerge(null); }} disabled={!left && !right}>{tr("交换左右")}</Button>
      <Button size="sm" variant="ghost" disabled={!beforeMerge} onClick={() => { if (beforeMerge) { setLeft(beforeMerge.left); setRight(beforeMerge.right); setBeforeMerge(null); } }}>{tr("撤销上次合并")}</Button>
      <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={hideSame} onChange={event => setHideSame(event.target.checked)} />{tr("仅显示差异")}</label>
    </ContentToolbar>
    <div className="grid gap-4 lg:grid-cols-2"><ContentEditor label={tr("原始 JSON · 左侧")} value={left} onChange={value => { setLeft(value); setBeforeMerge(null); }} placeholder={tr("粘贴原始 JSON，键顺序和空白不影响比较。")} /><ContentEditor label={tr("修改 JSON · 右侧")} value={right} onChange={value => { setRight(value); setBeforeMerge(null); }} placeholder={tr("粘贴修改后的 JSON。")} /></div>
    {result.error && <p role="alert" className="status-error p-3 text-sm">{tr("JSON 解析失败：")}{result.error}</p>}
    <section className="tool-panel space-y-3 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="mr-auto text-sm font-semibold">{tr("结构化差异")}</h3>
        {result.diff && <span className="text-xs text-slate-500">{result.count}{tr("处变更")}</span>}
        <Button size="sm" variant="secondary" disabled={!result.diff} onClick={() => result.diff && patchCopy.copy(result.patch)}>{patchCopy.copied ? tr('已复制') : tr('复制 Patch')}</Button>
      </div>
      <details>
        <summary className="cursor-pointer text-sm font-medium">{tr("导出 JSON Patch · 左侧 → 右侧")}</summary>
        <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap font-mono text-xs">{result.diff ? result.patch : tr('先载入有效的 JSON')}</pre>
      </details>
      <JsonDiffContext.Provider value={contextValue}>
        {result.diff ? result.diff.kind === 'same' && hideSame
          ? <p className="py-8 text-center text-sm text-primary-700">{tr("两个 JSON 内容相同。")}</p>
          : <DiffTree node={result.diff} hideSame={hideSame} />
          : <p className="py-8 text-center text-sm text-slate-400">{tr("载入两份 JSON 后查看差异；每个节点可合并到任一侧。")}</p>}
      </JsonDiffContext.Provider>
    </section>
  </CardContent></Card>;
};
