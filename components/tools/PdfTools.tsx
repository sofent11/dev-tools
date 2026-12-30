import { useToolMode } from './shared/toolNavigation';
import { translateUi as tr, useLocaleRender } from '../../src/i18n/render';
import { runtimeAsset } from './shared/runtimeAssets';
import React, { useEffect, useRef, useState } from 'react';
import {
  Merge,
  Trash2,
  RotateCw,
  RotateCcw,
  ArrowLeft,
  ArrowRight,
  Sparkles,
  ClipboardList,
  Check
} from 'lucide-react';
import { useScratchpadStore } from './shared/scratchpadStore';
import { Card, CardContent, CardHeader } from '../ui/Card';
import { Button } from '../ui/Button';
import { TabButton, Tabs } from '../ui/ToolUi';
import { loadRuntimeAsset, type RuntimeAssetLoaderState } from './shared/runtimeAssetLoader';
import { RuntimeAssetStatusPanel } from './shared/useRuntimeAsset';
import { notifyToast } from './shared/notifyToast';
import type { PDFDocument } from 'pdf-lib';
import { FileDropzone, WorkflowSteps } from './shared/WorkflowUi';
import { downloadBlob } from './shared/fileUtils';

const PDFJS_VERSION = runtimeAsset('pdfjs').version;
const PDFJS_MODULE_URL = runtimeAsset('pdfjs').url;
const PDFJS_WORKER_URL = runtimeAsset('pdfWorker').url;
const MAX_PDF_PAGES = 120;
const MAX_PDF_IMAGE_PIXELS = 90_000_000;

interface PdfTaskState {
  kind: 'loadPages' | 'merge' | 'convertImages';
  current: number;
  total: number;
  progress: number;
  error?: string;
}

const createRuntimeState = (): RuntimeAssetLoaderState => ({
  status: 'idle',
  label: 'PDF.js',
  version: PDFJS_VERSION,
  source: PDFJS_MODULE_URL,
});

const loadPdfJs = async (onState?: (state: RuntimeAssetLoaderState) => void) => {
  const pdfjsLib = await loadRuntimeAsset<typeof import('pdfjs-dist')>({
    url: PDFJS_MODULE_URL,
    kind: 'module',
    label: 'PDF.js',
    version: PDFJS_VERSION,
    timeoutMs: 15000,
  retries: 1,
  cache: false,
  sourceLabel: 'Self-hosted / build-verified',
  onState,
  });
  pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER_URL;
  return pdfjsLib;
};

interface PdfPageItem {
  id: string;
  file: File;
  fileName: string;
  pageIndex: number; // 0-indexed
  rotation: number;  // 0, 90, 180, 270
  thumbnailSrc: string;
}

export const PdfTools: React.FC = () => {
  useLocaleRender();
  const [activeTab, setActiveTab] = useToolMode<'merge' | 'toImage'>('merge');

  return (
    <Card className="h-full flex flex-col">
      <CardHeader
        title={tr("PDF 视觉工作室")}
        description={tr("支持 PDF 多文档页面级拆分、可视化卡片排序、90° 旋转、删除与极速混编导出。")}
      />
      <Tabs>
        <TabButton active={activeTab === 'merge'} onClick={() => setActiveTab('merge')}>{tr("PDF 混编与合并")}</TabButton>
        <TabButton active={activeTab === 'toImage'} onClick={() => setActiveTab('toImage')}>{tr("PDF 转图片")}</TabButton>
      </Tabs>
      <CardContent className="flex-1 overflow-auto p-0 bg-slate-50 dark:bg-slate-950">
        {activeTab === 'merge' ? <PdfMergeTool /> : <PdfToImageTool />}
      </CardContent>
    </Card>
  );
};

const PdfMergeTool: React.FC = () => {
  useLocaleRender();
  const [pages, setPages] = useState<PdfPageItem[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isMerging, setIsMerging] = useState(false);
  const [taskState, setTaskState] = useState<PdfTaskState | null>(null);
  const [runtimeState, setRuntimeState] = useState<RuntimeAssetLoaderState>(() => createRuntimeState());
  const abortRef = useRef<AbortController | null>(null);
  useEffect(() => () => abortRef.current?.abort(), []);

  const updateTask = (kind: PdfTaskState['kind'], current: number, total: number) => {
    setTaskState({
      kind,
      current,
      total,
      progress: total > 0 ? Math.round((current / total) * 100) : 0,
    });
  };

  const cancelTask = () => {
    abortRef.current?.abort();
    setTaskState(previous => previous ? { ...previous, error: '已取消当前 PDF 任务' } : previous);
  };

  const handleFiles = async (files: File[]) => {
    if (!files.length || abortRef.current) return;
    setIsLoading(true);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const pdfjsLib = await loadPdfJs(setRuntimeState);
      controller.signal.throwIfAborted();
      const addedFiles = files;
      const existingFiles = new Set(pages.map(page => page.file));
      const totalBytes = [...existingFiles, ...addedFiles].reduce((sum, file) => sum + file.size, 0);
      if (totalBytes > 128 * 1024 * 1024) throw new Error('PDF 文件累计上限为 128 MB，请分批处理。');
      const newPages: PdfPageItem[] = [];
      updateTask('loadPages', 0, addedFiles.length);

      for (let fileIndex = 0; fileIndex < addedFiles.length; fileIndex += 1) {
        if (controller.signal.aborted) throw new DOMException('用户已取消 PDF 页面加载', 'AbortError');
        const file = addedFiles[fileIndex];
        if (file.size > 64 * 1024 * 1024) throw new Error('PDF file limit: 64 MB');
        const arrayBuffer = await file.arrayBuffer();
        const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(arrayBuffer) });
        const abort = () => { void loadingTask.destroy(); };
        controller.signal.addEventListener('abort', abort, { once: true });
        try {
          controller.signal.throwIfAborted();
          const pdf = await loadingTask.promise;
          if (pdf.numPages + newPages.length + pages.length > MAX_PDF_PAGES) {
            throw new Error(`PDF 页数超过当前安全上限 ${MAX_PDF_PAGES} 页，请分批处理。`);
          }

          for (let i = 1; i <= pdf.numPages; i++) {
            if (controller.signal.aborted) throw new DOMException('用户已取消 PDF 页面加载', 'AbortError');
            const page = await pdf.getPage(i);
            const originalViewport = page.getViewport({ scale: 1 });
            const viewport = page.getViewport({ scale: Math.min(0.35, 320 / Math.max(originalViewport.width, originalViewport.height)) });
            const canvas = document.createElement('canvas');
            const context = canvas.getContext('2d');
            canvas.height = viewport.height;
            canvas.width = viewport.width;

            if (context) {
              await page.render({ canvas, canvasContext: context, viewport }).promise;
              const thumbnailSrc = canvas.toDataURL('image/jpeg', 0.8);
              newPages.push({
                id: `${file.name}-${i}-${Date.now()}-${Math.random()}`,
                file,
                fileName: file.name,
                pageIndex: i - 1, // 0-indexed
                rotation: 0,
                thumbnailSrc,
              });
            }
            updateTask('loadPages', newPages.length + pages.length, Math.min(MAX_PDF_PAGES, pages.length + pdf.numPages));
          }
          updateTask('loadPages', fileIndex + 1, addedFiles.length);
        } finally {
          controller.signal.removeEventListener('abort', abort);
          await loadingTask.destroy();
        }
      }

      controller.signal.throwIfAborted();
      setPages(prev => [...prev, ...newPages]);
    } catch (err) {
      const message = controller.signal.aborted || (err as Error).name === 'AbortError' ? '已取消 PDF 页面加载' : (err as Error).message;
      setTaskState(previous => previous ? { ...previous, error: message } : { kind: 'loadPages', current: 0, total: 0, progress: 0, error: message });
      if (!controller.signal.aborted && (err as Error).name !== 'AbortError') {
        notifyToast({ title: '加载 PDF 页面失败', description: message, tone: 'error' });
      }
    } finally {
      setIsLoading(false);
      if (abortRef.current === controller) abortRef.current = null;
    }
  };

  const rotatePage = (id: string, dir: 'left' | 'right') => {
    setPages(prev =>
      prev.map(p => {
        if (p.id === id) {
          let nextRotation = p.rotation + (dir === 'right' ? 90 : -90);
          if (nextRotation < 0) nextRotation += 360;
          nextRotation = nextRotation % 360;
          return { ...p, rotation: nextRotation };
        }
        return p;
      })
    );
  };

  const deletePage = (id: string) => {
    setPages(prev => prev.filter(p => p.id !== id));
  };

  const movePage = (index: number, direction: -1 | 1) => {
    setPages(prev => {
      const nextPages = [...prev];
      const targetIndex = index + direction;
      if (targetIndex >= 0 && targetIndex < nextPages.length) {
        [nextPages[index], nextPages[targetIndex]] = [nextPages[targetIndex], nextPages[index]];
      }
      return nextPages;
    });
  };

  const clearAllPages = () => {
    setPages([]);
  };

  const [stashed, setStashed] = useState(false);

  const mergePdfs = async (action: 'download' | 'stash' = 'download') => {
    if (pages.length === 0 || abortRef.current) return;
    setIsMerging(true);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const { PDFDocument, degrees } = await import('pdf-lib');
      const mergedPdf = await PDFDocument.create();
      const fileCache = new Map<File, PDFDocument>();

      for (let index = 0; index < pages.length; index += 1) {
        if (controller.signal.aborted) throw new DOMException('用户已取消 PDF 合并', 'AbortError');
        const pageItem = pages[index];
        let sourcePdf = fileCache.get(pageItem.file);
        if (!sourcePdf) {
          const arrayBuffer = await pageItem.file.arrayBuffer();
          sourcePdf = await PDFDocument.load(arrayBuffer);
          fileCache.set(pageItem.file, sourcePdf);
        }

        const [copiedPage] = await mergedPdf.copyPages(sourcePdf, [pageItem.pageIndex]);
        if (pageItem.rotation !== 0) {
          copiedPage.setRotation(degrees((copiedPage.getRotation().angle + pageItem.rotation) % 360));
        }
        mergedPdf.addPage(copiedPage);
        updateTask('merge', index + 1, pages.length);
      }

      const pdfBytes = await mergedPdf.save();
      controller.signal.throwIfAborted();
      const blob = new Blob([pdfBytes], { type: 'application/pdf' });
      const name = `compiled_${new Date().getTime()}.pdf`;

      if (action === 'download') {
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = name;
        link.click();
        URL.revokeObjectURL(url);
      } else {
        await useScratchpadStore.getState().addItemAsync({
          name,
          content: blob,
          type: 'pdf',
          mimeType: 'application/pdf',
          sourceTool: 'PDF 混编器',
          originAction: 'compile-pdf',
        });
        setStashed(true);
        notifyToast({ title: 'PDF 已送入暂存箱', description: name, tone: 'success' });
        setTimeout(() => setStashed(false), 2000);
      }
    } catch (e) {
      const message = controller.signal.aborted || (e as Error).name === 'AbortError' ? '已取消 PDF 合并' : (e as Error).message;
      setTaskState(previous => previous ? { ...previous, error: message } : { kind: 'merge', current: 0, total: pages.length, progress: 0, error: message });
      if (!controller.signal.aborted && (e as Error).name !== 'AbortError') {
        notifyToast({ title: '混编导出 PDF 失败', description: message, tone: 'error' });
      }
    } finally {
      setIsMerging(false);
      if (abortRef.current === controller) abortRef.current = null;
    }
  };

  return (
    <div className="p-6 space-y-6">
      
      <WorkflowSteps steps={['添加 PDF', '调整页面顺序', '合并与导出']} active={pages.length ? 1 : 0} />
      <FileDropzone accept="application/pdf,.pdf" multiple disabled={isLoading || isMerging} compact={pages.length > 0} onFiles={handleFiles} title={tr("添加 PDF 文件或拖到这里")} hint={tr("可选择多份文档，按页面排序、旋转或删除")} />

      <RuntimeAssetStatusPanel state={runtimeState} onRetry={() => loadPdfJs(setRuntimeState).catch(err => {
        notifyToast({ title: 'PDF.js 加载失败', description: (err as Error).message, tone: 'error' });
      })} compact />

      {taskState && (
        <div className={taskState.error ? 'status-warning p-3 text-xs' : 'status-info p-3 text-xs'}>
          <div className="flex items-center justify-between gap-3">
            <span>
              {taskState.kind === 'loadPages' ? tr('PDF 页面加载') : tr('PDF 合并导出')}：
              {taskState.current}/{taskState.total} ({taskState.progress}%)
              {taskState.error ? ` · ${taskState.error}` : ''}
            </span>
            {(isLoading || isMerging) && (
              <Button size="xs" variant="secondary" onClick={cancelTask}>{tr("取消")}</Button>
            )}
          </div>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-200">
            <div className="h-full bg-primary-500 transition-all" style={{ width: `${taskState.progress}%` }} />
          </div>
        </div>
      )}

      {pages.length > 0 && (
        <div className="space-y-4">
          
          {/* Action Header bar */}
          <div className="flex flex-wrap gap-3 justify-between items-center bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm">
            <div>
              <h3 className="font-bold text-slate-800 dark:text-slate-200 text-sm flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-primary-500" />{tr("页面大纲混编区")}</h3>
              <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">{tr("当前共拆分出")}<span className="font-bold text-primary-600">{pages.length}</span>{tr("个页面卡片，右侧操作合并")}</p>
            </div>
            
            <div className="flex items-center gap-2">
              <Button size="sm" variant="secondary" disabled={isLoading || isMerging} onClick={clearAllPages}>{tr("清空页面")}</Button>
              <Button
                onClick={() => mergePdfs('stash')}
                disabled={isLoading || isMerging}
                variant="secondary"
                icon={stashed ? <Check className="w-4 h-4 text-green-600" /> : <ClipboardList className="w-4 h-4" />}
              >
                {stashed ? tr('已送入暂存箱') : tr('送入暂存箱')}
              </Button>
              <Button
                onClick={() => mergePdfs('download')}
                disabled={isLoading || isMerging}
                isLoading={isMerging}
                icon={<Merge className="w-4 h-4" />}
              >{tr("开始混编并导出 PDF")}</Button>
            </div>
          </div>

          {/* Cards Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4">
            {pages.map((p, idx) => ((
              <div
                key={p.id}
                className="group bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden shadow-sm hover:shadow-md transition-all flex flex-col"
              >
                {/* Visual Thumbnail Frame */}
                <div className="aspect-[1/1.4] bg-slate-100 dark:bg-slate-950 flex items-center justify-center p-3 relative overflow-hidden flex-1 select-none">
                  <div className="w-full h-full relative flex items-center justify-center">
                    <img
                      src={p.thumbnailSrc}
                      alt={`Page ${p.pageIndex + 1}`}
                      className="max-w-full max-h-full object-contain rounded shadow-sm"
                      style={{
                        transform: `rotate(${p.rotation}deg)`,
                        transition: 'transform 0.22s cubic-bezier(0.4, 0, 0.2, 1)'
                      }}
                    />
                  </div>
                  
                  {/* Floating Page number pill */}
                  <span className="absolute bottom-2 left-2 text-[9px] font-extrabold bg-slate-900/75 dark:bg-slate-800/80 backdrop-blur-md text-white px-2 py-0.5 rounded-full">
                    {idx + 1}
                  </span>
                </div>

                {/* Info and action panel */}
                <div className="p-2 border-t border-slate-100 dark:border-slate-800 flex flex-col gap-1.5 bg-slate-50/50 dark:bg-slate-900/30">
                  <div className="min-w-0">
                    <div className="text-[10px] font-bold text-slate-700 dark:text-slate-300 truncate" title={p.fileName}>
                      {p.fileName}
                    </div>
                    <div className="text-[9px] text-slate-400 font-semibold">{tr("原第")}{p.pageIndex + 1}{tr("页")}{p.rotation > 0 ? `· 旋转 ${p.rotation}°` : ''}
                    </div>
                  </div>

                  {/* Actions Buttons */}
                  <div className="grid grid-cols-5 gap-0.5 border-t border-slate-200/50 dark:border-slate-800/50 pt-1.5">
                    <button
                      onClick={() => movePage(idx, -1)}
                      disabled={isLoading || isMerging || idx === 0}
                      className="p-1 hover:bg-slate-100 dark:hover:bg-slate-800 rounded flex justify-center text-slate-500 disabled:opacity-20 transition-colors"
                      title={tr("向前移动")}
                    >
                      <ArrowLeft className="w-3 h-3" />
                    </button>
                    <button
                      disabled={isLoading || isMerging} onClick={() => rotatePage(p.id, 'left')}
                      className="p-1 hover:bg-slate-100 dark:hover:bg-slate-800 rounded flex justify-center text-slate-500 transition-colors"
                      title={tr("向左旋转 90°")}
                    >
                      <RotateCcw className="w-3 h-3" />
                    </button>
                    <button
                      disabled={isLoading || isMerging} onClick={() => rotatePage(p.id, 'right')}
                      className="p-1 hover:bg-slate-100 dark:hover:bg-slate-800 rounded flex justify-center text-slate-500 transition-colors"
                      title={tr("向右旋转 90°")}
                    >
                      <RotateCw className="w-3 h-3" />
                    </button>
                    <button
                      onClick={() => movePage(idx, 1)}
                      disabled={isLoading || isMerging || idx === pages.length - 1}
                      className="p-1 hover:bg-slate-100 dark:hover:bg-slate-800 rounded flex justify-center text-slate-500 disabled:opacity-20 transition-colors"
                      title={tr("向后移动")}
                    >
                      <ArrowRight className="w-3 h-3" />
                    </button>
                    <button
                      disabled={isLoading || isMerging} onClick={() => deletePage(p.id)}
                      className="p-1 hover:bg-red-50 dark:hover:bg-red-950/30 rounded flex justify-center text-red-500 transition-colors"
                      title={tr("删除该页")}
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              </div>
            )))}
          </div>
        </div>
      )}
    </div>
  );
};

const PdfToImageTool: React.FC = () => {
  useLocaleRender();
  const [file, setFile] = useState<File | null>(null);
  const [images, setImages] = useState<string[]>([]);
  const [isConverting, setIsConverting] = useState(false);
  const [stashedIndices, setStashedIndices] = useState<Record<number, boolean>>({});
  const [taskState, setTaskState] = useState<PdfTaskState | null>(null);
  const [runtimeState, setRuntimeState] = useState<RuntimeAssetLoaderState>(() => createRuntimeState());
  const abortRef = useRef<AbortController | null>(null);
  useEffect(() => () => abortRef.current?.abort(), []);

  const handleFile = (files: File[]) => {
    if (files[0]) {
      setFile(files[0]);
      setImages([]);
      setTaskState(null);
      setStashedIndices({});
    }
  };

  const stashPage = async (imgBase64: string, index: number) => {
    try {
    const baseName = file ? file.name.replace(/\.pdf$/i, '') : 'pdf_page';
    await useScratchpadStore.getState().addItemAsync(
      {
        name: `${baseName}_page_${index + 1}.png`,
        content: imgBase64,
        type: 'image',
        mimeType: 'image/png',
        sourceTool: 'PDF 转图片',
      }
    );
    notifyToast({ title: 'PDF 页面已暂存', description: `${baseName}_page_${index + 1}.png`, tone: 'success' });
    setStashedIndices(prev => ({ ...prev, [index]: true }));
    setTimeout(() => setStashedIndices(prev => ({ ...prev, [index]: false })), 2000);
    } catch (error) { notifyToast({ title: '暂存箱保存失败', description: (error as Error).message, tone: 'error' }); }
  };

  const [zipBusy, setZipBusy] = useState(false);
  const downloadAll = async () => {
    setZipBusy(true);
    try {
      const { default: JSZip } = await import('jszip');
      const zip = new JSZip();
      images.forEach((image, index) => zip.file(`page_${String(index + 1).padStart(3, '0')}.png`, image.slice(image.indexOf(',') + 1), { base64: true }));
      downloadBlob(await zip.generateAsync({ type: 'blob' }), `${file?.name.replace(/\.pdf$/i, '') || 'pdf'}-pages.zip`);
    } catch (err) { notifyToast({ title: '图片打包失败', description: (err as Error).message, tone: 'error' }); }
    finally { setZipBusy(false); }
  };

  const convert = async () => {
    if (!file || abortRef.current) return;
    setIsConverting(true);
    setImages([]);
    setStashedIndices({});
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const pdfjsLib = await loadPdfJs(setRuntimeState);
      if (file.size > 64 * 1024 * 1024) throw new Error('PDF file limit: 64 MB');
      const arrayBuffer = await file.arrayBuffer();
      const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(arrayBuffer) });
      const abort = () => { void loadingTask.destroy(); };
      controller.signal.addEventListener('abort', abort, { once: true });
      try {
        controller.signal.throwIfAborted();
        const pdf = await loadingTask.promise;
        if (pdf.numPages > MAX_PDF_PAGES) {
          throw new Error(`PDF 页数超过当前安全上限 ${MAX_PDF_PAGES} 页，请分批转换。`);
        }
        const newImages: string[] = [];
        let totalPixels = 0;

        for (let i = 1; i <= pdf.numPages; i++) {
          if (controller.signal.aborted) throw new DOMException('用户已取消 PDF 转图片', 'AbortError');
          const page = await pdf.getPage(i);
          const viewport = page.getViewport({ scale: 2 }); // Higher scale for better quality
          totalPixels += viewport.width * viewport.height;
          if (totalPixels > MAX_PDF_IMAGE_PIXELS) {
            throw new Error('累计页面像素过大，已停止转换以保护浏览器内存。');
          }
          const canvas = document.createElement('canvas');
          const context = canvas.getContext('2d');
          canvas.height = viewport.height;
          canvas.width = viewport.width;

          if (context) {
            await page.render({ canvas, canvasContext: context, viewport }).promise;
            newImages.push(canvas.toDataURL('image/png'));
          }
          setTaskState({
            kind: 'convertImages',
            current: i,
            total: pdf.numPages,
            progress: Math.round((i / pdf.numPages) * 100),
          });
        }
        controller.signal.throwIfAborted();
        setImages(newImages);
      } finally {
        controller.signal.removeEventListener('abort', abort);
        await loadingTask.destroy();
      }
    } catch (e) {
      const message = controller.signal.aborted || (e as Error).name === 'AbortError' ? '已取消 PDF 转图片' : (e as Error).message;
      setTaskState(previous => previous ? { ...previous, error: message } : { kind: 'convertImages', current: 0, total: 0, progress: 0, error: message });
      if (!controller.signal.aborted && (e as Error).name !== 'AbortError') {
        notifyToast({ title: 'PDF 转图片失败', description: message, tone: 'error' });
      }
    } finally {
      setIsConverting(false);
      if (abortRef.current === controller) abortRef.current = null;
    }
  };

  return (
    <div className="p-6 space-y-6">
      <WorkflowSteps steps={['选择 PDF', '渲染页面', '下载图片']} active={images.length ? 2 : file ? 1 : 0} />
      <FileDropzone accept="application/pdf,.pdf" fileName={file?.name} disabled={isConverting || zipBusy} onFiles={handleFile} title={tr("选择 PDF 文件转图片")} hint={tr("逐页渲染为 PNG，保留单页下载和批量 ZIP")} />
      {file && <div className="flex flex-wrap items-center justify-between gap-3"><span className="text-xs text-slate-500">{images.length ? `${images.length} 页图片` : tr('准备渲染页面')}</span><div className="flex gap-2"><Button onClick={convert} disabled={isConverting} isLoading={isConverting}>{images.length ? tr('重新渲染') : tr('开始转换为高清图片')}</Button>{images.length > 0 && <Button variant="secondary" disabled={isConverting || zipBusy} isLoading={zipBusy} onClick={downloadAll}>{tr("下载全部 ZIP")}</Button>}</div></div>}

      <RuntimeAssetStatusPanel state={runtimeState} onRetry={() => loadPdfJs(setRuntimeState).catch(err => {
        notifyToast({ title: 'PDF.js 加载失败', description: (err as Error).message, tone: 'error' });
      })} compact />

      {taskState && (
        <div className={taskState.error ? 'status-warning p-3 text-xs' : 'status-info p-3 text-xs'}>
          <div className="flex items-center justify-between gap-3">
            <span>{tr("PDF 转图片：")}{taskState.current}/{taskState.total} ({taskState.progress}%)
              {taskState.error ? ` · ${taskState.error}` : ''}
            </span>
            {isConverting && (
              <Button size="xs" variant="secondary" onClick={() => abortRef.current?.abort()}>{tr("取消")}</Button>
            )}
          </div>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-200">
            <div className="h-full bg-primary-500 transition-all" style={{ width: `${taskState.progress}%` }} />
          </div>
        </div>
      )}

      {images.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {images.map((img, idx) => ((
            <div key={idx} className="tool-section space-y-2 p-2 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm">
              <div className="aspect-[1/1.4] bg-slate-100 dark:bg-slate-950 rounded overflow-hidden relative">
                <img src={img} alt={`Page ${idx + 1}`} className="w-full h-full object-contain" />
              </div>
              <div className="flex items-center justify-between px-1">
                <span className="text-xs font-semibold text-slate-500">{tr("第")}{idx + 1}{tr("页")}</span>
                <div className="flex gap-3">
                  <button
                    onClick={() => stashPage(img, idx)}
                    className="text-primary-600 dark:text-primary-400 text-xs font-bold hover:underline cursor-pointer"
                  >
                    {stashedIndices[idx] ? tr('已暂存') : tr('暂存')}
                  </button>
                  <a
                    href={img}
                    download={`page_${idx + 1}.png`}
                    className="text-primary-600 dark:text-primary-400 text-xs font-bold hover:underline font-mono"
                  >{tr("下载 PNG")}</a>
                </div>
              </div>
            </div>
          )))}
        </div>
      )}
    </div>
  );
};
