import { ReceiveJson } from '../shared/JsonTransfer';
import { translateUi as tr, useLocaleRender } from '../../../src/i18n/render';
import { useDraftState } from '../shared/useDraftState';
import React, { useState, useEffect, useRef } from 'react';
import { Check, Wand2 } from 'lucide-react';
import { runWorkerTask } from '../shared/workerTask';
import { Card, CardContent } from '../../ui/Card';
import { Button } from '../../ui/Button';
import { ContentEditor, ContentToolbar } from '../shared/ContentWorkflow';

// --- JSON Schema Generator & Local Validator ---
const defaultJsonSample = `{
  "id": 1,
  "name": "Leanne Graham",
  "email": "Sincere@april.biz",
  "address": {
    "street": "Kulas Light",
    "city": "Gwenborough"
  },
  "tags": ["developer", "curious"],
  "active": true
}`;

const defaultSchemaSample = `{
  "type": "object",
  "properties": {
    "id": { "type": "integer" },
    "name": { "type": "string" },
    "email": { "type": "string" },
    "address": {
      "type": "object",
      "properties": {
        "street": { "type": "string" },
        "city": { "type": "string" }
      },
      "required": ["street", "city"]
    },
    "tags": {
      "type": "array",
      "items": { "type": "string" }
    },
    "active": { "type": "boolean" }
  },
  "required": ["id", "name", "email"]
}`;

export const JsonSchemaTool: React.FC = () => {
  useLocaleRender();
  const [jsonText, setJsonText] = useDraftState('JsonSchemaTool:jsonText', '');
  const [schemaText, setSchemaText] = useDraftState('JsonSchemaTool:schemaText', '');
  const [generationError, setGenerationError] = useState('');

  const [validationOutput, setValidationOutput] = useState<{
    status: 'idle' | 'valid' | 'invalid';
    errors: string[];
  }>({ status: 'idle', errors: [] });


  const schemaTask = useRef<AbortController | null>(null);
  const [schemaBusy, setSchemaBusy] = useState(false);
  useEffect(() => () => schemaTask.current?.abort(), []);
  const resetStatus = () => {
    schemaTask.current?.abort();
    schemaTask.current = null;
    setSchemaBusy(false);
    setValidationOutput({ status: 'idle', errors: [] });
    setGenerationError('');
  };
  const runSchema = async (action: 'generate' | 'validate') => {
    schemaTask.current?.abort();
    const controller = new AbortController();
    schemaTask.current = controller;
    setSchemaBusy(true);
    setGenerationError('');
    setValidationOutput({ status: 'idle', errors: [] });
    try {
      const result = await runWorkerTask<Record<string, unknown> | string[]>(
        new Worker(new URL('./schema.worker.ts', import.meta.url), { type: 'module' }),
        { action, json: jsonText, schema: schemaText }, { signal: controller.signal, timeoutMs: 2500 });
      if (controller.signal.aborted || schemaTask.current !== controller) return;
      if (action === 'generate') setSchemaText(JSON.stringify(result, null, 2));
      else {
        const errors = result as string[];
        setValidationOutput({ status: errors.length ? 'invalid' : 'valid', errors });
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        if (action === 'generate') setGenerationError((error as Error).message);
        else setValidationOutput({ status: 'invalid', errors: [(error as Error).message] });
      }
    } finally { if (schemaTask.current === controller) setSchemaBusy(false); }
  };
  const handleGenerateSchema = () => { void runSchema('generate'); };
  const handleValidate = () => { void runSchema('validate'); };
  return <Card className="flex h-full min-h-0 flex-col"><CardContent className="min-h-0 flex-1 space-y-4 overflow-auto">
    <ReceiveJson value={jsonText} onAccept={({ text }) => { setJsonText(text); resetStatus(); }} />
    <ContentToolbar onSample={() => { setJsonText(defaultJsonSample); setSchemaText(defaultSchemaSample); resetStatus(); }} onClear={() => { setJsonText(''); setSchemaText(''); resetStatus(); }}><Button onClick={handleGenerateSchema} disabled={schemaBusy || !jsonText.trim()} icon={<Wand2 className="h-4 w-4" />}>{tr("从样例生成 Schema")}</Button><Button variant="secondary" onClick={handleValidate} disabled={schemaBusy || !jsonText.trim() || !schemaText.trim()} icon={<Check className="h-4 w-4" />}>{tr("校验数据")}</Button>{schemaBusy && <Button variant="ghost" onClick={resetStatus}>{tr("取消任务")}</Button>}</ContentToolbar>
    <div className="grid gap-4 lg:grid-cols-2"><ContentEditor label={tr("JSON 数据")} value={jsonText} onChange={value => { setJsonText(value); resetStatus(); }} error={generationError} placeholder={tr("输入 JSON 样例生成 Schema，或配合已有 Schema 进行校验。")} /><ContentEditor label={tr("Schema 定义")} value={schemaText} onChange={value => { setSchemaText(value); resetStatus(); }} output placeholder={tr("从左侧样例生成，或粘贴已有 Schema。")} /></div>
    <section className="tool-panel p-4" aria-live="polite">{schemaBusy ? <p className="text-sm text-slate-500">{tr("正在处理 Schema，修改输入会取消当前任务…")}</p> : validationOutput.status === 'idle' ? <p className="text-sm text-slate-500">{tr("生成 Schema 后可以编辑规则，再运行校验。")}</p> : validationOutput.status === 'valid' ? <p className="text-sm font-medium text-emerald-700">{tr("支持的规则检查通过。")}</p> : <div role="alert"><p className="mb-2 text-sm font-semibold text-red-700">{validationOutput.errors.length}{tr("项校验问题")}</p><ul className="max-h-52 list-disc space-y-1 overflow-auto pl-5 font-mono text-xs text-red-700">{validationOutput.errors.map((error, index) => <li key={index}>{error}</li>)}</ul></div>}</section>
    <details className="text-xs text-slate-500"><summary className="cursor-pointer">{tr("本地校验支持范围")}</summary><p className="mt-2 leading-5">{tr("使用 AJV 校验 draft-07 Schema，包含格式、数值范围、枚举与组合规则。不支持的关键字会报错；混合数组按全部样例推断。输入上限 2 MB，单次任务最多 2.5 秒。")}</p></details>
  </CardContent></Card>;
};
