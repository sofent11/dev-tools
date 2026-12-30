import { translateUi as tr, useLocaleRender } from '../../../src/i18n/render';
import { useDraftState } from '../shared/useDraftState';
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Database, Play, Download, Upload } from 'lucide-react';
import { runWorkerTask } from '../shared/workerTask';
import type { SqliteResult } from './sqliteEngine';
import { Card, CardContent } from '../../ui/Card';
import { Button } from '../../ui/Button';
import { ContentToolbar } from '../shared/ContentWorkflow';
import { FieldLabel } from '../../ui/ToolUi';

type SqlExecResult = SqliteResult['results'][number];

// ================= SQLite WebAssembly Sandbox =================
const demoSql = 'SELECT * FROM users;';
export const SqliteSandboxTool: React.FC = () => {
  useLocaleRender();
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const [db, setDb] = useState<Uint8Array | null>(null);
  const [sql, setSql] = useDraftState('SqliteSandboxTool:sql', demoSql);
  // Only the fixed example may run automatically, never a restored user query.
  const [initialQuery] = useState(sql === demoSql ? demoSql : undefined);
  const sqlRevision = useRef(0);
  const userTask = useRef<AbortController | null>(null);
  const [queryResult, setQueryResult] = useState<SqlExecResult[] | null>(null);
  const [queryError, setQueryError] = useState('');
  const [queryHistory, setQueryHistory] = useState<string[]>([]);
  const [queryTime, setQueryTime] = useState<number | null>(null);
  const [databaseName, setDatabaseName] = useState('演示数据库');
  const [tables, setTables] = useState<SqliteResult['tables']>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const taskRef = useRef<AbortController | null>(null);
  const fileReadVersion = useRef(0);
  const execute = useCallback(async (snapshot?: Uint8Array, query?: string, nextName?: string) => {
    taskRef.current?.abort();
    const controller = new AbortController();
    taskRef.current = controller;
    const revision = sqlRevision.current;
    userTask.current = snapshot && query ? controller : null;
    setQueryResult(null);
    setQueryTime(null);
    const started = performance.now();
    setIsLoading(true);
    setQueryError('');
    setError('');
    try {
      const result = await runWorkerTask<SqliteResult>(
        new Worker(new URL('./sqlite.worker.ts', import.meta.url), { type: 'module' }),
        { snapshot, sql: query }, { signal: controller.signal, timeoutMs: 10000 });
      if (controller.signal.aborted) return;
      setDb(result.snapshot);
      setTables(result.tables);
      if (query && revision === sqlRevision.current) {
        setQueryResult(result.results);
        setQueryTime(performance.now() - started);
      }
      if (nextName) setDatabaseName(nextName);
      if (query) setQueryHistory(history => [query, ...history.filter(item => item !== query)].slice(0, 6));
    } catch (error) {
      if (!controller.signal.aborted) setQueryError((error as Error).message);
    } finally {
      if (taskRef.current === controller) {
        setIsLoading(false);
        taskRef.current = null;
        userTask.current = null;
      }
    }
  }, []);
  useEffect(() => {
    const reads = fileReadVersion;
    const version = reads.current;
    const timer = setTimeout(() => {
      if (reads.current === version) void execute(undefined, sqlRevision.current === 0 ? initialQuery : undefined);
    }, 0);
    return () => { clearTimeout(timer); taskRef.current?.abort(); reads.current++; };
  }, [execute, initialQuery]);
  const handleExecute = () => { if (db && !isLoading && sql.trim()) void execute(db, sql); };
  const handleExport = () => {
    if (!db || isLoading) return;
    const url = URL.createObjectURL(new Blob([new Uint8Array(db)], { type: 'application/x-sqlite3' }));
    const link = document.createElement('a');
    link.href = url; link.download = databaseName === '演示数据库' ? 'sandbox.sqlite' : databaseName; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const handleFileUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    event.target.value = '';
    if (file.size > 64 * 1024 * 1024) { setError('数据库大小上限为 64 MB。'); return; }
    const version = ++fileReadVersion.current;
    taskRef.current?.abort();
    taskRef.current = null;
    userTask.current = null;
    setIsLoading(true);
    setError('');
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (version === fileReadVersion.current) await execute(bytes, undefined, file.name);
    } catch (error) {
      if (version === fileReadVersion.current) { setError((error as Error).message); setIsLoading(false); }
    }
  };
  const cancelTask = () => {
    fileReadVersion.current++;
    taskRef.current?.abort();
    setIsLoading(false);
    setQueryError('任务已取消；上次完成的数据库已保留。');
  };
  const editSql = (next: string) => {
    sqlRevision.current++;
    setSql(next);
    setQueryResult(null);
    setQueryTime(null);
    setQueryError('');
    if (userTask.current) cancelTask();
  };
  return (
    <Card className="flex h-full flex-col">
      <CardContent className="grid min-h-0 flex-1 gap-4 overflow-auto lg:grid-rows-[auto_minmax(0,1fr)] lg:grid-cols-[16rem_minmax(0,1fr)]">
        <div className="lg:col-span-2">
          <ContentToolbar status={<><span data-i18n-skip>{databaseName === '演示数据库' ? tr('演示数据库') : databaseName}</span> · {tables.length} {tr('张表')}</>}>
            <input type="file" accept=".sqlite,.db,.sqlite3" ref={fileInputRef} onChange={handleFileUpload} className="hidden" />
            <Button size="sm" variant="secondary" icon={<Upload className="h-4 w-4" />} onClick={() => fileInputRef.current?.click()}>{tr("导入数据库")}</Button>
            <Button size="sm" variant="secondary" icon={<Download className="h-4 w-4" />} onClick={handleExport} disabled={!db || isLoading}>{tr("导出数据库")}</Button>
          {isLoading ? <Button size="sm" variant="ghost" onClick={cancelTask}>{tr("取消任务")}</Button> : <Button size="sm" variant="ghost" onClick={() => { fileReadVersion.current++; void execute(undefined, sql === demoSql ? demoSql : undefined, '演示数据库'); }}>{tr("载入演示库")}</Button>}
          </ContentToolbar>
          <p className="mt-3 text-xs leading-5 text-slate-500">{tr("本地 SQLite Worker：任务最多 10 秒，数据库最多 64 MB，结果最多 1,000 行 / 2 MB。失败或取消会保留上次完成的数据库。")}</p>
        </div>
        {/* Left column: Schema Browser & Boilerplates */}
        <div className="flex flex-col gap-4 lg:border-r border-slate-200 dark:border-slate-800 lg:pr-4 overflow-auto">
          <div>
            <h4 className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-2 flex items-center gap-1.5">
              <Database className="w-3.5 h-3.5" />
              <span>{tr("数据表 Schema (")}{tables.length})</span>
            </h4>
            {tables.length === 0 ? (
              <div className="text-xs text-slate-400 italic">{tr("暂无自定义表")}</div>
            ) : (
              <div className="space-y-3">
                {tables.map(t => (
                  <div key={t.name} className="tool-panel p-2.5 rounded-lg text-xs">
                    <button type="button" className="mb-1 flex min-h-8 w-full items-center justify-between gap-2 text-left font-mono font-semibold text-primary-700" onClick={() => editSql(`SELECT * FROM "${t.name.replace(/"/g, '""')}" LIMIT 100;`)}><span>{t.name}</span><span className="text-[10px]">{tr("查看数据 →")}</span></button>
                    <div className="space-y-1 font-mono text-[10px] text-slate-500">
                      {t.columns.map(c => (
                        <div key={c.name} className="flex justify-between">
                          <span>{c.name}</span>
                          <span className="text-primary-600 font-semibold">{c.type}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <details className="border-t border-slate-200 pt-3">
            <summary className="mb-2 cursor-pointer text-xs font-semibold text-slate-500">{tr("快速测试 SQL")}</summary>
            <div className="space-y-2">
              <button
                onClick={() => editSql("SELECT * FROM users;")}
                className="w-full text-left text-xs p-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-primary-400 transition-all font-mono"
              >{tr("查询用户表 (SELECT)")}</button>
              <button
                onClick={() =>
                  editSql(
                    `SELECT u.name, COUNT(l.id) AS log_count\nFROM users u\nLEFT JOIN logs l ON l.user_id = u.id\nGROUP BY u.id;`
                  )
                }
                className="w-full text-left text-xs p-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-primary-400 transition-all font-mono"
              >{tr("多表关联聚合 (JOIN)")}</button>
              <button
                onClick={() =>
                  editSql(
                    `INSERT INTO users (name, email, role) VALUES ('Dave Brown', 'dave@dev.com', 'Manager');\nSELECT * FROM users;`
                  )
                }
                className="w-full text-left text-xs p-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-primary-400 transition-all font-mono"
              >{tr("写入新记录 (INSERT)")}</button>
            </div>
          </details>
        </div>

        {/* Right column: Terminal & Output */}
        <div className="flex flex-col gap-4 min-h-0 min-w-0 flex-1 overflow-auto">
          {isLoading && (
            <div className="p-3 bg-blue-50 text-blue-700 rounded-xl text-xs flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-blue-500 animate-pulse" />
              <span>{tr("正在本地执行 SQLite 任务…")}</span>
            </div>
          )}

          {error && (
            <div role="alert" className="p-3 bg-rose-50 text-rose-700 border border-rose-200 rounded-xl text-xs">
              {error}
            </div>
          )}

          {queryHistory.length > 0 && <details className="tool-panel p-3"><summary className="cursor-pointer text-xs font-medium">{tr("最近执行 ·")}{queryHistory.length}</summary><div className="mt-2 space-y-2">{queryHistory.map((query, index) => <button key={index} type="button" className="block w-full truncate rounded border p-2 text-left font-mono text-xs text-slate-500 hover:border-primary-300" onClick={() => editSql(query)}>{query}</button>)}</div></details>}
          {/* Terminal input */}
          <div className="flex flex-col shrink-0 gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <FieldLabel htmlFor="sqlite-query" hint="⌘ / Ctrl + Enter">{tr("SQL 查询终端")}</FieldLabel>
              <Button size="sm" variant="ghost" onClick={() => editSql('')}>{tr("清空查询")}</Button>
              <Button
                size="sm"
                onClick={handleExecute}
                disabled={!db || isLoading || !sql.trim()}
                icon={<Play className="w-4 h-4" />}
              >{tr("执行 SQL (Ctrl+Enter)")}</Button>
            </div>
            <textarea id="sqlite-query"
              aria-label={tr("SQL 查询终端")}
              placeholder={tr("输入 SQL，按 ⌘ / Ctrl + Enter 执行。")}
              className="w-full min-h-28 h-[clamp(7rem,20vh,20rem)] resize-y p-3 font-mono text-xs bg-slate-950 text-emerald-400 rounded-xl border border-slate-800 focus:outline-none focus:border-emerald-500 leading-relaxed"
              value={sql}
              onChange={e => editSql(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                  e.preventDefault();
                  handleExecute();
                }
              }}
            />
          </div>

          {/* Query Results / Terminal output */}
          <div className="flex-1 min-h-44 flex flex-col gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2"><FieldLabel>{tr("运行结果")}</FieldLabel>{queryResult && <span className="text-xs text-slate-500" aria-live="polite">{queryResult.reduce((count, result) => count + result.values.length, 0)}{tr("行 ·")}{queryTime === null ? tr('就绪') : `${queryTime.toFixed(1)} ms`}</span>}</div>

            {queryError && (
              <div role="alert" className="p-3.5 bg-rose-50 dark:bg-rose-950/20 border border-rose-200 dark:border-rose-900/40 rounded-xl text-rose-800 dark:text-rose-400 text-xs font-mono">{tr("🔴 SQL 语法或执行错误:")}{queryError}
              </div>
            )}

            {!isLoading && !queryError && !queryResult && (
              <div className="flex-1 rounded-xl border border-dashed border-slate-200 dark:border-slate-800 flex items-center justify-center text-xs text-slate-400">{tr("等待 SQL 查询运行...")}</div>
            )}

            {!queryError && queryResult && queryResult.length === 0 && (
              <div className="flex-1 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/10 flex items-center justify-center text-xs text-slate-500">{tr("语句成功执行，影响了数据但没有结果集返回。")}</div>
            )}

            {!queryError && queryResult && queryResult.length > 0 && (
              <div className="flex-1 overflow-auto border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-950 shadow-inner">
                {queryResult.map((resultBlock, blockIdx) => (
                  <table key={blockIdx} className="min-w-full border-collapse text-left text-xs font-mono">
                    <thead>
                      <tr className="bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-850">
                        {resultBlock.columns.map((col: string, colIdx: number) => (
                          <th key={colIdx} className="px-4 py-2 text-slate-600 dark:text-slate-400 font-bold border-r border-slate-200 dark:border-slate-800 last:border-r-0">
                            {col}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {resultBlock.values.map((row, rowIdx) => (
                        <tr key={rowIdx} className="border-b border-slate-100 dark:border-slate-900 hover:bg-slate-50/50 dark:hover:bg-slate-900/30 last:border-b-0">
                          {row.map((val, valIdx) => (
                            <td key={valIdx} className="px-4 py-2 text-slate-800 dark:text-slate-200 border-r border-slate-100 dark:border-slate-900 last:border-r-0 break-all">
                              {val === null ? <em className="text-slate-400">NULL</em> : String(val)}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ))}
              </div>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  );
};
