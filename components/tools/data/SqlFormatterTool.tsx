import { translateUi as tr, useLocaleRender } from '../../../src/i18n/render';
import { collapseSqlWhitespace } from '../text/contentCore';
import { useDraftState } from '../shared/useDraftState';
import React, { useState } from 'react';
import { Minimize2, Wand2 } from 'lucide-react';
import { format as formatSql, supportedDialects, type SqlLanguage } from 'sql-formatter';
import { Card, CardContent } from '../../ui/Card';
import { Button } from '../../ui/Button';
import { ContentEditor, ContentToolbar, ContentOptions } from '../shared/ContentWorkflow';
import { Select } from '../../ui/ToolUi';

const sampleSql = `select u.id,u.name,count(o.id) as orders from users u left join orders o on o.user_id=u.id where u.created_at>='2026-01-01' group by u.id,u.name order by orders desc`;

export const SqlFormatterTool: React.FC = () => {
  useLocaleRender();
  const [input, setInput] = useDraftState('SqlFormatterTool:input', sampleSql);
  const [dialect, setDialect] = useState<SqlLanguage | 'sql'>('sql');
  const [keywordCase, setKeywordCase] = useState<'preserve' | 'upper' | 'lower'>('upper');
  const [output, setOutput] = useState('');
  const [error, setError] = useState('');
  const runFormat = () => {
    try {
      const formatted = formatSql(input, {
        language: dialect === 'sql' ? undefined : dialect,
        keywordCase,
      });
      setOutput(formatted);
      setError('');
    } catch (err) {
      setOutput('');
      setError((err as Error).message);
    }
  };

  const minify = () => {
    try { setOutput(collapseSqlWhitespace(input, dialect === 'mysql' || dialect === 'mariadb')); setError(''); }
    catch (error) { setOutput(''); setError((error as Error).message); }
  };

  const updateInput = (value: string) => { setInput(value); setOutput(''); setError(''); };
  return <Card className="flex h-full min-h-0 flex-col"><CardContent className="min-h-0 flex-1 space-y-4 overflow-auto">
    <ContentToolbar onSample={() => updateInput(sampleSql)} onClear={() => updateInput('')}><Button onClick={runFormat} disabled={!input.trim()} icon={<Wand2 className="h-4 w-4" />}>{tr("格式化")}</Button><Button variant="secondary" onClick={minify} disabled={!input.trim()} icon={<Minimize2 className="h-4 w-4" />}>{tr("压缩")}</Button><span className="text-xs text-slate-500">{dialect === 'sql' ? 'Standard SQL' : dialect}</span></ContentToolbar>
    <ContentOptions title={tr("数据库方言与格式选项")}><label className="flex flex-col gap-2 text-sm">{tr("数据库方言")}<Select value={dialect} onChange={event => { setDialect(event.target.value as SqlLanguage | 'sql'); setOutput(''); }}><option value="sql">Standard SQL</option>{supportedDialects.map(item => <option key={item} value={item}>{item}</option>)}</Select></label><label className="flex flex-col gap-2 text-sm">{tr("关键字大小写")}<Select value={keywordCase} onChange={event => { setKeywordCase(event.target.value as typeof keywordCase); setOutput(''); }}><option value="upper">UPPER</option><option value="lower">lower</option><option value="preserve">Preserve</option></Select></label></ContentOptions>
    <div className="grid gap-4 lg:grid-cols-2"><ContentEditor label={tr("输入 SQL")} value={input} onChange={updateInput} error={error} placeholder={tr("粘贴 SQL，选择数据库方言后格式化。")} /><ContentEditor label={tr("SQL 输出")} value={output} output placeholder={tr("格式化结果保留原始 SQL，便于核对。")} onUseResult={() => updateInput(output)} /></div>
  </CardContent></Card>;
};
