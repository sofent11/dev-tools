import { translateUi as tr, useLocaleRender } from '../../src/i18n/render';
import React, { useState } from 'react';
import { ArrowRightLeft } from 'lucide-react';
import { Card, CardContent } from '../ui/Card';
import { Button } from '../ui/Button';
import { ScratchpadActionBar, ScratchpadPicker, isScratchpadTextLike } from './shared/ScratchpadControls';
import { useScratchpadText } from './shared/useScratchpadText';
import { ContentEditor, ContentToolbar, ContentOptions } from './shared/ContentWorkflow';

interface ConverterProps {
  kind: 'yaml' | 'csv';
  read: (text: string, header: boolean, delimiter: string) => string;
  write: (text: string, delimiter: string) => string;
}

export const DataConverter: React.FC<ConverterProps> = ({ kind, read, write }) => {
  useLocaleRender();
  const [output, setOutput] = useState('');
  const [toJson, setToJson] = useState(true);
  const [header, setHeader] = useState(true);
  const [delimiter, setDelimiter] = useState('');
  const [error, setError] = useState<string | null>(null);
  const format = kind.toUpperCase();
  const { input, sensitive, updateInput, clear, load, stash } = useScratchpadText(
    `components/tools/FormatTools.tsx:DataConverter:input:${kind}`,
    () => { setOutput(''); setError(null); },
  );
  const run = () => {
    try {
      setOutput(toJson ? read(input, header, delimiter) : write(input, delimiter));
      setError(null);
    } catch (e) { setOutput(''); setError((e as Error).message); }
  };
  const sample = () => updateInput(!toJson ? '[{"name":"Atelier","version":1},{"name":"Studio","version":2}]' : kind === 'yaml' ? 'project: Atelier\nversion: 1\ntools:\n  - JSON\n  - Markdown' : 'name,version\nAtelier,1\nStudio,2', false);
  const stashOutput = async () => {
    await stash({ name: `${kind}_json_${Date.now()}.${toJson ? 'json' : kind}`, content: output, type: toJson ? 'json' : 'text', mimeType: toJson ? 'application/json' : kind === 'csv' ? 'text/csv' : 'text/yaml', sourceTool: `${format} ↔ JSON` }, '转换结果已送入暂存箱');
  };
  return <Card className="flex h-full min-h-0 flex-col"><CardContent className="min-h-0 flex-1 space-y-4 overflow-auto">
    <ContentToolbar onSample={sample} onClear={clear} status={sensitive ? tr("敏感内容和处理结果仅限当前标签页，刷新后清除。") : undefined}>
      <div className="flex rounded-lg border p-1"><Button size="sm" variant={toJson ? 'primary' : 'ghost'} onClick={() => { setToJson(true); setOutput(''); setError(null); }}>{format} → JSON</Button><Button size="sm" variant={!toJson ? 'primary' : 'ghost'} onClick={() => { setToJson(false); setOutput(''); setError(null); }}>JSON → {format}</Button></div>
      <Button onClick={run} disabled={!input.trim()}>{tr("转换")}</Button>
      <Button size="sm" variant="secondary" onClick={() => { updateInput(output); setToJson(!toJson); }} disabled={!output} icon={<ArrowRightLeft className="h-4 w-4" />}>{tr("反向转换")}</Button>
    </ContentToolbar>
    {kind === 'csv' && !toJson && <p className="text-xs text-slate-500">{tr("对象数组使用全部字段作为表头。缺失值与 null 输出为空单元格，二维数组按原行导出。")}</p>}
    {kind === 'csv' && <ContentOptions><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={header} onChange={event => { setHeader(event.target.checked); setOutput(''); setError(null); }} disabled={!toJson} />{tr("首行作为字段名")}</label><label className="flex items-center gap-2 text-sm">{tr("分隔符")}<select className="rounded border p-2" value={delimiter} onChange={event => { setDelimiter(event.target.value); setOutput(''); setError(null); }}><option value="">{tr("自动检测")}</option><option value=",">{tr("逗号")}</option><option value=";">{tr("分号")}</option><option value={'\t'}>Tab</option></select></label></ContentOptions>}
    <div className="grid gap-4 lg:grid-cols-2">
      <ContentEditor label={`${toJson ? format : 'JSON'} 输入`} value={input} onChange={updateInput} error={error} placeholder={`粘贴 ${toJson ? format : 'JSON'} 内容。`} />
      <ContentEditor label={`${toJson ? 'JSON' : format} 输出`} value={output} output placeholder={tr("转换结果可以复制、暂存或反向转换。")} actions={<Button size="xs" variant="secondary" onClick={stashOutput} disabled={!output}>{tr("暂存")}</Button>} />
    </div>
    <details><summary className="cursor-pointer text-xs text-slate-500">{tr("从暂存箱载入")}</summary><ScratchpadActionBar className="mt-2"><ScratchpadPicker label={`载入 ${format} / JSON`} placeholder={tr("从暂存箱载入...")} filter={isScratchpadTextLike} onLoad={load} /></ScratchpadActionBar></details>
  </CardContent></Card>;
};
