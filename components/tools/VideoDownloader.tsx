import { readPreference, writePreference } from './shared/browserStorage';
import { useDraftState } from './shared/useDraftState';
import { useToolMode } from './shared/toolNavigation';
import { translateUi as tr, useLocaleRender } from '../../src/i18n/render';
import React, { useMemo, useState, useEffect, useRef } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clipboard,
  Cpu,
  Copy,
  Download,
  ExternalLink,
  FileDown,
  FileVideo,
  Link2,
  Loader2,
  PlayCircle,
  Smartphone,
  Terminal,
} from 'lucide-react';
import { Button } from '../ui/Button';
import { Card, CardContent, CardHeader } from '../ui/Card';
import { CodePanel, FieldLabel, Input, Textarea } from '../ui/ToolUi';
import { videoCatchWorkerCode } from './videoCatchWorkerCode';
import { notifyToast } from './shared/notifyToast';
import { useScratchpadStore } from './shared/scratchpadStore';
import shortcut from '../../src/video-shortcut.json';

type Platform = 'direct' | 'bilibili' | 'douyin' | 'xiaohongshu' | 'pinterest' | 'vimeo' | 'twitter' | 'generic';
type ParseMode = 'url' | 'source';
type ParseStatus = 'idle' | 'parsing' | 'success' | 'warning' | 'error';
type WorkerHealthState = 'idle' | 'checking' | 'ready' | 'error';

interface VideoCapabilityBoundary {
  label: string;
  support: string;
  boundary: string;
}

interface VideoFormat {
  id: string;
  quality: string;
  format: string;
  url: string;
  resolution?: string;
  fileSize?: string;
  source: string;
  referer?: string;
}

interface ParseResult {
  title: string;
  platform: Platform;
  thumbnail?: string;
  author?: string;
  duration?: string;
  formats: VideoFormat[];
  warnings: string[];
}

interface VimeoProgressiveFile {
  height?: number;
  mime?: string;
  quality?: string;
  url: string;
  width?: number;
}

interface VimeoHlsCdn {
  url?: string;
}

interface VimeoConfig {
  request?: {
    files?: {
      progressive?: VimeoProgressiveFile[];
      hls?: {
        cdns?: Record<string, VimeoHlsCdn>;
      };
    };
  };
  video?: {
    duration?: number;
    owner?: {
      name?: string;
    };
    thumbs?: Record<string, string>;
    title?: string;
  };
}

interface BilibiliViewResponse {
  data?: {
    cid?: number;
    duration?: number;
    owner?: {
      name?: string;
    };
    pic?: string;
    title?: string;
  };
  message?: string;
}

interface BilibiliDurl {
  size?: number;
  url: string;
}

interface BilibiliDashVideo {
  base_url?: string;
  baseUrl?: string;
  height?: number;
  id?: number;
  mimeType?: string;
  width?: number;
}

interface BilibiliPlayResponse {
  data?: {
    dash?: {
      video?: BilibiliDashVideo[];
    };
    durl?: BilibiliDurl[];
    quality?: number;
  };
}

const DIRECT_MEDIA_RE = /\.(mp4|m4v|webm|mov|m3u8|mpd)(?:[?#].*)?$/i;
const MEDIA_URL_RE = /https?:\\?\/\\?\/[^"'<>\\\s]+?\.(?:mp4|m4v|webm|mov|m3u8|mpd)(?:\?[^"'<>\\\s]*)?/gi;

const platformLabels: Record<Platform, string> = {
  direct: '直链',
  bilibili: 'Bilibili',
  douyin: '抖音',
  xiaohongshu: '小红书',
  pinterest: 'Pinterest',
  vimeo: 'Vimeo',
  twitter: 'Twitter / X',
  generic: '通用网页',
};

const platformHints: Record<Platform, string> = {
  direct: '浏览器可直接打开或保存。HLS/DASH 流建议用 ffmpeg 下载。',
  bilibili: 'Bilibili 下载通常需要 Referer，请复制命令或在下载器里带上请求头。',
  douyin: '抖音分享页经常要求中国大陆网络环境，并可能被 CORS 或风控拦截。',
  xiaohongshu: '小红书页面数据常在源码 JSON 中，跨域失败时可粘贴页面源码解析。',
  pinterest: 'Pinterest 的 HLS 资源通常需要 Referer；m3u8 可用 ffmpeg 转存。',
  vimeo: 'Vimeo 公开视频通常可解析 progressive MP4；私有视频取决于页面权限。',
  twitter: 'Twitter/X 公开视频常需要登录态或专用解析器，纯浏览器可能无法直接取到资源。',
  generic: '通用模式会扫描页面中的 video/source 标签、JSON 配置和媒体直链。',
};

const sampleUrl = 'https://vimeo.com/76979871';
const WORKER_ENDPOINT_STORAGE_KEY = 'video-catch-worker-endpoint';
export const DEFAULT_WORKER_ENDPOINT = shortcut.workerEndpoint;
const SHORTCUT_FILE_PATH = `${import.meta.env.BASE_URL}shortcuts/${shortcut.filename}?v=${shortcut.sha256.slice(0, 12)}`;

export const videoCapabilityBoundaries: VideoCapabilityBoundary[] = [
  {
    label: '直链 / HLS / DASH',
    support: '本地识别 mp4、webm、m3u8、mpd 等媒体直链并生成下载命令。',
    boundary: '无法绕过需要登录、签名 URL 或短时效鉴权的资源。',
  },
  {
    label: '页面源码扫描',
    support: '适合在跨域失败时粘贴 HTML/JSON，扫描 video/source 标签和常见媒体字段。',
    boundary: '如果平台把真实地址放在加密脚本、接口鉴权或客户端运行态中，源码扫描可能为空。',
  },
  {
    label: 'Vimeo / Bilibili 尝试解析',
    support: '优先处理公开视频和可见页面配置，必要时给出 Referer/ffmpeg 建议。',
    boundary: '私有视频、地区限制、风控、DRM、登录态和版权限制不会被绕过。',
  },
  {
    label: '私有 Cloudflare Worker',
    support: '可改善 CORS 受限页面的抓取与解析，并由用户自己控制访问端点。',
    boundary: '它不是破解器，不绕过登录、DRM、地区、风控、版权或平台 ToS 限制。',
  },
];

const decodeHtml = (value: string) => {
  const textarea = document.createElement('textarea');
  textarea.innerHTML = value;
  return textarea.value;
};

const normalizeEscapedText = (value: string) =>
  value
    .replace(/\\u002F/gi, '/')
    .replace(/\\\//g, '/')
    .replace(/&amp;/g, '&');

const extractFirstUrl = (value: string) => {
  const match = value.match(/https?:\/\/[^\s"'<>]+/i);
  return match?.[0] ?? value.trim();
};

const detectPlatform = (input: string): Platform => {
  try {
    const url = new URL(extractFirstUrl(input));
    const host = url.hostname.replace(/^www\./, '').toLowerCase();
    if (DIRECT_MEDIA_RE.test(url.href)) return 'direct';
    if (host.includes('bilibili.com') || host === 'b23.tv') return 'bilibili';
    if (host.includes('douyin.com')) return 'douyin';
    if (host.includes('xiaohongshu.com') || host.includes('xhslink.com')) return 'xiaohongshu';
    if (host.includes('pinterest.') || host === 'pin.it') return 'pinterest';
    if (host.includes('vimeo.com')) return 'vimeo';
    if (host.includes('twitter.com') || host === 'x.com') return 'twitter';
    return 'generic';
  } catch {
    return 'generic';
  }
};

const toAbsoluteUrl = (candidate: string, baseUrl: string) => {
  const cleaned = decodeHtml(normalizeEscapedText(candidate)).trim();
  try {
    return new URL(cleaned, baseUrl).href;
  } catch {
    return cleaned;
  }
};

const getExtension = (url: string) => {
  const pathname = (() => {
    try {
      return new URL(url).pathname;
    } catch {
      return url;
    }
  })();
  return pathname.match(/\.([a-z0-9]+)$/i)?.[1]?.toLowerCase() ?? 'video';
};

const uniqueFormats = (formats: VideoFormat[]) => {
  const seen = new Set<string>();
  return formats.filter(format => {
    const key = format.url;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};

const normalizeWorkerEndpoint = (value: string) => value.trim().replace(/\/+$/, '');

const guessQuality = (url: string, index: number) => {
  const decoded = decodeURIComponent(url);
  const explicit = decoded.match(/(?:^|[^\d])((?:2160|1440|1080|720|540|480|360|240)p?)(?:[^\d]|$)/i)?.[1];
  if (explicit) return explicit.toUpperCase().replace('P', 'P');
  if (/m3u8/i.test(url)) return 'HLS';
  if (/mpd/i.test(url)) return 'DASH';
  return index === 0 ? '默认' : `候选 ${index + 1}`;
};

const getMetaContent = (html: string, property: string) => {
  const pattern = new RegExp(`<meta[^>]+(?:property|name)=["']${property}["'][^>]+content=["']([^"']+)["'][^>]*>`, 'i');
  return decodeHtml(html.match(pattern)?.[1] ?? '');
};

const getPageTitle = (html: string) =>
  decodeHtml(
    getMetaContent(html, 'og:title') ||
      html.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1]?.trim() ||
      '未命名视频',
  );

const formatsFromText = (text: string, pageUrl: string, source: string, referer?: string) => {
  const normalized = normalizeEscapedText(text);
  const matches = Array.from(normalized.matchAll(MEDIA_URL_RE));
  const formats = matches.map((match, index) => {
    const url = toAbsoluteUrl(match[0], pageUrl);
    return {
      id: `${source}-${index}-${url.slice(-12)}`,
      quality: guessQuality(url, index),
      format: getExtension(url),
      url,
      source,
      referer,
    };
  });

  const tagFormats = Array.from(normalized.matchAll(/<(?:source|video)[^>]+src=["']([^"']+)["'][^>]*>/gi)).map((match, index) => {
    const url = toAbsoluteUrl(match[1], pageUrl);
    return {
      id: `${source}-tag-${index}`,
      quality: guessQuality(url, index),
      format: getExtension(url),
      url,
      source: `${source} 标签`,
      referer,
    };
  });

  return uniqueFormats([...formats, ...tagFormats]);
};

const fetchText = async (url: string, signal?: AbortSignal) => {
  const response = await fetch(url, {
    credentials: 'omit',
    signal,
    headers: {
      Accept: 'text/html,application/json;q=0.9,*/*;q=0.8',
    },
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.text();
};

const fetchJson = async <T,>(url: string, signal?: AbortSignal): Promise<T> => {
  const response = await fetch(url, {
    credentials: 'omit',
    signal,
    headers: {
      Accept: 'application/json,text/plain;q=0.9,*/*;q=0.8',
    },
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
};

const parseDirect = (url: string): ParseResult => ({
  title: decodeURIComponent(url.split('/').pop()?.split('?')[0] || 'video'),
  platform: 'direct',
  formats: [
    {
      id: 'direct-0',
      quality: guessQuality(url, 0),
      format: getExtension(url),
      url,
      source: '媒体直链',
    },
  ],
  warnings: [],
});

const parseVimeo = async (url: string, signal?: AbortSignal): Promise<ParseResult> => {
  const id = url.match(/vimeo\.com\/(?:video\/)?(\d+)/i)?.[1];
  if (!id) throw new Error('没有识别到 Vimeo 视频 ID');

  const config = await fetchJson<VimeoConfig>(`https://player.vimeo.com/video/${id}/config`, signal);
  const progressive = config?.request?.files?.progressive ?? [];
  const hls = config?.request?.files?.hls?.cdns;
  const hlsFormats = hls
    ? Object.values(hls).flatMap((cdn, index) =>
        cdn?.url
          ? [{
              id: `vimeo-hls-${index}`,
              quality: 'HLS',
              format: 'm3u8',
              url: cdn.url,
              source: 'Vimeo playerConfig',
            }]
          : [],
      )
    : [];

  const formats = uniqueFormats([
    ...progressive.map((item, index) => ({
      id: `vimeo-progressive-${index}`,
      quality: item.quality || guessQuality(item.url, index),
      format: item.mime?.split('/').pop() || getExtension(item.url),
      resolution: item.width && item.height ? `${item.width}x${item.height}` : undefined,
      url: item.url,
      source: 'Vimeo progressive',
    })),
    ...hlsFormats,
  ]);

  return {
    title: config?.video?.title || 'Vimeo 视频',
    platform: 'vimeo',
    thumbnail: config?.video?.thumbs?.base || config?.video?.thumbs?.['640'],
    author: config?.video?.owner?.name,
    duration: config?.video?.duration ? `${Math.round(config.video.duration)} 秒` : undefined,
    formats,
    warnings: formats.length ? [] : ['Vimeo 配置可访问，但没有发现可下载的 progressive/HLS 资源。'],
  };
};

const parseBilibili = async (url: string, signal?: AbortSignal): Promise<ParseResult> => {
  const bvid = url.match(/\/video\/(BV[a-zA-Z0-9]+)/)?.[1] || url.match(/\b(BV[a-zA-Z0-9]{10,})\b/)?.[1];
  if (!bvid) throw new Error('没有识别到 Bilibili BV 号');

  const view = await fetchJson<BilibiliViewResponse>(`https://api.bilibili.com/x/web-interface/view?bvid=${encodeURIComponent(bvid)}`, signal);
  const cid = view?.data?.cid;
  if (!cid) throw new Error(view?.message || '无法读取 Bilibili cid');

  const play = await fetchJson<BilibiliPlayResponse>(
    `https://api.bilibili.com/x/player/playurl?bvid=${encodeURIComponent(bvid)}&cid=${cid}&fnval=16&fourk=1`, signal,
  );
  const durl = play?.data?.durl ?? [];
  const dashVideo = play?.data?.dash?.video ?? [];
  const formats = uniqueFormats([
    ...durl.map((item, index) => ({
      id: `bili-durl-${index}`,
      quality: play?.data?.quality ? `${play.data.quality}P` : guessQuality(item.url, index),
      format: getExtension(item.url),
      fileSize: item.size ? `${(item.size / 1024 / 1024).toFixed(1)} MB` : undefined,
      url: item.url,
      source: 'Bilibili playurl',
      referer: 'https://www.bilibili.com/',
    })),
    ...dashVideo.map((item, index) => ({
      id: `bili-dash-${index}`,
      quality: item.id ? `${item.id}P` : guessQuality(item.baseUrl || item.base_url || '', index),
      format: item.mimeType?.split('/').pop() || 'm4s',
      resolution: item.width && item.height ? `${item.width}x${item.height}` : undefined,
      url: item.baseUrl || item.base_url || '',
      source: 'Bilibili DASH',
      referer: 'https://www.bilibili.com/',
    })),
  ]);

  return {
    title: view?.data?.title || 'Bilibili 视频',
    platform: 'bilibili',
    thumbnail: view?.data?.pic,
    author: view?.data?.owner?.name,
    duration: view?.data?.duration ? `${view.data.duration} 秒` : undefined,
    formats,
    warnings: [
      '浏览器直接下载 Bilibili 资源可能被 Referer 拦截；复制 curl/ffmpeg 命令更稳定。',
      ...(formats.length ? [] : ['公开 API 响应成功，但没有发现可下载格式。']),
    ],
  };
};

const parseGenericPage = async (url: string, platform: Platform, signal?: AbortSignal): Promise<ParseResult> => {
  const html = await fetchText(url, signal);
  const formats = formatsFromText(html, url, '页面源码', platform === 'pinterest' ? 'https://www.pinterest.com/' : undefined);
  return {
    title: getPageTitle(html),
    platform,
    thumbnail: getMetaContent(html, 'og:image') || undefined,
    author: getMetaContent(html, 'author') || undefined,
    formats,
    warnings: formats.length ? [] : ['页面可访问，但没有扫描到 mp4、m3u8、webm 或 DASH 地址。'],
  };
};

export const parseFromSource = (source: string, pageUrl: string, platform: Platform): ParseResult => {
  const baseUrl = pageUrl || window.location.href;
  const formats = formatsFromText(source, baseUrl, '粘贴源码', platform === 'pinterest' ? 'https://www.pinterest.com/' : undefined);
  return {
    title: getPageTitle(source),
    platform,
    thumbnail: getMetaContent(source, 'og:image') || undefined,
    author: getMetaContent(source, 'author') || undefined,
    formats,
    warnings: formats.length ? [] : ['源码中没有扫描到可识别的视频资源地址。'],
  };
};

const parseWithWorker = async (endpoint: string, url: string, token = '', signal?: AbortSignal): Promise<ParseResult> => {
  const apiUrl = `${normalizeWorkerEndpoint(endpoint)}/api/extract`;
  const response = await fetch(apiUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    signal,
    body: JSON.stringify({ url }),
  });
  const payload = await response.json().catch(() => null);

  if (!response.ok || !payload?.ok) {
    throw new Error(payload?.error || `Worker HTTP ${response.status}`);
  }

  const resultPlatform = (payload.platform || detectPlatform(url)) as Platform;
  const formats = uniqueFormats((payload.formats || []).map((format: Partial<VideoFormat>, index: number) => {
    const formatUrl = format.url || '';
    return {
      id: `worker-${index}-${formatUrl.slice(-12)}`,
      quality: format.quality || guessQuality(formatUrl, index),
      format: format.format || getExtension(formatUrl),
      resolution: format.resolution,
      fileSize: format.fileSize,
      url: formatUrl,
      source: format.source || 'Cloudflare Worker',
      referer: format.referer,
    };
  }));

  return {
    title: payload.title || '视频',
    platform: resultPlatform,
    thumbnail: payload.thumbnail || undefined,
    author: payload.author || undefined,
    duration: payload.duration || undefined,
    formats,
    warnings: payload.warnings || [],
  };
};

const checkWorkerHealth = async (endpoint: string, signal?: AbortSignal) => {
  const response = await fetch(`${normalizeWorkerEndpoint(endpoint)}/health`, {
    headers: { Accept: 'application/json' },
    signal,
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok || payload?.ok !== true) {
    throw new Error(payload?.error || `Worker HTTP ${response.status}`);
  }
  return payload as { supported?: string[]; unsupported?: string[] };
};

const shellQuote = (value: string) => `'${value.replace(/'/g, "'\\''")}'`;
export const buildCommand = (format: VideoFormat) => {
  const extension = /^[a-z0-9]+$/i.test(format.format) ? format.format : 'mp4';
  const output = `video.${extension === 'm3u8' || extension === 'mpd' ? 'mp4' : extension}`;
  const referer = format.referer?.replace(/[\r\n]/g, '');
  const header = referer ? ` -H ${shellQuote(`Referer: ${referer}`)}` : '';
  if (extension === 'm3u8' || extension === 'mpd') {
    return `ffmpeg${referer ? ` -headers ${shellQuote(`Referer: ${referer}\r\n`)}` : ''} -i ${shellQuote(format.url)} -c copy ${shellQuote(output)}`;
  }
  return `curl -L${header} -o ${shellQuote(output)} ${shellQuote(format.url)}`;
};

const getBlockedWarning = (platform: Platform) =>
  `浏览器无法直接访问该页面或接口，常见原因是 CORS、登录态、地区限制或平台风控。你仍可以打开原页面，查看网页源码后粘贴到“源码解析”模式中扫描媒体地址。${tr(platformHints[platform])}`;

export const VideoDownloader: React.FC = () => {
  useLocaleRender();
  const [panel, setPanel] = useToolMode<'default' | 'shortcut'>('default');
  const shortcutPanel = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (panel === 'shortcut') shortcutPanel.current?.scrollIntoView({ block: 'nearest' });
  }, [panel]);
  const [mode, setMode] = useState<ParseMode>('url');
  const parseRef = useRef<AbortController | null>(null);
  const healthRef = useRef<AbortController | null>(null);
  useEffect(() => () => { const parse = parseRef.current; const health = healthRef.current; parseRef.current = null; healthRef.current = null; parse?.abort(); health?.abort(); }, []);
  const [input, setInput] = useDraftState("components/tools/VideoDownloader.tsx:VideoDownloader:input", sampleUrl);
  const [workerToken, setWorkerToken] = useState('');
  const [workerEndpoint, setWorkerEndpoint] = useState(() => readPreference(WORKER_ENDPOINT_STORAGE_KEY) || DEFAULT_WORKER_ENDPOINT);
  const [workerHealth, setWorkerHealth] = useState<WorkerHealthState>('idle');
  const [workerHealthMessage, setWorkerHealthMessage] = useState('');
  const [source, setSource] = useDraftState("components/tools/VideoDownloader.tsx:VideoDownloader:source", '');
  const [status, setStatus] = useState<ParseStatus>('idle');
  const [message, setMessage] = useState('');
  const [result, setResult] = useState<ParseResult | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [showWorkerInfo, setShowWorkerInfo] = useState(false);
  const [workerScriptCopied, setWorkerScriptCopied] = useState(false);

  const copyWorkerScript = async () => {
    try { await navigator.clipboard.writeText(videoCatchWorkerCode); } catch (error) { notifyToast({ title: tr('复制失败'), description: (error as Error).message, tone: 'error' }); return; }
    setWorkerScriptCopied(true);
    window.setTimeout(() => setWorkerScriptCopied(false), 2000);
  };

  const targetUrl = useMemo(() => extractFirstUrl(input), [input]);
  const platform = useMemo(() => detectPlatform(input), [input]);
  const selectedFormats = result?.formats ?? [];
  const hasPreview = selectedFormats.some(format => ['mp4', 'm4v', 'webm', 'mov'].includes(format.format));
  const previewUrl = selectedFormats.find(format => ['mp4', 'm4v', 'webm', 'mov'].includes(format.format))?.url;

  const copyText = async (id: string, text: string) => {
    try { await navigator.clipboard.writeText(text); } catch (error) { notifyToast({ title: tr('复制失败'), description: (error as Error).message, tone: 'error' }); return; }
    setCopiedId(id);
    window.setTimeout(() => setCopiedId(current => (current === id ? null : current)), 1200);
  };

  const stashFormat = async (format: VideoFormat) => {
    try { await useScratchpadStore.getState().addItemAsync({
      name: `video_${format.quality}_${Date.now()}.txt`,
      content: `${format.url}\n\n${buildCommand(format)}`,
      type: 'text',
      mimeType: 'text/plain',
      sourceTool: '视频下载解析器',
    });
    notifyToast({ title: '视频候选已送入暂存箱', description: format.quality, tone: 'success' });
    } catch (error) { notifyToast({ title: tr('暂存失败'), description: (error as Error).message, tone: 'error' }); }
  };

  const handleWorkerEndpointChange = (value: string) => {
    healthRef.current?.abort(); healthRef.current = null;
    setWorkerEndpoint(value);
    setWorkerHealth('idle');
    setWorkerHealthMessage('');
    const normalized = normalizeWorkerEndpoint(value);
    if (normalized) {
      writePreference(WORKER_ENDPOINT_STORAGE_KEY, normalized);
    } else {
      writePreference(WORKER_ENDPOINT_STORAGE_KEY, null);
    }
  };

  const runWorkerHealthCheck = async () => {
    const endpoint = normalizeWorkerEndpoint(workerEndpoint);
    if (!endpoint) {
      setWorkerHealth('error');
      setWorkerHealthMessage('请先填入您自己的 Cloudflare Worker API 域名。');
      return;
    }
    healthRef.current?.abort();
    const controller = new AbortController(); healthRef.current = controller;
    const timeoutId = window.setTimeout(() => controller.abort(), 5000);
    setWorkerHealth('checking');
    setWorkerHealthMessage('');
    try {
      const payload = await checkWorkerHealth(endpoint, controller.signal);
      if (healthRef.current !== controller) return;
      setWorkerHealth('ready');
      setWorkerHealthMessage(`Worker 可用。支持：${payload.supported?.join('、') || '公开视频解析'}。`);
      notifyToast({ title: 'Worker 健康检查通过', description: endpoint, tone: 'success' });
    } catch (err) {
      if (healthRef.current !== controller) return;
      const message = err instanceof Error && err.name === 'AbortError'
        ? 'Worker 健康检查超时，请确认域名和网络。'
        : err instanceof Error ? err.message : 'Worker 健康检查失败';
      setWorkerHealth('error');
      setWorkerHealthMessage(message);
      notifyToast({ title: 'Worker 健康检查失败', description: message, tone: 'error' });
    } finally {
      window.clearTimeout(timeoutId);
      if (healthRef.current === controller) healthRef.current = null;
    }
  };

  const parse = async () => {
    if (parseRef.current) return;
    const controller = new AbortController(); parseRef.current = controller;
    const deadline = setTimeout(() => controller.abort(new DOMException(tr('解析超时，请重试。'), 'TimeoutError')), 30000);
    setStatus('parsing');
    setMessage('');
    setResult(null);

    try {
      const nextPlatform = detectPlatform(input);
      let nextResult: ParseResult;

      if (mode === 'source') {
        nextResult = parseFromSource(source, targetUrl, nextPlatform);
      } else if (normalizeWorkerEndpoint(workerEndpoint)) {
        nextResult = await parseWithWorker(workerEndpoint, targetUrl, workerToken, controller.signal);
      } else if (nextPlatform === 'direct') {
        nextResult = parseDirect(targetUrl);
      } else if (nextPlatform === 'vimeo') {
        nextResult = await parseVimeo(targetUrl, controller.signal);
      } else if (nextPlatform === 'bilibili') {
        nextResult = await parseBilibili(targetUrl, controller.signal);
      } else {
        nextResult = await parseGenericPage(targetUrl, nextPlatform, controller.signal);
      }

      if (parseRef.current !== controller) return;
      setResult(nextResult);
      if (nextResult.formats.length === 0 || nextResult.warnings.length > 0) {
        setStatus(nextResult.formats.length ? 'warning' : 'error');
        setMessage(nextResult.warnings[0] || '没有发现可下载的视频地址。');
      } else {
        setStatus('success');
        setMessage(`已找到 ${nextResult.formats.length} 个候选视频地址。`);
      }
    } catch (error) {
      if (parseRef.current !== controller) return;
      if (controller.signal.aborted) { setStatus('warning'); setMessage(controller.signal.reason instanceof Error ? controller.signal.reason.message : tr('解析已取消。')); return; }
      const nextPlatform = detectPlatform(input);
      setStatus('warning');
      setMessage(`${normalizeWorkerEndpoint(workerEndpoint) ? '私有 Worker 解析失败，可切换源码解析或检查 Worker 健康状态。' : getBlockedWarning(nextPlatform)}（${error instanceof Error ? error.message : '解析失败'}）`);
      setResult({
        title: normalizeWorkerEndpoint(workerEndpoint) ? 'Worker 解析失败' : '解析受限',
        platform: nextPlatform,
        formats: [],
        warnings: [normalizeWorkerEndpoint(workerEndpoint) ? '请确认 Worker 已部署、域名正确、允许 CORS，并通过健康检查。' : getBlockedWarning(nextPlatform)],
      });
    } finally {
      clearTimeout(deadline);
      if (parseRef.current === controller) parseRef.current = null;
    }
  };

  return (
    <Card className="flex h-full flex-col">
      <CardHeader
        title={tr("视频下载解析器")}
        description={tr("本地优先解析媒体直链、公开页面和源码中的视频资源；平台受登录态、地区、CORS 与风控限制，私有 Worker 为可选增强。")}
        actions={
          <div className="flex rounded-lg border border-slate-200 bg-slate-50 p-1">
            <button
              type="button"
              disabled={status === 'parsing'} onClick={() => setMode('url')}
              className={`inline-flex h-8 items-center gap-2 rounded-md px-3 text-xs font-semibold transition-colors ${
                mode === 'url' ? 'bg-white text-slate-950 shadow-sm' : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              <Link2 className="h-3.5 w-3.5" />
              {tr("链接")}</button>
            <button
              type="button"
              disabled={status === 'parsing'} onClick={() => setMode('source')}
              className={`inline-flex h-8 items-center gap-2 rounded-md px-3 text-xs font-semibold transition-colors ${
                mode === 'source' ? 'bg-white text-slate-950 shadow-sm' : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              <Clipboard className="h-3.5 w-3.5" />
              {tr("源码")}</button>
          </div>
        }
      />

      <CardContent className="app-scrollbar min-h-0 flex-1 overflow-auto p-0">
        <div className="grid min-h-full grid-cols-1 lg:grid-cols-[minmax(22rem,0.9fr)_minmax(0,1.4fr)]">
          <div className="border-b border-slate-200 bg-slate-50 p-5 lg:border-b-0 lg:border-r">
            <div className="space-y-4">
              <div>
                <FieldLabel hint={tr(platformLabels[platform])}>{tr("视频页面或媒体直链")}</FieldLabel>
                <Input
                  disabled={status === 'parsing'} value={input}
                  onChange={event => setInput(event.target.value)}
                  placeholder={tr("粘贴 Bilibili / Vimeo / Pinterest / mp4 / m3u8 链接")}
                  className="font-mono"
                />
              </div>

              <details className="tool-panel p-3"><summary className="cursor-pointer text-xs font-semibold text-slate-600 mb-3">{tr("解析端点与健康检查")}</summary><div>
                <label className="mb-3 block text-xs">Worker access token (optional, session only)
                  <Input type="password" autoComplete="off" aria-label="Worker access token" value={workerToken} onChange={event => setWorkerToken(event.target.value)} className="mt-1" />
                </label>
                <FieldLabel hint={workerEndpoint ? tr('优先使用') : tr('可选')}>Cloudflare Worker API</FieldLabel>
                <div className="flex gap-2">
                  <Input
                    value={workerEndpoint}
                    onChange={event => handleWorkerEndpointChange(event.target.value)}
                    placeholder="https://your-worker.your-name.workers.dev"
                    className="font-mono"
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={runWorkerHealthCheck}
                    isLoading={workerHealth === 'checking'}
                  >
                    {tr("检测")}</Button>
                </div>
                <div className={`mt-1 text-[11px] leading-5 ${
                  workerHealth === 'ready' ? 'text-emerald-700 dark:text-emerald-300' : workerHealth === 'error' ? 'text-amber-700 dark:text-amber-300' : 'text-slate-500'
                }`}>
                  {workerHealthMessage || (workerEndpoint === DEFAULT_WORKER_ENDPOINT
                    ? tr('默认使用 sopace 公共 Worker；您也可以替换为自己的 Cloudflare Worker，建议先点击检测。')
                    : workerEndpoint
                      ? tr('填入后会优先调用您配置的 Worker；建议先点击检测。')
                      : tr('未配置 Worker 时仅使用浏览器本地能力，部分平台将受限于跨域报错。'))}
                </div>
              </div>

              </details>
              {mode === 'source' && (
                <div>
                  <FieldLabel hint={tr("跨域失败时使用")}>{tr("页面源码 / JSON 配置")}</FieldLabel>
                  <Textarea
                    disabled={status === 'parsing'} value={source}
                    onChange={event => setSource(event.target.value)}
                    placeholder={tr("粘贴网页源码、__INITIAL_STATE__、playerConfig 或接口 JSON...")}
                    className="min-h-56 resize-y font-mono text-xs"
                  />
                </div>
              )}

              <Button
                onClick={parse}
                disabled={!targetUrl || (mode === 'source' && !source.trim())}
                isLoading={status === 'parsing'}
                icon={status === 'parsing' ? <Loader2 className="h-4 w-4 animate-spin" /> : <PlayCircle className="h-4 w-4" />}
                className="w-full"
              >
                {tr("开始解析")}</Button>
              {status === 'parsing' && <Button variant="secondary" onClick={() => parseRef.current?.abort(new DOMException(tr('解析已取消。'), 'AbortError'))}>{tr('取消')}</Button>}

              <details
                className="tool-panel p-4"
                ref={shortcutPanel}
                open={panel === 'shortcut'}
                onToggle={event => setPanel(event.currentTarget.open ? 'shortcut' : 'default')}
              >
                <summary className="cursor-pointer text-sm font-semibold text-slate-800">
                  <span className="inline-flex items-center gap-2 align-middle">
                    <Smartphone className="h-4 w-4" aria-hidden="true" />
                    {tr("iPhone 快捷指令")}
                  </span>
                </summary>
                <div className="mt-3 flex flex-wrap gap-2">
                  <a
                    href={SHORTCUT_FILE_PATH}
                    download={`${shortcut.name}.shortcut`}
                    className="ui-button ui-button--primary inline-flex min-h-10 grow items-center justify-center gap-2 border px-3 font-medium"
                  >
                    <FileDown className="h-4 w-4" aria-hidden="true" />
                    {tr("下载快捷指令")}
                  </a>
                  <Button
                    type="button"
                    variant="secondary"
                    className="grow"
                    icon={copiedId === 'shortcut' ? <CheckCircle2 className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                    onClick={() => copyText('shortcut', new URL(SHORTCUT_FILE_PATH, document.baseURI).href)}
                  >
                    <span aria-live="polite">{copiedId === 'shortcut' ? tr('已复制') : tr('复制下载链接')}</span>
                  </Button>
                </div>
                <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-xs leading-5 text-slate-700">
                  <li>{tr('在 iPhone 的“文件”中打开下载的 .shortcut 文件。已安装旧版时，请选择替换。')}</li>
                  <li>{tr('从分享菜单选择“视频下载解析器”，或直接运行快捷指令并粘贴分享文字。')}</li>
                  <li>{tr('按提示允许联网和添加到相册。找不到视频时，在图库中选择“按最近添加排序”。')}</li>
                </ol>
                <p className="mt-3 border-t border-slate-200 pt-3 text-xs leading-5 text-slate-500">
                  {tr('MP4、MOV 和 M4V 直链由本机下载。网页链接会发送到默认解析服务')}
                  {' '}<span className="break-all font-mono">{DEFAULT_WORKER_ENDPOINT}</span>
                </p>
              </details>
              <div className="tool-section overflow-hidden rounded-xl border border-slate-200/80 bg-white/50 p-4 shadow-sm backdrop-blur-sm transition-all duration-300">
                <button aria-expanded={showWorkerInfo}
                  type="button"
                  onClick={() => setShowWorkerInfo(!showWorkerInfo)}
                  className="flex min-h-8 w-full items-center justify-between text-left text-sm font-semibold text-slate-800 hover:text-slate-900"
                >
                  <span className="flex items-center gap-2">
                    <Cpu className={`h-4 w-4 transition-transform duration-500 ${showWorkerInfo ? 'text-indigo-600 rotate-180' : 'text-slate-500'}`} />
                    {tr("配置解析 Worker")}</span>
                  {showWorkerInfo ? (
                    <ChevronUp className="h-4 w-4 text-slate-500 transition-transform duration-300" />
                  ) : (
                    <ChevronDown className="h-4 w-4 text-slate-500 transition-transform duration-300" />
                  )}
                </button>

                {showWorkerInfo ? (
                  <div className="mt-3 space-y-3 border-t border-slate-100 pt-3 text-xs leading-5 text-slate-600 transition-all duration-300">
                    <p className="text-slate-500">
                      {tr("默认提供 sopace 公共 Worker 作为开箱即用的解析端点；您也可以替换为自己的 Cloudflare Worker。多数视频平台存在 CORS、登录态、地区、风控、DRM 或版权限制，Worker 只能改善由 CORS 导致的抓取失败，不会绕过平台权限或内容保护。")}</p>
                    <div className="grid gap-2 md:grid-cols-2">
                      {videoCapabilityBoundaries.map(item => (
                        <div key={item.label} className="rounded-lg border border-slate-200 bg-white p-2.5">
                          <div className="font-semibold text-slate-800">{tr(item.label)}</div>
                          <div className="mt-1 text-slate-600">{tr(item.support)}</div>
                          <div className="mt-1 text-amber-700 dark:text-amber-300">{tr("边界：")}{tr(item.boundary)}</div>
                        </div>
                      ))}
                    </div>
                    <div className="rounded-lg bg-slate-50 p-2.5">
                      <div className="mb-1 font-semibold text-slate-800">{tr("极速部署步骤：")}</div>
                      <ol className="list-decimal pl-4 space-y-1 text-slate-600">
                        <li>
                          {tr("登录")}<a href="https://dash.cloudflare.com" target="_blank" rel="noreferrer" className="text-indigo-600 underline hover:text-indigo-700">{tr("Cloudflare 仪表盘")}</a>{tr("，创建一个新的 Workers。")}</li>
                        <li>
                          {tr("复制下方完整的解析脚本代码。")}</li>
                        <li>
                          {tr("在 Cloudflare 网页编辑器中清空原有内容，粘贴脚本并点击「Deploy」。")}</li>
                        <li>
                          {tr("复制部署成功后的 API 域名，填入上方的「Cloudflare Worker API」框中。")}</li>
                      </ol>
                    </div>
                    <div className="flex flex-col gap-2">
                      <Button
                        size="sm"
                        variant={workerScriptCopied ? 'secondary' : 'primary'}
                        icon={workerScriptCopied ? <CheckCircle2 className="h-3.5 w-3.5 text-green-600" /> : <Copy className="h-3.5 w-3.5" />}
                        onClick={copyWorkerScript}
                        className="w-full justify-center py-2"
                      >
                        {workerScriptCopied ? tr('已复制 Worker 脚本！') : tr('一键复制 Worker 脚本')}
                      </Button>
                      <div className="relative">
                        <div className="absolute right-2 top-2 z-10 rounded bg-slate-800/80 px-2 py-0.5 text-[10px] text-white">
                          PREVIEW
                        </div>
                        <CodePanel muted className="max-h-36 overflow-y-auto font-mono text-[10px] leading-4 scrollbar-thin scrollbar-thumb-slate-300">
                          {videoCatchWorkerCode}
                        </CodePanel>
                      </div>
                    </div>
                  </div>
                ) : (
                  <p className="mt-2 text-xs leading-5 text-slate-500">
                    {tr("默认使用 sopace 公共 Worker；填入自有 Worker 域名后会优先调用您的配置。清空后仅使用浏览器本地能力，部分平台将受限于跨域报错。")}</p>
                )}
              </div>

              <div className="tool-panel p-4">
                <div className="mb-2 text-xs font-semibold uppercase text-slate-500">{tr("平台提示")}</div>
                <p className="text-sm leading-6 text-slate-700">{tr(platformHints[platform])}</p>
              </div>

              <details className="tool-panel p-4"><summary className="cursor-pointer text-xs font-semibold text-slate-500 mb-3">{tr("能力矩阵")}</summary><div>
                <div className="grid gap-2 text-xs text-slate-600">
                  <div className="flex justify-between gap-3"><span>{tr("媒体直链 / m3u8 / mpd")}</span><strong className="text-emerald-700 dark:text-emerald-300">{tr("本地可用")}</strong></div>
                  <div className="flex justify-between gap-3"><span>{tr("页面源码扫描")}</span><strong className="text-emerald-700 dark:text-emerald-300">{tr("本地可用")}</strong></div>
                  <div className="flex justify-between gap-3"><span>{tr("Vimeo / Bilibili 公开接口")}</span><strong className="text-amber-700 dark:text-amber-300">{tr("受 CORS/权限影响")}</strong></div>
                  <div className="flex justify-between gap-3"><span>{tr("抖音 / 小红书 / Pinterest")}</span><strong className="text-amber-700 dark:text-amber-300">{tr("建议私有 Worker")}</strong></div>
                  <div className="flex justify-between gap-3"><span>Twitter / X</span><strong className="text-red-700 dark:text-red-300">{tr("纯浏览器不承诺支持")}</strong></div>
                </div>
              </div></details>
            </div>
          </div>

          <div className="min-w-0 p-5">
            {status !== 'idle' && (
              <div
                className={`mb-4 flex items-start gap-3 p-3 text-sm ${
                  status === 'success' ? 'status-success' : status === 'error' ? 'status-error' : 'status-warning'
                }`}
              >
                {status === 'success' ? <CheckCircle2 className="mt-0.5 h-4 w-4" /> : <AlertTriangle className="mt-0.5 h-4 w-4" />}
                <span className="leading-5">{message || tr('准备解析。')}</span>
              </div>
            )}

            {result ? (
              <div className="space-y-5">
                <div className="flex flex-col gap-4 border-b border-slate-100 pb-5 md:flex-row">
                  {result.thumbnail ? (
                    <img
                      src={result.thumbnail}
                      alt=""
                      className="aspect-video w-full rounded-lg border border-slate-200 object-cover md:w-56"
                    />
                  ) : (
                    <div className="flex aspect-video w-full items-center justify-center rounded-lg border border-dashed border-slate-200 bg-slate-50 text-slate-400 md:w-56">
                      <FileVideo className="h-10 w-10" />
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="mb-2 inline-flex rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-600">
                      {platformLabels[result.platform]}
                    </div>
                    <h3 className="break-words text-lg font-semibold leading-7 text-slate-950">{result.title}</h3>
                    <div className="mt-3 flex flex-wrap gap-2 text-xs text-slate-500">
                      {result.author && <span className="rounded border border-slate-200 px-2 py-1">{tr("作者：")}{result.author}</span>}
                      {result.duration && <span className="rounded border border-slate-200 px-2 py-1">{tr("时长：")}{result.duration}</span>}
                      <span className="rounded border border-slate-200 px-2 py-1">{tr("候选：")}{selectedFormats.length}</span>
                    </div>
                  </div>
                </div>

                {hasPreview && previewUrl && (
                  <div>
                    <div className="mb-2 text-sm font-semibold text-slate-800">{tr("预览")}</div>
                    <video src={previewUrl} controls className="aspect-video w-full rounded-lg bg-slate-950" />
                  </div>
                )}

                {selectedFormats.length > 0 ? (
                  <div className="space-y-3">
                    {selectedFormats.map((format, index) => (
                      <div key={format.id} className="tool-section p-4">
                        <div className="flex flex-col gap-3 xl:flex-row xl:items-center">
                          <div className="min-w-0 flex-1">
                            <div className="mb-2 flex flex-wrap items-center gap-2">
                              <span className="rounded-md bg-slate-900 px-2 py-1 text-xs font-semibold text-white">
                                {format.quality}
                              </span>
                              <span className="rounded-md bg-slate-100 px-2 py-1 text-xs font-semibold uppercase text-slate-600">
                                {format.format}
                              </span>
                              {format.resolution && <span className="text-xs text-slate-500">{format.resolution}</span>}
                              {format.fileSize && <span className="text-xs text-slate-500">{format.fileSize}</span>}
                              <span className="text-xs text-slate-400">{format.source}</span>
                            </div>
                            <div className="break-all font-mono text-xs leading-5 text-slate-600">{format.url}</div>
                          </div>
                          <div className="flex flex-wrap gap-2">
                            <Button
                              size="sm"
                              variant="secondary"
                              icon={<Copy className="h-3.5 w-3.5" />}
                              onClick={() => copyText(`url-${format.id}`, format.url)}
                            >
                              {copiedId === `url-${format.id}` ? tr('已复制') : tr('复制链接')}
                            </Button>
                            <Button
                              size="sm"
                              variant="secondary"
                              icon={<Terminal className="h-3.5 w-3.5" />}
                              onClick={() => copyText(`cmd-${format.id}`, buildCommand(format))}
                            >
                              {copiedId === `cmd-${format.id}` ? tr('已复制') : tr('复制命令')}
                            </Button>
                            <Button
                              size="sm"
                              variant="secondary"
                              icon={<Clipboard className="h-3.5 w-3.5" />}
                              onClick={() => stashFormat(format)}
                            >
                              {tr("暂存")}</Button>
                            <a href={format.url} target="_blank" rel="noreferrer" download={`video-${index}.${format.format}`}>
                              <Button size="sm" icon={format.format === 'm3u8' || format.format === 'mpd' ? <ExternalLink className="h-3.5 w-3.5" /> : <Download className="h-3.5 w-3.5" />}>
                                {format.format === 'm3u8' || format.format === 'mpd' ? tr('打开') : tr('下载')}
                              </Button>
                            </a>
                          </div>
                        </div>
                        <details className="mt-3"><summary className="cursor-pointer text-xs text-slate-500">{tr("查看下载命令")}</summary><CodePanel muted className="mt-2 overflow-x-auto whitespace-pre-wrap text-xs">{buildCommand(format)}</CodePanel></details>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50 p-8 text-center text-sm text-slate-500">
                    {tr("暂无候选地址。切换到源码解析，粘贴页面 HTML 或 JSON 配置后可继续扫描。")}</div>
                )}
              </div>
            ) : (
              <div className="flex min-h-[28rem] flex-col items-center justify-center rounded-lg border border-dashed border-slate-200 bg-slate-50 text-center">
                <FileVideo className="mb-4 h-12 w-12 text-slate-300" />
                <div className="text-base font-semibold text-slate-800">{tr("等待解析视频地址")}</div>
                <p className="mt-2 max-w-md text-sm leading-6 text-slate-500">
                  {tr("支持媒体直链、Vimeo/Bilibili 公开资源，以及页面源码中的 mp4 / m3u8 / webm / DASH 扫描；复杂平台请部署自己的 Worker 或改用源码解析。")}</p>
              </div>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  );
};
