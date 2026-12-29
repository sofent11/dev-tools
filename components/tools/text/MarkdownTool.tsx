import { translateUi as tr, useLocaleRender } from '../../../src/i18n/render';
import React, { useMemo, useState } from 'react';
import { Card, CardContent } from '../../ui/Card';
import { Button } from '../../ui/Button';
import { marked } from 'marked';
import { sanitizeHtmlMarkup } from '../shared/sanitizeMarkup';
import { ScratchpadActionBar, ScratchpadPicker, isScratchpadTextLike } from '../shared/ScratchpadControls';
import { useScratchpadText } from '../shared/useScratchpadText';
import { ContentEditor, ContentToolbar } from '../shared/ContentWorkflow';

const markdownSample = '# Atelier\n\n把想法写成结构清晰的文档。\n\n- 编辑左侧内容\n- 实时检查预览\n- 复制生成的 HTML\n\n```typescript\nconst studio = "Atelier";\n```';
export const MarkdownTool: React.FC = () => {
  useLocaleRender();
  const { input, sensitive, updateInput, clear, load, stash } = useScratchpadText('MarkdownTool:input');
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
