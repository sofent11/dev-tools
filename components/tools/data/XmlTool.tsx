import { translateUi as tr, useLocaleRender } from '../../../src/i18n/render';
import { useDraftState } from '../shared/useDraftState';
import React, { useState } from 'react';
import { Card, CardContent } from '../../ui/Card';
import { Button } from '../../ui/Button';
import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { transformXml } from '../text/xmlCore';
import { ContentEditor, ContentToolbar } from '../shared/ContentWorkflow';

export const XmlTool: React.FC = () => {
  useLocaleRender();
  const [input, setInput] = useDraftState('XmlTool:input', '');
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
