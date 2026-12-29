import { translateUi as tr, useLocaleRender } from '../../src/i18n/render';
import { useDraftState } from './shared/useDraftState';
import React, { useMemo, useState } from 'react';
import { ArrowRightLeft } from 'lucide-react';
import { Card, CardContent } from '../ui/Card';
import { Button } from '../ui/Button';
import jsyaml from 'js-yaml';
import { csvToJson, jsonToCsv } from './data/csv';
import { parseNativeJson } from './data/jsonText';
import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { transformXml } from './text/xmlCore';
import { marked } from 'marked';
import { sanitizeHtmlMarkup } from './shared/sanitizeMarkup';
import { ScratchpadActionBar, ScratchpadPicker, isScratchpadTextLike } from './shared/ScratchpadControls';
import { useScratchpadText } from './shared/useScratchpadText';
import { ContentEditor, ContentToolbar, ContentOptions } from './shared/ContentWorkflow';

export const XmlTool: React.FC = () => {
  useLocaleRender();
  const [input, setInput] = useDraftState('components/tools/FormatTools.tsx:XmlTool:input', '');
  const [output, setOutput] = useState('');
  const [mode, setMode] = useState('format');
  const [error, setError] = useState<string | null>(null);
  const updateInput = (value: string) => { setInput(value); setOutput(''); setError(null); };
  const run = () => {
    try {
      if (input.length > 1024 * 1024) throw new Error('XML input limit: 1 MB');
      const valid = XMLValidator.validate(input);
      if (valid !== true) throw new Error(`${valid.err.msg} (line ${valid.err.line})`);
      if (mode === 'json') {
        const obj = new XMLParser({ removeNSPrefix: false, ignoreAttributes: false, trimValues: false, parseTagValue: false, parseAttributeValue: false }).parse(input);
        setOutput(JSON.stringify(obj, null, 2));
      } else setOutput(transformXml(input, mode === 'format'));
      setError(null);
    } catch (e) { setOutput(''); setError((e as Error).message); }
  };
  return <Card className="flex h-full min-h-0 flex-col"><CardContent className="min-h-0 flex-1 space-y-4 overflow-auto">
    <ContentToolbar onSample={() => updateInput('<project name="Atelier"><tool>JSON</tool><tool>Markdown</tool></project>')} onClear={() => updateInput('')}>
      <label className="flex items-center gap-2 text-sm">{tr("处理方式")}<select className="rounded-lg border p-2" value={mode} onChange={event => { setMode(event.target.value); setOutput(''); setError(null); }}><option value="format">{tr("格式化 XML")}</option><option value="minify">{tr("压缩 XML")}</option><option value="json">XML → JSON</option></select></label>
      <Button onClick={run} disabled={!input.trim()}>{tr("开始处理")}</Button>
    </ContentToolbar>
    {mode === 'json' && <p className="text-xs text-slate-500">{tr("同名 XML 节点会合并为数组，混合文本和交错节点的顺序可能改变。")}</p>}
    <div className="grid gap-4 lg:grid-cols-2"><ContentEditor label={tr("XML 输入")} value={input} onChange={updateInput} error={error} placeholder={tr("粘贴 XML；属性和命名空间会保留。")} /><ContentEditor label={mode === 'json' ? tr('JSON 输出') : tr('XML 输出')} value={output} output placeholder={tr("选择处理方式后生成结果。")} onUseResult={mode === 'json' ? undefined : () => updateInput(output)} /></div>
  </CardContent></Card>;
};

const DataConverter: React.FC<{ kind: 'yaml' | 'csv' }> = ({ kind }) => {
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
      if (toJson && kind === 'yaml') setOutput(JSON.stringify(jsyaml.load(input), null, 2) ?? 'null');
      else if (!toJson && kind === 'yaml') setOutput(jsyaml.dump(parseNativeJson(input)));
      else setOutput(toJson ? csvToJson(input, header, delimiter) : jsonToCsv(input, delimiter));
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
export const YamlTool: React.FC = () => { useLocaleRender(); return (<DataConverter kind="yaml" />); };
export const CsvTool: React.FC = () => { useLocaleRender(); return (<DataConverter kind="csv" />); };

const markdownSample = '# Atelier\n\n把想法写成结构清晰的文档。\n\n- 编辑左侧内容\n- 实时检查预览\n- 复制生成的 HTML\n\n```typescript\nconst studio = "Atelier";\n```';
export const MarkdownTool: React.FC = () => {
  useLocaleRender();
  const { input, sensitive, updateInput, clear, load, stash } = useScratchpadText('components/tools/FormatTools.tsx:MarkdownTool:input');
  const [view, setView] = useState<'preview' | 'source'>('preview');
  const html = useMemo(() => sanitizeHtmlMarkup(marked.parse(input, { async: false })), [input]);
  const stashHtml = async () => {
    await stash({ name: `markdown_preview_${Date.now()}.html`, content: html, type: 'text', mimeType: 'text/html', sourceTool: 'Markdown 预览' }, 'HTML 预览已送入暂存箱');
  };
  return <Card className="flex h-full min-h-0 flex-col"><CardContent className="min-h-0 flex-1 space-y-4 overflow-auto">
    <ContentToolbar onSample={() => updateInput(markdownSample, false)} onClear={clear} status={sensitive ? tr("敏感内容和处理结果仅限当前标签页，刷新后清除。") : tr("实时预览")}>
      <div className="flex rounded-lg border p-1"><Button size="sm" variant={view === 'preview' ? 'primary' : 'ghost'} onClick={() => setView('preview')}>{tr("预览")}</Button><Button size="sm" variant={view === 'source' ? 'primary' : 'ghost'} onClick={() => setView('source')}>{tr("HTML 源码")}</Button></div>
    </ContentToolbar>
    <div className="grid gap-4 lg:grid-cols-2">
      <ContentEditor label={tr("Markdown 输入")} value={input} onChange={updateInput} placeholder={tr("开始写作，或载入示例查看标题、列表与代码块。")} />
      <ContentEditor label={view === 'preview' ? tr('渲染预览') : tr('HTML 输出')} value={html} output actions={<Button size="xs" variant="secondary" onClick={stashHtml} disabled={!html}>{tr("暂存 HTML")}</Button>}>
        {view === 'preview' ? <div className="min-h-64 overflow-auto rounded-lg border border-slate-200 bg-white p-6">{input ? <div className="prose prose-sm max-w-none" dangerouslySetInnerHTML={{ __html: html }} /> : <div className="flex min-h-52 items-center justify-center text-sm text-slate-400">{tr("在左侧输入 Markdown，即时查看排版效果。")}</div>}</div> : null}
      </ContentEditor>
    </div>
    <details><summary className="cursor-pointer text-xs text-slate-500">{tr("从暂存箱载入")}</summary><ScratchpadActionBar className="mt-2"><ScratchpadPicker label={tr("载入 Markdown")} placeholder={tr("从暂存箱载入 Markdown...")} filter={isScratchpadTextLike} onLoad={load} /></ScratchpadActionBar></details>
  </CardContent></Card>;
};
