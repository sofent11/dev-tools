import { useDraftState } from './shared/useDraftState';
import { translateUi as tr, useLocaleRender } from '../../src/i18n/render';
import React, { useCallback, useState, useEffect, useRef } from 'react';
import { Globe, Send, Info, AlertTriangle, Plus, Trash2, ShieldCheck, Copy, Check, Activity, Play, Pause, Wifi } from 'lucide-react';
import { Card, CardContent, CardHeader } from '../ui/Card';
import { Button } from '../ui/Button';
import { FieldLabel, Textarea } from '../ui/ToolUi';
import { useCopyToClipboard } from './shared/useCopyToClipboard';
import { notifyToast } from './shared/notifyToast';
import { parseCurlCommand, parseFormBodyLines, type RequestBodyMode } from './network/curlParser';
import { useI18n } from '../../src/i18n';

export { parseCurlCommand } from './network/curlParser';

// --- HTTP Request Builder (Simplified) ---

interface MockRule {
    id: string;
    path: string;
    status: number;
    body: string;
    delay: number;
}

type MockMessageHandler = ((event: MessageEvent) => void) | null;

class MockWebSocket {
    url: string;
    readyState: number = WebSocket.CONNECTING;
    onopen: (() => void) | null = null;
    onmessage: MockMessageHandler = null;
    onerror: (() => void) | null = null;
    onclose: ((event: CloseEvent) => void) | null = null;
    private timeouts: Array<ReturnType<typeof setTimeout>> = [];

    constructor(url: string) {
        this.url = url;
        this.schedule(() => {
            if (this.readyState !== WebSocket.CONNECTING) return;
            this.readyState = WebSocket.OPEN;
            this.onopen?.();
        }, 400);
    }

    private schedule(callback: () => void, delay: number) {
        const timeout = setTimeout(() => {
            this.timeouts = this.timeouts.filter(item => item !== timeout);
            callback();
        }, delay);
        this.timeouts.push(timeout);
    }

    send(data: string) {
        if (this.readyState !== WebSocket.OPEN) return;

        this.schedule(() => {
            if (this.readyState !== WebSocket.OPEN) return;
            let responseText = `[Mock Server Response to "${data}"]`;
            if (data.toLowerCase().includes('ping') || data.toLowerCase().includes('heartbeat')) {
                responseText = 'pong';
            } else {
                responseText = JSON.stringify({
                    status: 'ok',
                    timestamp: Date.now(),
                    received: data,
                    note: '这是本地 Mock 仿真服务器自动响应。'
                }, null, 2);
            }

            if (this.onmessage) {
                this.onmessage(new MessageEvent('message', { data: responseText }));
            }
        }, 300);
    }

    close() {
        this.timeouts.forEach(timeout => clearTimeout(timeout));
        this.timeouts = [];
        if (this.readyState === WebSocket.CLOSED) return;
        this.readyState = WebSocket.CLOSED;
        if (this.onclose) {
            this.onclose(new CloseEvent('close', { code: 1000, reason: 'Mock connection closed' }));
        }
    }
}

class MockEventSource {
    url: string;
    onmessage: MockMessageHandler = null;
    onerror: (() => void) | null = null;
    listeners: Record<string, Array<(event: MessageEvent) => void>> = {};
    timer: ReturnType<typeof setInterval> | null = null;

    constructor(url: string) {
        this.url = url;
        let count = 0;
        this.timer = setInterval(() => {
            count++;
            const data = JSON.stringify({
                event: 'mock-stream',
                id: count,
                value: `流式数据块 #${count}`,
                timestamp: new Date().toLocaleTimeString(),
                desc: '此消息由本地 SSE 仿真服务器持续推送。'
            }, null, 2);

            if (this.onmessage) {
                this.onmessage(new MessageEvent('message', { data }));
            }

            if (this.listeners.ping) {
                this.listeners.ping.forEach(callback => {
                    callback(new MessageEvent('ping', { data: `[心跳] #${count}` }));
                });
            }
        }, 2000);
    }

    addEventListener(event: string, callback: (event: MessageEvent) => void) {
        if (!this.listeners[event]) this.listeners[event] = [];
        this.listeners[event].push(callback);
    }

    close() {
        if (this.timer) {
            clearInterval(this.timer);
            this.timer = null;
        }
    }
}

export const HttpBuilderTool: React.FC = () => {
  useLocaleRender();
    const [request, setRequest] = useDraftState('http:request', {
        method: 'GET', url: '', headers: '{\n  "Content-Type": "application/json"\n}',
        body: '', bodyMode: 'raw' as RequestBodyMode,
    });
    const { method, url, headers, body, bodyMode } = request;
    const [response, setResponse] = useState('');
    const { copied: responseCopied, copy: copyResponse } = useCopyToClipboard(response);
    const [loading, setLoading] = useState(false);
    const requestRef = useRef<AbortController | null>(null);
    useEffect(() => () => { const controller = requestRef.current; requestRef.current = null; controller?.abort(); }, []);
    const [showCurlModal, setShowCurlModal] = useState(false);
    const [curlInput, setCurlInput] = useDraftState("components/tools/NetworkTools.tsx:HttpBuilderTool:curlInput", '');

    // Code snippet exporter states
    const [resTab, setResTab] = useState<'response' | 'export'>('response');
    const [exportLang, setExportLang] = useState<'fetch' | 'axios' | 'curl' | 'python' | 'go' | 'java'>('fetch');
    const [copiedSnippet, setCopiedSnippet] = useState(false);

    const handleCopySnippet = async (snippet: string) => {
        try { await navigator.clipboard.writeText(snippet); } catch (error) { notifyToast({ title: tr('复制失败'), description: (error as Error).message, tone: 'error' }); return; }
        setCopiedSnippet(true);
        setTimeout(() => setCopiedSnippet(false), 1500);
    };

    const invalidateResponse = () => {
        requestRef.current?.abort();
        requestRef.current = null;
        setLoading(false);
        setResponse('');
        setCopiedSnippet(false);
        setShowCorsAlert(false);
    };

    const editRequest = (changes: Partial<typeof request>) => {
        invalidateResponse();
        setRequest(previous => ({ ...previous, ...changes }));
    };

    const handleImportCurl = () => {
        if (!curlInput.trim()) return;
        try {
            editRequest(parseCurlCommand(curlInput));
            setShowCurlModal(false);
            setCurlInput('');
        } catch (e) {
            notifyToast({ title: 'cURL 解析失败', description: (e as Error).message, tone: 'error' });
        }
    };

    const getCodeSnippet = () => {
        let parsedHeaders: Record<string, string> = {};
        try {
            parsedHeaders = JSON.parse(headers || '{}');
            if (!parsedHeaders || Array.isArray(parsedHeaders) || typeof parsedHeaders !== 'object' || Object.values(parsedHeaders).some(value => typeof value !== 'string')) return '// '+tr('请求头必须是 JSON 对象，且所有值为字符串。');
        } catch { return '// '+tr('请求头 JSON 无效，请修正后导出。'); }

        const hasFormBody = method !== 'GET' && method !== 'HEAD' && bodyMode === 'form-data' && body.trim();
        const hasRawBody = method !== 'GET' && method !== 'HEAD' && bodyMode === 'raw' && body;
        const formEntries = hasFormBody ? parseFormBodyLines(body) : [];
        const normalizedHeaders = { ...parsedHeaders };
        delete normalizedHeaders['content-length'];
        if (hasFormBody) {
            delete normalizedHeaders['Content-Type'];
            delete normalizedHeaders['content-type'];
        }
        const targetUrl = url || 'https://api.example.com/data';

        switch (exportLang) {
            case 'fetch': {
                let optsStr = `{\n  method: '${method}',\n`;
                if (Object.keys(normalizedHeaders).length > 0) {
                    optsStr += `  headers: ${JSON.stringify(normalizedHeaders, null, 4).replace(/\n/g, '\n  ')},\n`;
                }
                if (hasFormBody) {
                    optsStr += `  body: formData,\n`;
                } else if (hasRawBody) {
                    try {
                        const parsedBody = JSON.parse(body);
                        optsStr += `  body: JSON.stringify(${JSON.stringify(parsedBody, null, 4).replace(/\n/g, '\n  ')}),\n`;
                    } catch {
                        optsStr += `  body: ${JSON.stringify(body)},\n`;
                    }
                }
                if (optsStr.endsWith(',\n')) optsStr = optsStr.slice(0, -2) + '\n';
                optsStr += '}';
                const formPrefix = hasFormBody
                    ? `const formData = new FormData();\n${formEntries.map(([k, v]) => `formData.append(${JSON.stringify(k)}, ${JSON.stringify(v)});`).join('\n')}\n\n`
                    : '';
                return `${formPrefix}fetch(${JSON.stringify(targetUrl)}, ${optsStr})\n  .then(res => res.json())\n  .then(data => console.log(data))\n  .catch(err => console.error(err));`;
            }
            case 'axios': {
                let configStr = `{\n  method: '${method.toLowerCase()}',\n  url: ${JSON.stringify(targetUrl)},\n`;
                if (Object.keys(normalizedHeaders).length > 0) {
                    configStr += `  headers: ${JSON.stringify(normalizedHeaders, null, 4).replace(/\n/g, '\n  ')},\n`;
                }
                if (hasFormBody) {
                    configStr += `  data: formData,\n`;
                } else if (hasRawBody) {
                    try {
                        const parsedBody = JSON.parse(body);
                        configStr += `  data: ${JSON.stringify(parsedBody, null, 4).replace(/\n/g, '\n  ')},\n`;
                    } catch {
                        configStr += `  data: ${JSON.stringify(body)},\n`;
                    }
                }
                if (configStr.endsWith(',\n')) configStr = configStr.slice(0, -2) + '\n';
                configStr += '}';
                const formPrefix = hasFormBody
                    ? `import axios from 'axios';\n\nconst formData = new FormData();\n${formEntries.map(([k, v]) => `formData.append(${JSON.stringify(k)}, ${JSON.stringify(v)});`).join('\n')}\n\n`
                    : `import axios from 'axios';\n\n`;
                return `${formPrefix}axios(${configStr})\n  .then(res => {\n    console.log(res.data);\n  })\n  .catch(err => {\n    console.error(err);\n  });`;
            }
            case 'curl': {
                const quoteShell = (value: string) => "'" + value.replace(/'/g, "'\\''") + "'";
                let curl = `curl -X ${method} ${quoteShell(targetUrl)}`;
                Object.entries(normalizedHeaders).forEach(([k, v]) => {
                    curl += ` \\\n  -H ${quoteShell(`${k}: ${v}`)}`;
                });
                if (hasFormBody) {
                    formEntries.forEach(([k, v]) => {
                        curl += ` \\\n  -F ${quoteShell(`${k}=${v}`)}`;
                    });
                } else if (hasRawBody) {
                    curl += ` \\\n  -d '${body.replace(/'/g, "'\\''")}'`;
                }
                return curl;
            }
            case 'python': {
                let code = `import requests\nimport json\n\nurl = ${JSON.stringify(targetUrl)}\n`;
                if (Object.keys(normalizedHeaders).length > 0) {
                    code += `headers = ${JSON.stringify(normalizedHeaders, null, 4)}\n`;
                } else {
                    code += `headers = {}\n`;
                }
                if (hasFormBody) {
                    code += `data = ${JSON.stringify(formEntries, null, 4)}\n`;
                    code += `response = requests.${method.toLowerCase()}(url, headers=headers, data=data)\n`;
                } else if (hasRawBody) {
                    try {
                        const parsedBody = JSON.parse(body);
                        code += `data = json.loads(${JSON.stringify(JSON.stringify(parsedBody))})\n`;
                        code += `response = requests.${method.toLowerCase()}(url, headers=headers, json=data)\n`;
                    } catch {
                        code += `data = ${JSON.stringify(body)}\n`;
                        code += `response = requests.${method.toLowerCase()}(url, headers=headers, data=data)\n`;
                    }
                } else {
                    code += `response = requests.${method.toLowerCase()}(url, headers=headers)\n`;
                }
                code += `print(response.status_code)\nprint(response.json())`;
                return code;
            }
            case 'go': {
                let headersCode = '';
                Object.entries(normalizedHeaders).forEach(([k, v]) => {
                    headersCode += `\treq.Header.Add(${JSON.stringify(k)}, ${JSON.stringify(v)})\n`;
                });

                let bodyReader = 'nil';
                let importBody = '';
                let bodyDef = '';
                if (hasFormBody) {
                    importBody = '\n\t"bytes"\n\t"mime/multipart"';
                    bodyDef = `\tvar payload bytes.Buffer\n\twriter := multipart.NewWriter(&payload)\n${formEntries.map(([k, v]) => `\t_ = writer.WriteField(${JSON.stringify(k)}, ${JSON.stringify(v)})\n`).join('')}\twriter.Close()\n`;
                    bodyReader = '&payload';
                    headersCode = `\treq.Header.Set("Content-Type", writer.FormDataContentType())\n${headersCode}`;
                } else if (hasRawBody) {
                    importBody = '\n\t"strings"';
                    bodyDef = `\tpayload := strings.NewReader(${JSON.stringify(body)})\n`;
                    bodyReader = 'payload';
                }

                return `package main\n\nimport (\n\t"fmt"\n\t"io"\n\t"net/http"${importBody}\n)\n\nfunc main() {\n\turl := ${JSON.stringify(targetUrl)}\n${bodyDef}\treq, _ := http.NewRequest("${method}", url, ${bodyReader})\n${headersCode}\n\tclient := &http.Client{}\n\tresp, err := client.Do(req)\n\tif err != nil {\n\t\tpanic(err)\n\t}\n\tdefer resp.Body.Close()\n\n\tbody, _ := io.ReadAll(resp.Body)\n\tfmt.Println(resp.Status)\n\tfmt.Println(string(body))\n}`;
            }
            case 'java': {
                let headersCode = '';
                Object.entries(normalizedHeaders).forEach(([k, v]) => {
                    headersCode += `      .addHeader(${JSON.stringify(k)}, ${JSON.stringify(v)})\n`;
                });

                let bodyCode = '';
                if (hasFormBody) {
                    bodyCode = `    RequestBody body = new MultipartBody.Builder()\n` +
                               `      .setType(MultipartBody.FORM)\n` +
                               `${formEntries.map(([k, v]) => `      .addFormDataPart(${JSON.stringify(k)}, ${JSON.stringify(v)})\n`).join('')}` +
                               `      .build();\n`;
                } else if (hasRawBody) {
                    bodyCode = `    MediaType mediaType = MediaType.parse(${JSON.stringify(parsedHeaders['Content-Type'] || 'application/json')});\n` +
                               `    RequestBody body = RequestBody.create(mediaType, ${JSON.stringify(body)});\n`;
                } else {
                    bodyCode = ['POST', 'PUT', 'PATCH'].includes(method) ? `    RequestBody body = RequestBody.create(null, "");\n` : `    RequestBody body = null;\n`;
                }

                const reqBodyArg = (method === 'GET' || method === 'HEAD') ? '' : 'body';
                const methodCall = `      .method("${method}", ${reqBodyArg ? 'body' : 'null'})\n`;

                return `import okhttp3.*;\nimport java.io.IOException;\n\npublic class HttpClient {\n  public static void main(String[] args) throws IOException {\n    OkHttpClient client = new OkHttpClient().newBuilder().build();\n${bodyCode}    Request request = new Request.Builder()\n      .url(${JSON.stringify(targetUrl)})\n${methodCall}${headersCode}      .build();\n    try (Response response = client.newCall(request).execute()) {\n      System.out.println(response.code());\n      System.out.println(response.body().string());\n    }\n  }\n}`;
            }
            default:
                return '';
        }
    };

    // CORS Proxy States
    const [useProxy, setUseProxy] = useState(false);
    const [proxyUrl, setProxyUrl] = useState('https://api.allorigins.win/raw?url=');
    const [showCorsAlert, setShowCorsAlert] = useState(false);

    // Mock API Sandbox States
    const [mockEnabled, setMockEnabled] = useState(false);
    const [mockRules, setMockRules] = useState<MockRule[]>([
        { id: '1', path: '/api/v1/user', status: 200, body: '{\n  "status": "success",\n  "data": {\n    "name": "Antigravity",\n    "role": "AI Architect"\n  }\n}', delay: 200 }
    ]);

    const fetchWithLocalMock = async (targetUrl: string, options: RequestInit) => {
        if (mockEnabled) {
            const matched = mockRules.find(rule => rule.path && targetUrl.includes(rule.path));
            if (matched) {
                if (!Number.isInteger(matched.status) || matched.status < 200 || matched.status > 599) throw new Error(tr('Mock 状态码需要是 200–599 的整数。'));
                if (!Number.isInteger(matched.delay) || matched.delay < 0 || matched.delay > 30000) throw new Error(tr('Mock 延迟需要是 0–30000 毫秒的整数。'));
                if (matched.delay > 0) {
                    await new Promise<void>((resolve, reject) => {
                        const signal = options.signal;
                        const cancel = () => { clearTimeout(timer); reject(signal?.reason || new DOMException('Aborted', 'AbortError')); };
                        const timer = setTimeout(() => { signal?.removeEventListener('abort', cancel); resolve(); }, matched.delay);
                        if (signal?.aborted) cancel(); else signal?.addEventListener('abort', cancel, { once: true });
                    });
                }
                return new Response([204, 205, 304].includes(matched.status) ? null : matched.body, {
                    status: matched.status,
                    statusText: 'Mocked',
                    headers: { 'Content-Type': 'application/json' }
                });
            }
        }
        return fetch(targetUrl, options);
    };

    const addMockRule = () => {
        const newRule: MockRule = {
            id: Date.now().toString(),
            path: '/api/v1/custom-endpoint',
            status: 200,
            body: '{\n  "status": "ok"\n}',
            delay: 0
        };
        invalidateResponse();
        setMockRules([...mockRules, newRule]);
    };

    const deleteMockRule = (id: string) => {
        invalidateResponse();
        setMockRules(mockRules.filter(r => r.id !== id));
    };

    const updateMockRule = (id: string, updates: Partial<MockRule>) => {
        invalidateResponse();
        setMockRules(mockRules.map(r => r.id === id ? { ...r, ...updates } : r));
    };

    const sendRequest = async (proxyEnabled = useProxy) => {
        if (loading || !url.trim()) return;
        const controller = new AbortController(); requestRef.current = controller;
        const timeout = setTimeout(() => controller.abort(new DOMException('请求超过 30 秒', 'TimeoutError')), 30000);
        setLoading(true);
        setResponse('Sending...');
        setShowCorsAlert(false);
        try {
            const h = JSON.parse(headers || '{}');
            if (!h || Array.isArray(h) || typeof h !== 'object' || Object.values(h).some(value => typeof value !== 'string')) throw new Error('Headers 必须是字符串键值对象。');
            const normalizedHeaders = { ...h };
            const options: RequestInit = {
                method,
                signal: controller.signal,
                headers: normalizedHeaders,
            };
            if (method !== 'GET' && method !== 'HEAD') {
                if (bodyMode === 'form-data') {
                    const formData = new FormData();
                    parseFormBodyLines(body).forEach(([key, value]) => {
                        formData.append(key, value);
                    });
                    for (const key of Object.keys(normalizedHeaders)) {
                        if (['content-type', 'content-length'].includes(key.toLowerCase())) delete normalizedHeaders[key];
                    }
                    options.body = formData;
                } else {
                    options.body = body;
                }
            }

            // Apply CORS Proxy redirection if checked
            const targetUrl = proxyEnabled ? `${proxyUrl}${proxyUrl.includes('?url=') ? encodeURIComponent(url) : url}` : url;

            const res = await fetchWithLocalMock(targetUrl, options);
            const text = await res.text();
            if (requestRef.current === controller) setResponse(`Status: ${res.status} ${res.statusText}\n\n${text}`);
        } catch (e) {
            if (requestRef.current !== controller) return;
            const errMsg = controller.signal.aborted ? controller.signal.reason?.message || '请求已取消' : (e as Error).message;
            setResponse(`Error: ${errMsg}\n\nNote: This tool runs fully locally in your browser.`);

            // Auto trigger CORS alert bubble if TypeError occurs without proxy
            if (!proxyEnabled && !controller.signal.aborted && errMsg.toLowerCase().includes('failed to fetch')) {
                setShowCorsAlert(true);
            }
        } finally {
            clearTimeout(timeout);
            if (requestRef.current === controller) { requestRef.current = null; setLoading(false); }
        }
    };

    return (
        <Card className="h-full flex flex-col">
            <CardHeader title={tr("HTTP 智能调试与 Mock 沙箱")} description={tr("调试本地/公网 API 请求，支持一键 CORS 跨域代理与零后端 Mock 拦截沙箱。")} />
            <CardContent className="flex-1 grid lg:grid-cols-2 gap-5 overflow-auto min-h-0">

                {/* Left Side: Request Builder & Configurations (7 cols equivalent) */}
                <div className="flex-1 flex flex-col gap-4 min-h-0">
                    <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-2">
                        <select
                            className="p-2.5 border rounded-xl bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-xs font-bold focus:outline-none"
                            value={method}
                            onChange={e => editRequest({ method: e.target.value })}
                        >
                            <option>GET</option>
                            <option>POST</option>
                            <option>PUT</option>
                            <option>PATCH</option>
                            <option>DELETE</option>
                            <option>HEAD</option>
                            <option>OPTIONS</option>
                            {!['GET','POST','PUT','PATCH','DELETE','HEAD','OPTIONS'].includes(method) && <option>{method}</option>}
                        </select>
                        <input
                            className="flex-1 p-2.5 border rounded-xl font-mono text-xs border-slate-200 dark:border-slate-800 focus:outline-none focus:ring-2 focus:ring-primary-200"
                            placeholder="https://api.example.com/data"
                            value={url}
                            onChange={e => editRequest({ url: e.target.value })}
                        />
                        <Button onClick={() => setShowCurlModal(true)} variant="secondary">{tr("导入 cURL")}</Button>
                        <Button onClick={() => sendRequest()} disabled={loading || !url.trim()} icon={<Send className="w-4 h-4"/>}>
                            {loading ? tr('请求中…') : tr('发送请求')}
                        </Button>
                        {loading && <Button variant="secondary" onClick={() => requestRef.current?.abort(new DOMException('请求已取消', 'AbortError'))}>{tr("取消请求")}</Button>}
                    </div>

                    {showCurlModal && (
                        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 backdrop-blur-xs p-4 animate-in fade-in duration-200">
                            <div className="w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl p-5 space-y-4 animate-in zoom-in-95 duration-200" onClick={e => e.stopPropagation()}>
                                <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-2">
                                    <span className="font-bold text-sm text-slate-800 dark:text-slate-200">{tr("导入 cURL 命令行请求")}</span>
                                    <button onClick={() => setShowCurlModal(false)} className="text-xs font-bold text-slate-400 hover:text-slate-600 dark:hover:text-slate-200">
                                        {tr("关闭")}</button>
                                </div>
                                <textarea
                                    className="w-full h-36 p-3 border rounded-xl font-mono text-xs bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 focus:outline-none resize-none leading-relaxed"
                                    placeholder={tr("例如：curl -X POST 'https://api.example.com/data' -H 'Content-Type: application/json' -d '{&quot;id&quot;: 42}'")}
                                    value={curlInput}
                                    onChange={e => setCurlInput(e.target.value)}
                                />
                                <div className="flex gap-2 justify-end">
                                    <Button variant="secondary" onClick={() => setShowCurlModal(false)}>{tr("取消")}</Button>
                                    <Button onClick={handleImportCurl} disabled={!curlInput.trim()}>{tr("解析并填充")}</Button>
                                </div>
                            </div>
                        </div>
                    )}

                    {/* CORS Proxy Configuration Bar */}
                    <details className="tool-panel p-3" open={useProxy || undefined}><summary className="cursor-pointer text-xs font-semibold text-slate-600">{tr("跨域代理设置")}</summary>
                    <div className="p-3 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl flex flex-col md:flex-row items-start md:items-center justify-between gap-3 text-xs">
                        <label className="flex items-center gap-2 font-semibold cursor-pointer">
                            <input
                                type="checkbox" checked={useProxy}
                                onChange={e => {
                                    invalidateResponse();
                                    setUseProxy(e.target.checked);
                                }}
                                className="rounded text-primary-600 focus:ring-primary-400"
                            />
                            <span>{tr("启用 CORS 跨域安全中继代理 (Bypass CORS)")}</span>
                        </label>
                        {useProxy && (
                            <div className="flex items-center gap-1.5 w-full md:w-auto">
                                <span className="text-slate-400">{tr("代理服务器:")}</span>
                                <select
                                    value={proxyUrl}
                                    onChange={e => { invalidateResponse(); setProxyUrl(e.target.value); }}
                                    className="p-1 border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-md font-mono text-[10px]"
                                >
                                    <option value="https://api.allorigins.win/raw?url=">{tr("AllOrigins (免配置)")}</option>
                                    <option value="https://cors-anywhere.herokuapp.com/">{tr("Cors-Anywhere (需激活)")}</option>
                                </select>
                            </div>
                        )}
                    </div>

                    </details>
                    {/* Automatic CORS failure warning card */}
                    {showCorsAlert && (
                        <div className="p-4 bg-rose-50 border border-rose-200 rounded-xl text-rose-800 text-xs space-y-2.5 animate-in fade-in slide-in-from-top-2 duration-300">
                            <div className="flex items-start gap-2 font-semibold">
                                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                                <span>{tr("请求失败！此错误通常是由于浏览器的同源策略 (CORS) 拦截了跨域请求。")}</span>
                            </div>
                            <p className="text-rose-600 pl-6 leading-relaxed">
                                {tr("由于本百宝箱运行在您的浏览器本地，向没有明确放开 CORS 头的外部 API 发起网络请求会直接被浏览器强行阻断。")}</p>
                            <div className="pl-6 flex gap-2">
                                <button
                                    onClick={() => {
                                        setUseProxy(true);
                                        setShowCorsAlert(false);
                                        sendRequest(true);
                                    }}
                                    className="bg-rose-600 hover:bg-rose-700 text-white font-bold px-3 py-1.5 rounded-lg transition-all"
                                >{tr("一键启用跨域中转代理并重发")}</button>
                                <button
                                    onClick={() => setShowCorsAlert(false)}
                                    className="border border-rose-200 hover:bg-rose-100 text-rose-700 font-bold px-3 py-1.5 rounded-lg transition-all"
                                >
                                    {tr("忽略")}</button>
                            </div>
                        </div>
                    )}

                    {/* Headers & Body config */}
                    <div className="flex-1 grid grid-cols-1 md:grid-cols-2 gap-4 min-h-0">
                        <div className="flex flex-col gap-1.5 min-h-[120px]">
                            <FieldLabel>Request Headers (JSON)</FieldLabel>
                            <textarea
                                className="flex-1 w-full p-2.5 border rounded-xl font-mono text-xs bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800 focus:outline-none resize-none leading-relaxed"
                                value={headers}
                                onChange={e => editRequest({ headers: e.target.value })}
                            />
                        </div>
                        <div className="flex flex-col gap-1.5 min-h-[120px]">
                            <div className="flex items-center justify-between gap-2">
                                <FieldLabel>{bodyMode === 'form-data' ? 'Form Data Body' : 'Request Body (String / Raw)'}</FieldLabel>
                                <select
                                    className="p-1.5 border rounded-lg bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-[11px] font-semibold focus:outline-none"
                                    value={bodyMode}
                                    onChange={e => editRequest({ bodyMode: e.target.value as RequestBodyMode })}
                                >
                                    <option value="raw">Raw Body</option>
                                    <option value="form-data">multipart/form-data</option>
                                </select>
                            </div>
                            <textarea
                                className="flex-1 w-full p-2.5 border rounded-xl font-mono text-xs bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800 focus:outline-none resize-none leading-relaxed"
                                value={body}
                                placeholder={tr(bodyMode === 'form-data' ? 'layout=earring_text\nartifact=dxf\ntext=Mimi' : 'Raw request payload')}
                                onChange={e => editRequest({ body: e.target.value })}
                            />
                            {bodyMode === 'form-data' && (
                                <p className="text-[11px] text-slate-500 leading-relaxed">
                                    {tr("每行使用")}<code>key=value</code>{tr("，发送时会自动转换成")}<code>multipart/form-data</code>。
                                </p>
                            )}
                        </div>
                    </div>
                </div>

                {/* Right Side: Response View & Local Mock Sandbox (5 cols equivalent) */}
                <div className="min-w-0 flex flex-col gap-4 min-h-0">

                    {/* Tabbed Response & Code Gen Card */}
                    <div className="flex-1 flex flex-col border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden min-h-[360px]">
                        <div className="bg-slate-50 dark:bg-slate-950 px-3 py-1.5 border-b border-slate-200 dark:border-slate-800 flex justify-between items-center flex-none">
                            <div className="flex gap-2">
                                <button
                                    className={`px-2.5 py-1 text-[10px] font-bold rounded transition-all ${resTab === 'response' ? 'bg-primary-500 text-white shadow-sm' : 'text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200'}`}
                                    onClick={() => setResTab('response')}
                                >{tr("响应结果")}</button>
                                <button
                                    className={`px-2.5 py-1 text-[10px] font-bold rounded transition-all ${resTab === 'export' ? 'bg-primary-500 text-white shadow-sm' : 'text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200'}`}
                                    onClick={() => setResTab('export')}
                                >
                                    {tr("导出请求代码")}</button>
                            </div>
                        </div>

                        <div className="flex justify-end gap-2 bg-slate-50 px-3 py-2 text-xs"><Button size="sm" variant="ghost" disabled={loading || !response} onClick={() => copyResponse(response)} icon={responseCopied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}>{tr("复制响应")}</Button></div>
                        {resTab === 'response' ? (
                            <textarea
                                readOnly
                                className="flex-1 p-3 bg-slate-950 border-0 outline-none font-mono text-xs text-emerald-400 leading-relaxed resize-none overflow-auto"
                                value={response}
                                placeholder={tr("发送请求后，在此查看状态码、响应头和响应内容。")}
                            />
                        ) : (
                            <div className="flex-1 flex flex-col bg-slate-950 p-3 min-h-0">
                                {/* Language selection buttons */}
                                <div className="flex flex-wrap gap-1.5 mb-2 flex-none">
                                    {(['fetch', 'axios', 'curl', 'python', 'go', 'java'] as const).map(lang => (
                                        <button
                                            key={lang}
                                            onClick={() => setExportLang(lang)}
                                            className={`px-2 py-0.5 rounded text-[10px] font-bold border transition-all ${
                                                exportLang === lang
                                                    ? 'bg-primary-950 border-primary-800 text-primary-400'
                                                    : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                                            }`}
                                        >
                                            {lang.toUpperCase()}
                                        </button>
                                    ))}
                                </div>

                                {/* Snippet output container */}
                                <div className="flex-1 relative min-h-0">
                                    <pre className="w-full h-full p-2.5 rounded-lg border border-slate-900 bg-slate-900/40 font-mono text-[10px] text-slate-300 overflow-auto whitespace-pre leading-relaxed select-all">
                                        {getCodeSnippet()}
                                    </pre>
                                    <button
                                        onClick={() => handleCopySnippet(getCodeSnippet())}
                                        className="absolute top-2 right-2 p-1.5 rounded-lg border border-slate-800 hover:border-slate-700 bg-slate-900 text-slate-400 hover:text-slate-200 transition-all shadow-md hover:bg-slate-800"
                                    >
                                        {copiedSnippet ? <Check className="w-3.5 h-3.5 text-green-500" /> : <Copy className="w-3.5 h-3.5" />}
                                    </button>
                                </div>
                            </div>
                        )}
                    </div>                    {/* Sandbox Control Card */}
                    <div className="p-4 border border-slate-200 dark:border-slate-800 rounded-xl bg-gradient-to-br from-slate-50 to-slate-100/50 dark:from-slate-900 dark:to-slate-950/50 space-y-4">
                        <div className="flex items-center justify-between">
                            <div className="flex items-center gap-1.5">
                                <ShieldCheck className="w-4 h-4 text-emerald-500" />
                                <h3 className="text-xs font-bold text-slate-800 dark:text-slate-200 uppercase">{tr("本地 Mock 拦截沙箱")}</h3>
                            </div>
                            <label className="relative inline-flex items-center cursor-pointer select-none text-[10px]">
                                <input
                                    type="checkbox" checked={mockEnabled}
                                    onChange={e => { invalidateResponse(); setMockEnabled(e.target.checked); }}
                                    className="sr-only peer"
                                />
                                <div className="w-8 h-4 bg-slate-200 peer-focus:outline-none rounded-full peer dark:bg-slate-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-3 after:w-3 after:transition-all dark:border-slate-600 peer-checked:bg-emerald-500"></div>
                                <span className="ml-1.5 font-bold text-slate-600 dark:text-slate-400">{mockEnabled ? tr('启用') : tr('未开启')}</span>
                            </label>
                        </div>

                        {mockEnabled && (
                            <details><summary className="cursor-pointer text-xs font-semibold text-slate-500 mb-3">{tr("编辑拦截规则 (")}{mockRules.length})</summary><div className="space-y-3 max-h-[160px] overflow-y-auto pr-1 animate-in fade-in duration-300">
                                {mockRules.map(rule => (
                                    <div key={rule.id} className="p-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg text-[10px] space-y-2 relative group shadow-sm">
                                        <div className="flex gap-2">
                                            <input
                                                className="flex-1 border-b border-dashed border-slate-200 dark:border-slate-800 bg-transparent font-mono focus:outline-none focus:border-primary-500 font-bold"
                                                value={rule.path}
                                                onChange={e => updateMockRule(rule.id, { path: e.target.value })}
                                                placeholder={tr("拦截路径: /api/v1/...")}
                                            />
                                            <button
                                                onClick={() => deleteMockRule(rule.id)}
                                                className="text-slate-400 hover:text-rose-500 transition-colors opacity-0 group-hover:opacity-100"
                                            >
                                                <Trash2 className="w-3.5 h-3.5" />
                                            </button>
                                        </div>
                                        <div className="grid grid-cols-2 gap-2 text-[9px] text-slate-500 font-semibold">
                                            <div className="flex items-center gap-1">
                                                <span>{tr("延迟:")}</span>
                                                <input
                                                    type="number" className="w-10 border rounded px-1 text-center font-mono"
                                                    value={rule.delay}
                                                    onChange={e => updateMockRule(rule.id, { delay: Number(e.target.value) })}
                                                />
                                                <span>ms</span>
                                            </div>
                                            <div className="flex items-center gap-1">
                                                <span>{tr("状态:")}</span>
                                                <input
                                                    type="number" className="w-10 border rounded px-1 text-center font-mono"
                                                    value={rule.status}
                                                    onChange={e => updateMockRule(rule.id, { status: Number(e.target.value) })}
                                                />
                                            </div>
                                        </div>
                                        <div>
                                            <span className="text-[9px] text-slate-400 block mb-0.5">Mock JSON Response</span>
                                            <textarea
                                                className="w-full h-12 p-1.5 border border-slate-200 dark:border-slate-800 rounded font-mono text-[9px] resize-none focus:outline-none"
                                                value={rule.body}
                                                onChange={e => updateMockRule(rule.id, { body: e.target.value })}
                                            />
                                        </div>
                                    </div>
                                ))}
                                <button
                                    onClick={addMockRule}
                                    className="w-full flex items-center justify-center gap-1.5 py-1.5 border border-dashed border-slate-200 dark:border-slate-800 rounded-lg text-[10px] font-bold text-slate-500 hover:text-slate-800 hover:bg-slate-50 transition-all"
                                >
                                    <Plus className="w-3.5 h-3.5" />
                                    <span>{tr("添加拦截路由")}</span>
                                </button>
                            </div></details>
                        )}
                    </div>

                </div>

            </CardContent>
        </Card>
    );
};

// --- User Agent Parser ---
export const UserAgentTool: React.FC = () => {
  useLocaleRender();
    const [ua, setUa] = useState(navigator.userAgent);
    const { copied, copy } = useCopyToClipboard();
    const browserMatch = ['Edg', 'OPR', 'Firefox', 'CriOS', 'Chrome', 'Version'].map(name => ua.match(new RegExp(`${name}/([\\d.]+)`))).find(Boolean);
    const browserId = browserMatch?.[0].split('/')[0];
    const browserNames: Record<string,string> = { Edg: 'Edge', OPR: 'Opera', Firefox: 'Firefox', CriOS: 'Chrome iOS', Chrome: 'Chrome', Version: 'Safari' };
    const browser = browserMatch ? `${browserNames[browserId!]} ${browserMatch[1]}` : '未知浏览器';
    const os = /Android/.test(ua) ? 'Android' : /iPhone|iPad|iPod/.test(ua) ? 'iOS / iPadOS' : /Windows/.test(ua) ? 'Windows' : /Mac/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : '未知系统';
    return <Card className="h-full flex flex-col">
        <CardHeader title={tr("User Agent 解析")} description={tr("拆解浏览器、系统和设备类型，支持自定义 UA。")} />
        <CardContent className="space-y-5 overflow-auto">
            <div className="tool-panel p-4 space-y-3"><div className="flex flex-wrap items-center justify-between gap-2"><FieldLabel>User Agent</FieldLabel><Button size="sm" variant="secondary" onClick={() => setUa(navigator.userAgent)}>{tr("使用当前浏览器")}</Button></div><Textarea className="min-h-28 font-mono" value={ua} onChange={event => setUa(event.target.value)} placeholder={tr("粘贴 User Agent 文本")} /></div>
            {ua.trim() ? <><div className="grid gap-4 sm:grid-cols-3">{[[tr('浏览器'),browser],[tr('操作系统'),os],[tr('设备类型'),/Mobile|Android|iPhone/.test(ua) ? tr('移动设备') : /iPad|Tablet/.test(ua) ? tr('平板设备') : tr('桌面设备')]].map(([label,value]) => <div key={label} className="tool-panel p-5"><p className="text-xs text-slate-500">{label}</p><p className="text-lg font-semibold mt-3 break-all">{value}</p></div>)}</div><Button size="sm" variant="secondary" onClick={() => copy(JSON.stringify({ browser, os, userAgent: ua },null,2))} icon={copied ? <Check className="h-4 w-4"/> : <Copy className="h-4 w-4"/>}>{tr("复制解析结果")}</Button></> : <div className="tool-panel p-8 text-center text-sm text-slate-500">{tr("输入 UA 文本，查看识别结果。")}</div>}
        </CardContent>
    </Card>;
};

interface IpInfoData {
    ip: string;
    city?: string;
    region?: string;
    country_name?: string;
    country_code?: string;
    asn?: string;
    org?: string;
    latitude?: number;
    longitude?: number;
    timezone?: string;
    note?: string;
}

// --- IP Info (Dynamic Client-Side Utility) ---
export const IpInfoTool: React.FC = () => {
    const { t } = useI18n();
    const [data, setData] = useState<IpInfoData | null>(null);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const ipRequestRef = useRef<AbortController | null>(null);
    useEffect(() => () => { const pending = ipRequestRef.current; ipRequestRef.current = null; pending?.abort(); }, []);
    const fetchIpInfo = async () => {
        ipRequestRef.current?.abort();
        const controller = new AbortController(); ipRequestRef.current = controller;
        const deadline = setTimeout(() => controller.abort(), 10000);
        setLoading(true); setError(null);
        try {
            const res = await fetch('https://ipapi.co/json/', { signal: controller.signal });
            if (!res.ok) throw new Error(`HTTP error! status: ${res.status}`);
            const json = await res.json();
            if (json.error) throw new Error(json.reason || 'Failed to fetch IP details');
            if (ipRequestRef.current === controller) setData(json);
        } catch (e) {
            if (ipRequestRef.current !== controller) return;
            if (controller.signal.aborted) { setError(t('查询超时，请重试。')); return; }
            try {
                const res = await fetch('https://api.ipify.org?format=json', { signal: controller.signal });
                if (!res.ok) throw new Error(`Fallback HTTP error! status: ${res.status}`);
                const json = await res.json();
                if (ipRequestRef.current === controller) setData({ ip: json.ip, note: '由于拦截插件或跨域限制，仅获取到基本 IP，地理定位不可用。' });
            } catch {
                if (ipRequestRef.current === controller) setError(controller.signal.aborted ? t('查询超时，请重试。') : (e as Error).message || 'Failed to retrieve IP information.');
            }
        } finally {
            clearTimeout(deadline);
            if (ipRequestRef.current === controller) { ipRequestRef.current = null; setLoading(false); }
        }
    };

    const handleCopy = async () => {
        if (data?.ip) {
            try { await navigator.clipboard.writeText(data.ip); } catch (error) { notifyToast({ title: tr('复制失败'), description: (error as Error).message, tone: 'error' }); return; }
            notifyToast({ title: t('IP 地址已复制到剪贴板'), tone: 'success' });
        }
    };

    return (
        <Card className="h-full flex flex-col">
             <CardHeader title={t('IP 地址及网络信息')} description={t('向公共查询服务请求当前公网 IP 和网络归属信息。')} />
             <CardContent className="flex-1 overflow-auto p-6 space-y-6">
                {!data && !loading && !error && <div className="tool-panel p-10 text-center space-y-4"><Globe className="h-10 w-10 mx-auto text-primary-500" /><p className="text-sm text-slate-600">{t('查询本机公网 IP，查看运营商、城市和时区。')}</p><Button onClick={fetchIpInfo}>{t('查询公网 IP')}</Button></div>}
                {loading && (
                    <div className="h-48 flex flex-col items-center justify-center space-y-3">
                        <div className="animate-spin rounded-full h-10 w-10 border-4 border-primary-500 border-t-transparent"></div>
                        <p className="text-sm text-slate-500 animate-pulse">{t('正在获取本机公网网络信息...')}</p>
                    </div>
                )}

                {error && !data && (
                    <div className="space-y-4">
                        <div className="p-4 bg-red-50 text-red-800 rounded-lg text-sm border border-red-200">
                            <Info className="w-4 h-4 inline mr-2 shrink-0" />
                            {t('无法自动获取您的公网 IP（可能是被广告拦截插件或局域网防火墙阻断）：')}{error}
                        </div>
                        <Button
                            className="w-full"
                            onClick={fetchIpInfo}
                            icon={<Globe className="w-4 h-4"/>}
                        >
                            {t('重试查询')}
                        </Button>
                    </div>
                )}

                {data && (
                    <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-300">
                        {/* Main IP display */}
                        <div className="bg-gradient-to-br from-primary-50 to-primary-100/50 p-6 rounded-xl border border-primary-100 flex flex-col md:flex-row justify-between items-center gap-4">
                            <div>
                                <span className="text-xs font-semibold text-primary-600 uppercase tracking-wider">{t('您的公网 IP')}</span>
                                <h3 className="text-3xl font-mono font-bold text-slate-800 tracking-tight mt-1">{data.ip}</h3>
                                {data.note && <p className="text-xs text-amber-600 mt-1">{t(data.note)}</p>}
                            </div>
                            <div className="flex gap-2">
                                <Button size="sm" onClick={handleCopy}>{t('复制 IP')}</Button>
                                <Button size="sm" variant="secondary" disabled={loading} onClick={fetchIpInfo} icon={<Globe className="w-4 h-4" />}>{t('刷新')}</Button>
                            </div>
                        </div>

                        {/* Details grid */}
                        {!data.note && (
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-1">
                                    <span className="text-xs text-slate-400 font-medium">{t('国家 / 地区')}</span>
                                    <p className="text-sm font-semibold text-slate-700">{data.country_name || t('未知')} ({data.country_code || 'N/A'})</p>
                                </div>
                                <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-1">
                                    <span className="text-xs text-slate-400 font-medium">{t('城市 / 省份')}</span>
                                    <p className="text-sm font-semibold text-slate-700">{data.city || t('未知')} • {data.region || t('未知')}</p>
                                </div>
                                <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-1">
                                    <span className="text-xs text-slate-400 font-medium">{t('网络服务商 (ISP)')}</span>
                                    <p className="text-sm font-semibold text-slate-700 truncate">{data.org || t('未知')} {data.asn ? `(${data.asn})` : ''}</p>
                                </div>
                                <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-1">
                                    <span className="text-xs text-slate-400 font-medium">{t('经纬度 / 时区')}</span>
                                    <p className="text-sm font-semibold text-slate-700">
                                        {data.latitude !== undefined && data.longitude !== undefined ? `${data.latitude}, ${data.longitude}` : t('未知')} • {data.timezone || t('未知')}
                                    </p>
                                </div>
                            </div>
                        )}

                        <div className="text-center">
                            <span className="text-xs text-slate-400">{t('信息由免费公共服务提供 • 仅在浏览器本地获取展示')}</span>
                        </div>
                    </div>
                )}
             </CardContent>
        </Card>
    );
};

interface PingRecord {
    time: number;
    latency: number;
    status: 'success' | 'error';
}

export const PingAnalyzerTool: React.FC = () => {
  useLocaleRender();
    const { copied, copy } = useCopyToClipboard();
    const [target, setTarget] = useState('https://www.cloudflare.com/cdn-cgi/trace');
    const [customUrl, setCustomUrl] = useState('');
    const [intervalMs, setIntervalMs] = useState(1000);
    const [isRunning, setIsRunning] = useState(false);
    const [history, setHistory] = useState<PingRecord[]>([]);

    const pingRef = useRef<AbortController | null>(null);
    const timerRef = useRef<NodeJS.Timeout | null>(null);

    // Derive network stats dynamically on every render to fully prevent set-state-in-effect issues
    const successes = history.filter(h => h.status === 'success');
    const total = history.length;
    const lossRate = total > 0 ? Math.round(((total - successes.length) / total) * 100) : 0;

    let avg = 0;
    let min = 0;
    let max = 0;
    let jitter = 0;

    if (successes.length > 0) {
        const latencies = successes.map(h => h.latency);
        const sum = latencies.reduce((a, b) => a + b, 0);
        avg = Math.round(sum / latencies.length);
        min = Math.min(...latencies);
        max = Math.max(...latencies);

        let jitterSum = 0;
        let count = 0;
        for (let i = 1; i < latencies.length; i++) {
            jitterSum += Math.abs(latencies[i] - latencies[i-1]);
            count++;
        }
        jitter = count > 0 ? Math.round(jitterSum / count) : 0;
    }

    const performPing = useCallback(async () => {
        if (pingRef.current) return;
        const pingUrl = target === 'custom' ? customUrl : target;
        if (!pingUrl) return;
        const controller = new AbortController();
        pingRef.current = controller;
        const deadline = setTimeout(() => controller.abort(), 3000);
        const start = performance.now();
        let record: PingRecord;
        try {
            const requestUrl = new URL(pingUrl);
            requestUrl.searchParams.set('t', String(Date.now()));
            await fetch(requestUrl, { mode: 'no-cors', cache: 'no-store', signal: controller.signal });
            record = { time: Date.now(), latency: Math.round(performance.now() - start), status: 'success' };
        } catch {
            record = { time: Date.now(), latency: 0, status: 'error' };
        } finally {
            clearTimeout(deadline);
        }
        if (pingRef.current === controller) {
            pingRef.current = null;
            setHistory(prev => [...prev, record].slice(-30));
        }
    }, [customUrl, target]);

    useEffect(() => {
        let active = true;
        if (isRunning) {
            Promise.resolve().then(() => { if (active) void performPing(); });
            timerRef.current = setInterval(performPing, intervalMs);
        }
        return () => {
            active = false;
            if (timerRef.current) clearInterval(timerRef.current);
            pingRef.current?.abort();
            pingRef.current = null;
        };
    }, [isRunning, performPing, intervalMs]);

    const renderChart = () => {
        if (history.length === 0) return null;

        const width = 500;
        const height = 150;
        const padding = 20;

        const maxVal = Math.max(...history.map(h => h.latency), 100);

        const points = history.map((record, i) => {
            const x = padding + (i * (width - padding * 2)) / Math.max(1, history.length - 1);
            const y = height - padding - (record.status === 'success' ? (record.latency * (height - padding * 2)) / maxVal : 0);
            return { x, y, record };
        });

        const pathD = points.length > 1
            ? `M ${points[0].x} ${points[0].y} ` + points.slice(1).map(p => `L ${p.x} ${p.y}`).join(' ')
            : '';

        const areaD = points.length > 1
            ? `${pathD} L ${points[points.length-1].x} ${height - padding} L ${points[0].x} ${height - padding} Z`
            : '';

        return (
            <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-full text-primary-500 overflow-visible">
                <defs>
                    <linearGradient id="pingAreaGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="rgb(59, 130, 246)" stopOpacity="0.4" />
                        <stop offset="100%" stopColor="rgb(59, 130, 246)" stopOpacity="0.0" />
                    </linearGradient>
                </defs>
                <line x1={padding} y1={padding} x2={width-padding} y2={padding} stroke="#1e293b" strokeDasharray="3,3" />
                <line x1={padding} y1={height/2} x2={width-padding} y2={height/2} stroke="#1e293b" strokeDasharray="3,3" />
                <line x1={padding} y1={height-padding} x2={width-padding} y2={height-padding} stroke="#334155" />

                <text x={padding + 5} y={padding + 12} fill="#64748b" className="text-[8px] font-mono font-bold">{maxVal}ms</text>
                <text x={padding + 5} y={height/2 + 4} fill="#64748b" className="text-[8px] font-mono font-bold">{Math.round(maxVal/2)}ms</text>

                {areaD && <path d={areaD} fill="url(#pingAreaGrad)" />}
                {pathD && <path d={pathD} fill="none" stroke="rgb(59, 130, 246)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />}

                {points.map((p, idx) => (
                    <g key={idx} className="group/dot cursor-pointer">
                        <circle
                            cx={p.x} cy={p.y} r={p.record.status === 'success' ? 3.5 : 5}
                            fill={p.record.status === 'success' ? 'rgb(59, 130, 246)' : 'rgb(239, 68, 68)'}
                            className="transition-all hover:scale-150"
                        />
                        <title>
                            {tr(`时间: ${new Date(p.record.time).toLocaleTimeString()}\n延时: ${p.record.status === 'success' ? p.record.latency + 'ms' : '丢包/超时'}`)}
                        </title>
                    </g>
                ))}
            </svg>
        );
    };

    return (
        <Card className="h-full flex flex-col">
            <CardHeader title={tr("本地网络延迟与抖动 Ping 仪表盘")} description={tr("在本地浏览器内通过多节点 HTTP 并发轻量嗅探计算网络时延、波动抖动及丢包比率。")} />
            <CardContent className="flex-1 overflow-auto p-6 space-y-6">
                <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end text-xs">
                    <div className="md:col-span-4 space-y-1.5">
                        <FieldLabel>{tr("嗅探节点服务器")}</FieldLabel>
                        <select
                            value={target}
                            onChange={e => setTarget(e.target.value)}
                            className="w-full p-2 border rounded-xl bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 font-semibold"
                        >
                            <option value="https://www.cloudflare.com/cdn-cgi/trace">Cloudflare Global Edge</option>
                            <option value="https://www.baidu.com/favicon.ico">{tr("Baidu (中国大陆推荐)")}</option>
                            <option value="https://github.com/favicon.ico">GitHub Server</option>
                            <option value="https://www.taobao.com/favicon.ico">Taobao Edge</option>
                            <option value="custom">{tr("自定义主机 URL")}</option>
                        </select>
                    </div>

                    {target === 'custom' && (
                        <div className="md:col-span-4 space-y-1.5">
                            <FieldLabel>{tr("自定义请求 URL (需支持 HEAD/GET)")}</FieldLabel>
                            <input
                                value={customUrl}
                                onChange={e => setCustomUrl(e.target.value)}
                                placeholder="https://api.myhost.com/health"
                                className="w-full p-2 border rounded-xl bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 font-mono"
                            />
                        </div>
                    )}

                    <div className="md:col-span-2 space-y-1.5">
                        <FieldLabel>{tr("探测采样间隔")}</FieldLabel>
                        <select
                            value={intervalMs}
                            onChange={e => setIntervalMs(Number(e.target.value))}
                            className="w-full p-2 border rounded-xl bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 font-mono"
                        >
                            <option value={500}>500 ms</option>
                            <option value={1000}>{tr("1.0 秒")}</option>
                            <option value={2000}>{tr("2.0 秒")}</option>
                            <option value={5000}>{tr("5.0 秒")}</option>
                        </select>
                    </div>

                    <div className="md:col-span-3 flex gap-2">
                        <button
                            onClick={() => setIsRunning(!isRunning)}
                            className={`flex-1 flex items-center justify-center gap-1.5 py-2.5 px-4 rounded-xl font-bold transition-all shadow active:scale-95 border ${
                                isRunning
                                    ? 'bg-rose-600 border-rose-500 text-white'
                                    : 'bg-primary-600 border-primary-500 text-white'
                            }`}
                        >
                            {isRunning ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                            <span>{isRunning ? tr('暂停探测') : tr('开启探测')}</span>
                        </button>
                        <button
                            onClick={() => { pingRef.current?.abort(); pingRef.current = null; setHistory([]); }}
                            className="px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-900 text-slate-500 dark:text-slate-400 font-bold transition-all"
                        >
                            {tr("重置")}</button>
                    </div>
                </div>

                <div className="flex flex-wrap justify-between items-center gap-3"><span className="text-xs text-slate-500">{isRunning ? tr('探测中') : history.length ? tr('已暂停') : tr('等待开始')} · {history.length}{tr("次采样")}</span><Button size="sm" variant="secondary" disabled={!history.length} onClick={() => copy(JSON.stringify({ target, history },null,2))} icon={copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}>{tr("复制探测记录")}</Button></div>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-4">
                    <div className="p-4 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-2xl text-center space-y-1">
                        <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider block">{tr("实时延迟")}</span>
                        <p className="text-2xl font-mono font-bold text-slate-800 dark:text-slate-100">
                            {history.length > 0 && history[history.length - 1].status === 'success'
                                ? `${history[history.length - 1].latency} ms`
                                : '--'
                            }
                        </p>
                    </div>
                    <div className="p-4 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-2xl text-center space-y-1">
                        <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider block">{tr("平均延时")}</span>
                        <p className="text-2xl font-mono font-bold text-primary-500">{avg ? `${avg} ms` : '--'}</p>
                    </div>
                    <div className="p-4 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-2xl text-center space-y-1">
                        <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider block">{tr("网络抖动 (Jitter)")}</span>
                        <p className="text-2xl font-mono font-bold text-amber-500">{jitter ? `${jitter} ms` : '--'}</p>
                    </div>
                    <div className="p-4 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-2xl text-center space-y-1">
                        <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider block">{tr("HTTP 请求失败率")}</span>
                        <p className={`text-2xl font-mono font-bold ${lossRate > 0 ? 'text-rose-500' : 'text-emerald-500'}`}>
                            {history.length ? `${lossRate}%` : '--'}
                        </p>
                    </div>
                    <div className="p-4 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-2xl text-center space-y-1 col-span-2 sm:col-span-1">
                        <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider block">{tr("极值 (Min/Max)")}</span>
                        <p className="text-sm font-mono font-bold text-slate-600 dark:text-slate-400 mt-1">
                            {min || max ? `${min} / ${max} ms` : '--'}
                        </p>
                    </div>
                </div>

                <div className="p-5 border border-slate-200 dark:border-slate-800 bg-slate-950 rounded-2xl flex flex-col justify-between min-h-[220px]">
                    <div className="flex justify-between items-center text-xs mb-3">
                        <div className="flex items-center gap-2 font-bold text-slate-300">
                            <Activity className="w-4 h-4 text-primary-500 animate-pulse" />
                            <span>{tr("延迟波动实时波形图")}</span>
                        </div>
                        <span className="text-[10px] text-slate-500 font-mono">{tr("采集上限: 最近 30 次")}</span>
                    </div>

                    <div className="flex-1 flex items-center justify-center min-h-[150px]">
                        {history.length > 0 ? (
                            renderChart()
                        ) : (
                            <div className="text-slate-500 text-xs text-center space-y-2 select-none">
                                <Wifi className="w-10 h-10 text-slate-700 mx-auto stroke-1" />
                                <p>{tr("开启网络探测以载入实时延迟波形图表")}</p>
                            </div>
                        )}
                    </div>
                </div>

            </CardContent>
        </Card>
    );
};

// --- WebSocket & SSE Real-time Communication Sandbox ---

interface LogItem {
    id: string;
    time: string;
    type: 'info' | 'send' | 'recv' | 'error' | 'success';
    msg: string;
}

export const WebSocketSseSandboxTool: React.FC = () => {
  useLocaleRender();
    const { copied: logsCopied, copy: copyLogs } = useCopyToClipboard();
    const [mode, setMode] = useState<'ws' | 'sse'>('ws');
    const [wsUrl, setWsUrl] = useState('wss://echo.websocket.org');
    const [sseUrl, setSseUrl] = useState('https://html5demos.com/sse-demo.php');
    const [protocols, setProtocols] = useState('');
    const [message, setMessage] = useState('{\n  "message": "Hello DevToolbox Pro!"\n}');
    const [logs, setLogs] = useState<LogItem[]>([]);
    const [isConnected, setIsConnected] = useState(false);
    const [isConnecting, setIsConnecting] = useState(false);
    const [useMockServer, setUseMockServer] = useState(false);

    // Heartbeat configuration
    const [enableHeartbeat, setEnableHeartbeat] = useState(false);
    const [heartbeatInterval, setHeartbeatInterval] = useState(10); // in seconds
    const [heartbeatText, setHeartbeatText] = useState('ping');

    const wsRef = useRef<WebSocket | null>(null);
    const sseRef = useRef<EventSource | null>(null);
    const timerRef = useRef<NodeJS.Timeout | null>(null);
    const consoleEndRef = useRef<HTMLDivElement | null>(null);

    const addLog = (type: LogItem['type'], msg: string) => {
        const timeStr = new Date().toLocaleTimeString();
        setLogs(prev => [
            ...prev,
            { id: Date.now().toString() + Math.random().toString(36).substring(2, 7), time: timeStr, type, msg }
        ].slice(-100)); // cap at 100 logs
    };

    const clearLogs = () => setLogs([]);

    // Auto scroll down console logs
    useEffect(() => {
        if (consoleEndRef.current) {
            consoleEndRef.current.scrollIntoView({ behavior: 'smooth' });
        }
    }, [logs]);

    // Close connections on unmount
    useEffect(() => {
        return () => {
            const ws = wsRef.current; const sse = sseRef.current;
            wsRef.current = null; sseRef.current = null;
            ws?.close(); sse?.close();
            if (timerRef.current) clearInterval(timerRef.current);
        };
    }, []);

    // Heartbeat timer logic safely deferred
    useEffect(() => {
        if (timerRef.current) {
            clearInterval(timerRef.current);
            timerRef.current = null;
        }

        if (isConnected && mode === 'ws' && enableHeartbeat && wsRef.current?.readyState === WebSocket.OPEN) {
            timerRef.current = setInterval(() => {
                if (wsRef.current?.readyState === WebSocket.OPEN) {
                    wsRef.current.send(heartbeatText);
                    addLog('send', `[心跳 Ping] ${heartbeatText}`);
                }
            }, heartbeatInterval * 1000);
        }

        return () => {
            if (timerRef.current) clearInterval(timerRef.current);
        };
    }, [isConnected, mode, enableHeartbeat, heartbeatInterval, heartbeatText]);

    const handleConnectWs = () => {
        if (wsRef.current) {
            if (wsRef.current) {
                wsRef.current.close();
            }
            return;
        }

        setIsConnecting(true);
        if (useMockServer) {
            try {
                addLog('info', `正在连接本地 Mock WebSocket 仿真服务器 (mock://local-websocket-server)...`);
                const ws = new MockWebSocket('mock://local-websocket-server') as unknown as WebSocket;
                wsRef.current = ws;

                ws.onopen = () => {
                    Promise.resolve().then(() => {
                        if (wsRef.current !== ws) return;
                        setIsConnecting(false);
                        setIsConnected(true);
                        addLog('success', `WebSocket 本地 Mock 仿真连接成功 🟢`);
                    });
                };

                ws.onmessage = (event) => {
                    Promise.resolve().then(() => {
                        if (wsRef.current !== ws) return;
                        addLog('recv', `[收到数据] ${event.data}`);
                    });
                };

                ws.onerror = () => {
                    Promise.resolve().then(() => {
                        if (wsRef.current !== ws) return;
                        addLog('error', `WebSocket 本地 Mock 发生错误 ❌`);
                    });
                };

                ws.onclose = () => {
                    Promise.resolve().then(() => {
                        if (wsRef.current !== ws) return;
                        setIsConnecting(false);
                    setIsConnected(false);
                        wsRef.current = null;
                        addLog('info', `WebSocket 本地 Mock 仿真连接关闭 🔴`);
                    });
                };
            } catch (e) {
                setIsConnecting(false);
            addLog('error', `初始化本地 Mock WebSocket 失败: ${(e as Error).message}`);
            }
            return;
        }

        try {
            addLog('info', `正在连接 WebSocket: ${wsUrl}...`);
            const protoArgs = protocols ? protocols.split(',').map(s => s.trim()) : undefined;
            const ws = new WebSocket(wsUrl, protoArgs);
            wsRef.current = ws;

            ws.onopen = () => {
                Promise.resolve().then(() => {
                        if (wsRef.current !== ws) return;
                    setIsConnecting(false);
                        setIsConnected(true);
                    addLog('success', `WebSocket 连接建立成功 🟢`);
                });
            };

            ws.onmessage = (event) => {
                Promise.resolve().then(() => {
                        if (wsRef.current !== ws) return;
                    addLog('recv', `[收到数据] ${event.data}`);
                });
            };

            ws.onerror = () => {
                Promise.resolve().then(() => {
                        if (wsRef.current !== ws) return;
                    addLog('error', `WebSocket 发生错误 ❌`);
                });
            };

            ws.onclose = (event) => {
                Promise.resolve().then(() => {
                        if (wsRef.current !== ws) return;
                    setIsConnecting(false);
                    setIsConnected(false);
                    wsRef.current = null;
                    addLog('info', `WebSocket 连接关闭 (代码: ${event.code}, 原因: ${event.reason || '无'}) 🔴`);
                });
            };

        } catch (e) {
            setIsConnecting(false);
            addLog('error', `初始化 WebSocket 失败: ${(e as Error).message}`);
        }
    };

    const handleSendMsg = () => {
        if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
            addLog('error', `发送失败: WebSocket 未处于连接状态。`);
            return;
        }
        wsRef.current.send(message);
        addLog('send', `[已发送] ${message}`);
    };

    const handleToggleSse = () => {
        if (sseRef.current) {
            if (sseRef.current) {
                sseRef.current.close();
                sseRef.current = null;
            }
            setIsConnecting(false);
            setIsConnected(false);
            addLog('info', `SSE 监听已断开 🔴`);
            return;
        }

        if (useMockServer) {
            try {
                addLog('info', `正在开启本地 Mock SSE 监听 (mock://local-sse-server)...`);

                const sse = new MockEventSource('mock://local-sse-server') as unknown as EventSource;
                sseRef.current = sse;
                setIsConnected(true);
                addLog('success', `本地 Mock SSE 监听建立成功，等待仿真数据推送... 🟢`);

                sse.onmessage = (event) => {
                    Promise.resolve().then(() => {
                        if (sseRef.current !== sse) return;
                        addLog('recv', `[收到事件] ${event.data}`);
                    });
                };

                sse.onerror = () => {
                    Promise.resolve().then(() => {
                        if (sseRef.current !== sse) return;
                        addLog('error', `本地 Mock SSE 监听发生错误`);
                    });
                };

                sse.addEventListener('ping', (event) => {
                    Promise.resolve().then(() => {
                        if (sseRef.current !== sse) return;
                        addLog('recv', `[自定义事件: ping] ${event.data}`);
                    });
                });
            } catch (e) {
                addLog('error', `初始化本地 Mock SSE 失败: ${(e as Error).message}`);
            }
            return;
        }

        try {
            addLog('info', `正在连接 SSE 事件源: ${sseUrl}...`);
            const sse = new EventSource(sseUrl);
            sseRef.current = sse;
            setIsConnecting(true);
            sse.onopen = () => { if (sseRef.current !== sse) return; setIsConnecting(false); setIsConnected(true); addLog('success', tr('SSE 长连接监听成功，等待服务器推送事件... 🟢')); };

            sse.onmessage = (event) => {
                Promise.resolve().then(() => {
                        if (sseRef.current !== sse) return;
                    addLog('recv', `[收到事件] ${event.data}`);
                });
            };

            sse.onerror = () => {
                Promise.resolve().then(() => {
                        if (sseRef.current !== sse) return;
                    setIsConnecting(false);
                    setIsConnected(false);
                    addLog('error', tr('SSE 事件流发生错误或重连中...'));
                });
            };

            // Common custom events support
            sse.addEventListener('ping', (event) => {
                Promise.resolve().then(() => {
                        if (sseRef.current !== sse) return;
                    addLog('recv', `[自定义事件: ping] ${event.data}`);
                });
            });
        } catch (e) {
            addLog('error', `初始化 SSE 事件源失败: ${(e as Error).message}`);
        }
    };

    const getLogBadgeColor = (type: LogItem['type']) => {
        switch (type) {
            case 'send': return 'bg-blue-500/10 text-blue-500 border-blue-500/20';
            case 'recv': return 'bg-emerald-500/10 text-emerald-500 border-emerald-500/20';
            case 'error': return 'bg-rose-500/10 text-rose-500 border-rose-500/20';
            case 'success': return 'bg-teal-500/10 text-teal-400 border-teal-500/20';
            default: return 'bg-slate-500/10 text-slate-400 border-slate-500/20';
        }
    };

    return (
        <Card className="h-full flex flex-col">
            <CardHeader
                title={tr("WebSocket & SSE 实时双向通信沙箱")}
                description={tr("选择协议、建立连接，按时间线查看消息；可切换本地模拟服务器。")}
            />
            <CardContent className="flex-1 grid lg:grid-cols-2 gap-5 overflow-auto min-h-0">
                {/* Left Side: Connection & Configuration Panel */}
                <div className="flex-1 flex flex-col gap-4 min-h-0">
                    <div className="p-3 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                        <div className="flex gap-3">
                            <label className="flex items-center gap-1.5 font-bold cursor-pointer">
                                <input
                                    type="radio" name="mode" checked={mode === 'ws'}
                                    onChange={() => {
                                        const ws = wsRef.current; const sse = sseRef.current;
                                        wsRef.current = null; sseRef.current = null;
                                        ws?.close(); sse?.close();
                                        setIsConnected(false); setIsConnecting(false);
                                        setMode('ws');
                                        setLogs([]);
                                    }}
                                    className="text-primary-600 focus:ring-primary-400"
                                />
                                <span>{tr("WebSocket 客户端")}</span>
                            </label>
                            <label className="flex items-center gap-1.5 font-bold cursor-pointer">
                                <input
                                    type="radio" name="mode" checked={mode === 'sse'}
                                    onChange={() => {
                                        const ws = wsRef.current; const sse = sseRef.current;
                                        wsRef.current = null; sseRef.current = null;
                                        ws?.close(); sse?.close();
                                        setIsConnected(false); setIsConnecting(false);
                                        setMode('sse');
                                        setLogs([]);
                                    }}
                                    className="text-primary-600 focus:ring-primary-400"
                                />
                                <span>SSE (Server-Sent Events)</span>
                            </label>
                        </div>
                        <label className="flex items-center gap-2 font-bold cursor-pointer text-emerald-600 dark:text-emerald-400">
                            <input
                                type="checkbox" checked={useMockServer}
                                onChange={e => {
                                    const ws = wsRef.current; const sse = sseRef.current;
                                    wsRef.current = null; sseRef.current = null;
                                    ws?.close(); sse?.close();
                                    setIsConnected(false); setIsConnecting(false);
                                    setUseMockServer(e.target.checked);
                                }}
                                className="rounded text-emerald-600 focus:ring-emerald-400"
                            />
                            <span>{tr("启用本地 Mock 仿真服务器模式")}</span>
                        </label>
                    </div>

                    {mode === 'ws' ? (
                        <div className="space-y-4">
                            <div className="flex gap-2">
                                <input
                                    className="flex-1 p-2.5 border rounded-xl font-mono text-xs border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 focus:outline-none"
                                    placeholder="wss://echo.websocket.org"
                                    value={wsUrl}
                                    onChange={e => setWsUrl(e.target.value)}
                                    disabled={isConnected || isConnecting}
                                />
                                <Button
                                    onClick={handleConnectWs}
                                    className={`${isConnected ? 'bg-rose-600 hover:bg-rose-700' : 'bg-primary-600 hover:bg-primary-700'}`}
                                >
                                    {isConnected || isConnecting ? tr('断开连接') : tr('建立连接')}
                                </Button>
                            </div>

                            <details className="tool-panel p-3"><summary className="cursor-pointer text-xs font-semibold text-slate-600 mb-3">{tr("子协议与握手说明")}</summary>                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                <div className="flex flex-col gap-1.5">
                                    <FieldLabel>{tr("子协议 (Subprotocols, 逗号分隔)")}</FieldLabel>
                                    <input
                                        className="p-2 border rounded-xl font-mono text-xs border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 focus:outline-none"
                                        placeholder={tr("mqtt, soap (可选)")}
                                        value={protocols}
                                        onChange={e => setProtocols(e.target.value)}
                                        disabled={isConnected || isConnecting}
                                    />
                                </div>
                                <div className="flex flex-col gap-1.5">
                                    <FieldLabel>{tr("请求头 (Headers) 提示")}</FieldLabel>
                                    <div className="p-2 border rounded-xl text-[10px] text-slate-400 dark:text-slate-500 leading-relaxed border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50">
                                        {tr("💡 浏览器标准 WebSocket API 处于安全沙箱限制，不支持在握手阶段配置自定义 Headers。如需验证鉴权，请将其置于 URL Query 参数中。")}</div>
                                </div>
                            </div>

</details>
                            {/* Send Message Area */}
                            <div className="flex flex-col gap-1.5">
                                <FieldLabel>{tr("发送消息负荷 (Message Body)")}</FieldLabel>
                                <textarea
                                    className="w-full h-36 p-2.5 border rounded-xl font-mono text-xs bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 focus:outline-none resize-none leading-relaxed"
                                    value={message}
                                    onChange={e => setMessage(e.target.value)}
                                />
                                <div className="flex justify-end">
                                    <Button onClick={handleSendMsg} disabled={!isConnected} icon={<Send className="w-3.5 h-3.5" />}>
                                        {tr("发送数据帧")}</Button>
                                </div>
                            </div>

                            {/* Heartbeat Controls */}
                            <details className="tool-panel p-3" open={enableHeartbeat || undefined}><summary className="cursor-pointer text-xs font-semibold text-slate-600 mb-3">{tr("心跳保活设置")}</summary><div className="p-3 border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 rounded-xl space-y-3">
                                <div className="flex items-center justify-between">
                                    <label className="flex items-center gap-2 font-bold cursor-pointer text-xs">
                                        <input
                                            type="checkbox" checked={enableHeartbeat}
                                            onChange={e => setEnableHeartbeat(e.target.checked)}
                                            className="rounded text-primary-600 focus:ring-primary-400"
                                        />
                                        <span>{tr("开启本地定时心跳保活帧 (Ping Heartbeat)")}</span>
                                    </label>
                                </div>
                                {enableHeartbeat && (
                                    <div className="grid grid-cols-2 gap-3 text-xs animate-in fade-in duration-200">
                                        <div className="space-y-1">
                                            <span className="text-slate-400">{tr("发送间隔 (秒):")}</span>
                                            <input
                                                type="number" className="w-full p-1.5 border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 rounded-md font-mono"
                                                value={heartbeatInterval}
                                                onChange={e => { const value = Number(e.target.value); setHeartbeatInterval(Number.isFinite(value) ? Math.min(3600, Math.max(1, value)) : 10); }}
                                            />
                                        </div>
                                        <div className="space-y-1">
                                            <span className="text-slate-400">{tr("心跳帧载荷 (文本):")}</span>
                                            <input
                                                className="w-full p-1.5 border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 rounded-md font-mono"
                                                value={heartbeatText}
                                                onChange={e => setHeartbeatText(e.target.value)}
                                            />
                                        </div>
                                    </div>
                                )}
                            </div></details>
                        </div>
                    ) : (
                        <div className="space-y-4">
                            <div className="flex gap-2">
                                <input
                                    className="flex-1 p-2.5 border rounded-xl font-mono text-xs border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 focus:outline-none"
                                    placeholder="https://html5demos.com/sse-demo.php"
                                    value={sseUrl}
                                    onChange={e => setSseUrl(e.target.value)}
                                    disabled={isConnected || isConnecting}
                                />
                                <Button
                                    onClick={handleToggleSse}
                                    className={`${isConnected ? 'bg-rose-600 hover:bg-rose-700' : 'bg-primary-600 hover:bg-primary-700'}`}
                                >
                                    {isConnected || isConnecting ? tr('停止监听') : tr('开启监听')}
                                </Button>
                            </div>
                            <div className="p-3 bg-amber-50 border border-amber-200 text-amber-800 rounded-xl text-xs space-y-1">
                                <span className="font-bold">{tr("📢 SSE 长连接协议特性:")}</span>
                                <p className="text-amber-700 leading-relaxed text-[11px]">
                                    {tr("Server-Sent Events 属于单向推送网络协议，浏览器通过 `EventSource` 请求建立并持续监听数据流响应。百宝箱已内置了针对 `onmessage` 默认推送事件以及自定义 `ping` 事件的异步捕获机制。")}</p>
                            </div>
                        </div>
                    )}
                </div>

                {/* Right Side: Log Time-Grid Grid View Console */}
                <div className="min-w-0 flex flex-col border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden min-h-[360px] shrink-0 bg-slate-950">
                    <div className="px-4 py-2.5 border-b border-slate-850 flex justify-between items-center flex-none">
                        <div className="flex items-center gap-2">
                            <div className={`w-2.5 h-2.5 rounded-full ${isConnected ? 'bg-emerald-500 animate-pulse' : 'bg-slate-600'}`}></div>
                            <span className="text-[10px] font-bold text-slate-300 uppercase tracking-widest">{tr("长连接事件诊断控制台")}</span>
                        </div>
                        <button
                            onClick={clearLogs}
                            className="text-[10px] px-2 py-0.5 border border-slate-800 hover:border-slate-700 rounded text-slate-500 hover:text-slate-300 font-bold transition-all"
                        >{tr("清屏")}</button><Button size="sm" variant="ghost" disabled={!logs.length} onClick={() => copyLogs(logs.map(log => `[${log.time}] ${log.type}: ${log.msg}`).join('\n'))}>{logsCopied ? tr('已复制') : tr('复制日志')}</Button>
                    </div>

                    <div className="flex-1 p-3 font-mono text-xs leading-relaxed overflow-y-auto space-y-2 select-text scrollbar-thin">
                        {logs.length === 0 ? (
                            <div className="h-full flex flex-col items-center justify-center text-slate-600 space-y-2 select-none">
                                <Activity className="w-8 h-8 stroke-1 animate-pulse" />
                                <p>{tr("等待网络连接建立以捕获长数据交互帧...")}</p>
                            </div>
                        ) : (
                            logs.map(log => (
                                <div key={log.id} className="border-b border-slate-900 pb-1.5 animate-in slide-in-from-bottom-1 duration-150">
                                    <div className="flex items-center gap-1.5 mb-1 text-slate-500">
                                        <span className="font-semibold text-slate-600">[{log.time}]</span>
                                        <span className={`px-1.5 py-0.2 rounded border text-[8px] font-bold tracking-wider uppercase ${getLogBadgeColor(log.type)}`}>
                                            {log.type}
                                        </span>
                                    </div>
                                    <pre className="text-slate-300 whitespace-pre-wrap break-all font-mono leading-relaxed pl-1">
                                        {log.msg}
                                    </pre>
                                </div>
                            ))
                        )}
                        <div ref={consoleEndRef}></div>
                    </div>

                </div>
            </CardContent>
        </Card>
    );
};
