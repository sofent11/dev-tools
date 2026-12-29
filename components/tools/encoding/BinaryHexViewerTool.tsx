import { findByteHighlights } from './binarySearchCore';
import { translateUi as tr, useLocaleRender } from '../../../src/i18n/render';
import React, { useMemo, useState, useEffect, useRef } from 'react';
import { Download, Upload, Search, ShieldAlert, Cpu } from 'lucide-react';
import { ScratchpadPicker, isScratchpadBinaryLike } from '../shared/ScratchpadControls';
import { notifyToast } from '../shared/notifyToast';
import { Card, CardContent } from '../../ui/Card';
import { Button } from '../../ui/Button';
import { ContentToolbar } from '../shared/ContentWorkflow';

// --- Binary Hex Viewer & Magic-Number File Analyzer ---

export const BinaryHexViewerTool: React.FC = () => {
  useLocaleRender();
  const fileReader = useRef<FileReader | null>(null);
  const loadVersion = useRef(0);
  useEffect(() => { const version = loadVersion; return () => { version.current++; fileReader.current?.abort(); }; }, []);
  const [fileData, setFileData] = useState<Uint8Array | null>(null);
  const [fileName, setFileName] = useState('');
  const [fileSize, setFileSize] = useState(0);
  const [magicMime, setMagicMime] = useState('');
  const [magicName, setMagicName] = useState('');
  const [safetyStatus, setSafetyStatus] = useState<'safe' | 'alert' | 'unknown'>('unknown');

  const loadScratchpadContent = async (content: string | Blob | ArrayBuffer, name: string) => {
    const version = ++loadVersion.current;
    fileReader.current?.abort();
    const size = typeof content === 'string' ? content.length : content instanceof Blob ? content.size : content.byteLength;
    if (size > 10 * 1024 * 1024) throw new Error('Binary file limit: 10 MB');
    let uint8: Uint8Array;
    if (content instanceof Blob) {
      const buffer = await content.arrayBuffer();
      uint8 = new Uint8Array(buffer);
    } else if (content instanceof ArrayBuffer) {
      uint8 = new Uint8Array(content);
    } else if (typeof content === 'string') {
      if (content.startsWith('data:')) {
        const base64 = content.split(',')[1];
        const binaryString = atob(base64);
        uint8 = new Uint8Array(binaryString.length);
        for (let i = 0; i < binaryString.length; i++) {
          uint8[i] = binaryString.charCodeAt(i);
        }
      } else {
        uint8 = new TextEncoder().encode(content);
      }
    } else {
      return;
    }

    if (version !== loadVersion.current) return;
    setFileName(name);
    setFileSize(uint8.length);
    setSelectedIdx(null);
    setCurrentPage(0);
    setFileData(uint8);
    detectMagicHeader(uint8, name);
  };

  // Grid Pagination
  const [currentPage, setCurrentPage] = useState(0);
  const pageSize = 512; // 32 rows of 16 bytes each
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);

  // High-frequency Search matching
  const [searchQuery, setSearchQuery] = useState('');
  const [offsetInput, setOffsetInput] = useState('');
  const [offsetError, setOffsetError] = useState('');
  const [matches, setMatches] = useState<Set<number>>(new Set());

  // Handle local file uploads
  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    processFile(file);
  };

  const processFile = (file: File) => {
    if (file.size > 10 * 1024 * 1024) {
      notifyToast({ title: '文件过大', description: '为了浏览器本地运行流畅，当前限制文件大小最高为 10MB。', tone: 'error' });
      return;
    }

    const version = ++loadVersion.current;
    fileReader.current?.abort();
    const reader = new FileReader();
    fileReader.current = reader;
    reader.onload = () => {
      if (version !== loadVersion.current || !(reader.result instanceof ArrayBuffer)) return;
      const uint8 = new Uint8Array(reader.result);
      setFileName(file.name); setFileSize(uint8.length); setSelectedIdx(null); setCurrentPage(0);
      setFileData(uint8); detectMagicHeader(uint8, file.name);
    };
    reader.onerror = () => { if (version === loadVersion.current) notifyToast({ title: '文件读取失败', description: reader.error?.message, tone: 'error' }); };
    reader.readAsArrayBuffer(file);
  };

  const detectMagicHeader = (bytes: Uint8Array, name: string) => {
    if (bytes.length < 3) {
      setMagicMime('未知');
      setMagicName('微小文件 / 无签名特征');
      setSafetyStatus('unknown');
      return;
    }

    // Extract first 4 bytes as Hex representation
    const hexArr = Array.from(bytes.slice(0, 4)).map(b => b.toString(16).padStart(2, '0').toUpperCase());
    const signature4 = hexArr.join(' ');
    const signature3 = hexArr.slice(0, 3).join(' ');

    let mime = '';
    let label = '';
    let status: 'safe' | 'alert' | 'unknown' = 'safe';

    if (signature4.startsWith('89 50 4E 47')) {
      mime = 'image/png';
      label = 'PNG 图像格式';
    } else if (signature3.startsWith('FF D8 FF')) {
      mime = 'image/jpeg';
      label = 'JPEG/JPG 图像格式';
    } else if (signature4.startsWith('47 49 46 38')) {
      mime = 'image/gif';
      label = 'GIF 动图格式';
    } else if (signature4.startsWith('25 50 44 46')) {
      mime = 'application/pdf';
      label = 'PDF 文档数据';
    } else if (signature4.startsWith('50 4B 03 04')) {
      mime = 'application/zip';
      label = 'ZIP 离线压缩包';
    } else if (signature4.startsWith('52 61 72 21')) {
      mime = 'application/x-rar-compressed';
      label = 'RAR 离线压缩包';
    } else if (signature4.startsWith('37 7A BC AF')) {
      mime = 'application/x-7z-compressed';
      label = '7Z 压缩分包';
    } else {
      mime = '';
      label = '通用/纯文本二进制数据流';
      status = 'unknown';
    }

    setMagicMime(mime || '未知 Mime');
    setMagicName(label);

    if (mime) {
      const ext = name.split('.').pop()?.toLowerCase();
      if (mime === 'image/png' && ext !== 'png') status = 'alert';
      else if (mime === 'image/jpeg' && ext !== 'jpg' && ext !== 'jpeg') status = 'alert';
      else if (mime === 'image/gif' && ext !== 'gif') status = 'alert';
      else if (mime === 'application/pdf' && ext !== 'pdf') status = 'alert';
      else if (mime === 'application/zip' && ext !== 'zip') status = 'alert';
      else if (mime === 'application/x-rar-compressed' && ext !== 'rar') status = 'alert';
      else if (mime === 'application/x-7z-compressed' && ext !== '7z') status = 'alert';
      else status = 'safe';
    }

    setSafetyStatus(status);
  };

  // Perform multi-match search highlighting
  useEffect(() => {
    if (!fileData || !searchQuery.trim()) {
      Promise.resolve().then(() => setMatches(new Set()));
      return;
    }

    const newMatches = findByteHighlights(fileData, searchQuery);
    Promise.resolve().then(() => setMatches(newMatches));
  }, [searchQuery, fileData]);

  // Derived Grid calculations
  const totalPages = fileData ? Math.max(1, Math.ceil(fileData.length / pageSize)) : 0;
  const currentChunk = useMemo(() => {
    if (!fileData) return new Uint8Array(0);
    const start = currentPage * pageSize;
    return fileData.slice(start, start + pageSize);
  }, [fileData, currentPage]);

  const rows: { offset: number; bytes: number[] }[] = [];
  for (let i = 0; i < currentChunk.length; i += 16) {
    const rowOffset = currentPage * pageSize + i;
    const rowBytes = Array.from(currentChunk.slice(i, i + 16));
    rows.push({ offset: rowOffset, bytes: rowBytes });
  }

  // File download helper
  const handleDownload = () => {
    if (!fileData) return;
    const blob = new Blob([fileData], { type: magicMime || 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `exported_${fileName || 'file.bin'}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <Card className="h-full flex flex-col">
      <CardContent className="flex-1 flex flex-col gap-4 overflow-auto min-h-0">

        <ContentToolbar onSample={() => processFile(new File([new TextEncoder().encode('Atelier · Binary workspace\n0123456789\nHello, world!')], 'sample.txt', { type: 'text/plain' }))} onClear={() => { loadVersion.current++; fileReader.current?.abort(); setFileData(null); setFileName(''); setFileSize(0); setSelectedIdx(null); setSearchQuery(''); setOffsetInput(''); setOffsetError(''); }} status={fileData ? `${fileSize.toLocaleString()} 字节` : '本地解析 · 最大 10MB'} />
        {/* Top bar: Upload zone and details */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start flex-none">
          <div onDragOver={event => event.preventDefault()} onDrop={event => { event.preventDefault(); const file = event.dataTransfer.files[0]; if (file) processFile(file); }} className="p-4 border border-dashed border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/40 rounded-2xl flex flex-col items-center justify-center gap-3">
            <Upload className="w-8 h-8 text-primary-500" />
            <div className="text-center">
              <span className="text-[11px] font-bold text-slate-500 block">{tr("拖放或选择二进制文件")}</span>
              <span className="text-[9px] text-slate-400 block mt-0.5">{tr("支持任意格式，最高 10MB")}</span>
            </div>
            <div className="flex flex-col gap-1.5 w-full items-center">
              <label className="relative cursor-pointer w-full">
                <input
                  type="file"
                  onChange={handleFileUpload}
                  className="hidden"
                />
                <span className="bg-primary-600 hover:bg-primary-700 text-white text-[10px] font-bold px-3 py-1.5 rounded-xl transition-all shadow-sm block text-center">{tr("选取本地文件")}</span>
              </label>
              <ScratchpadPicker
                label={tr("暂存箱文件")}
                placeholder={tr("📂 从暂存箱载入文件...")}
                filter={item => isScratchpadBinaryLike(item) || item.type === 'text'}
                onLoad={(content, item) => loadScratchpadContent(content, item.name)}
              />
            </div>
          </div>

          {fileData ? (
            <div className="p-4 border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 rounded-2xl space-y-2 lg:col-span-2 text-xs">
              <div className="flex justify-between items-center border-b pb-2 border-slate-100 dark:border-slate-900">
                <span className="font-bold text-slate-700 dark:text-slate-300">{tr("当前文件:")}</span>
                <span className="font-mono text-slate-600 dark:text-slate-400 break-all pl-4 text-right">{fileName}</span>
              </div>
              <div className="flex justify-between border-b pb-2 border-slate-100 dark:border-slate-900">
                <span className="font-bold text-slate-700 dark:text-slate-300">{tr("文件大小:")}</span>
                <span className="font-mono text-slate-600 dark:text-slate-400">
                  {fileSize < 1024 ? `${fileSize} Bytes` : fileSize < 1024 * 1024 ? `${(fileSize / 1024).toFixed(2)} KB` : `${(fileSize / (1024 * 1024)).toFixed(2)} MB`}
                </span>
              </div>
              <div className="flex justify-between border-b pb-2 border-slate-100 dark:border-slate-900">
                <span className="font-bold text-slate-700 dark:text-slate-300">{tr("底层签名类型 (魔数检测):")}</span>
                <span className="font-bold text-primary-500">{tr(magicName)}</span>
              </div>

              {/* Threat warning card */}
              <div className="flex items-center justify-between">
                <span className="font-bold text-slate-700 dark:text-slate-300">{tr("签名与后缀:")}</span>
                {safetyStatus === 'safe' ? (
                  <span className="bg-emerald-500/10 text-emerald-500 border border-emerald-500/20 px-2 py-0.5 rounded text-[10px] font-bold">{tr("签名与后缀一致")}</span>
                ) : safetyStatus === 'alert' ? (
                  <span className="bg-rose-500/10 text-rose-500 border border-rose-500/20 px-2 py-0.5 rounded text-[10px] font-bold flex items-center gap-1 ">
                    <ShieldAlert className="w-3.5 h-3.5" />{tr("签名与后缀不一致")}</span>
                ) : (
                  <span className="bg-slate-500/10 text-slate-400 border border-slate-500/20 px-2 py-0.5 rounded text-[10px] font-bold">{tr("未分析后缀匹配度")}</span>
                )}
              </div>
            </div>
          ) : (
            <div className="lg:col-span-2 border border-slate-200 dark:border-slate-800 rounded-2xl bg-slate-50 dark:bg-slate-900/20 flex flex-col items-center justify-center p-6 text-slate-400 text-xs gap-2">
              <Cpu className="w-8 h-8 stroke-1 animate-pulse" />
              <span>{tr("载入二进制文件后自动开展魔数头及十六进制比对")}</span>
            </div>
          )}
        </div>

        {fileData && (
          <div className="flex-1 flex flex-col gap-3 min-h-0">
            <div className="flex flex-wrap items-center gap-2 rounded-lg border p-3">
              <label className="flex items-center gap-2 text-xs">{tr("跳转偏移")}<input aria-label={tr("跳转偏移")} className="w-32 rounded border px-2 py-1.5 font-mono" placeholder={tr("0 或 0x100")} value={offsetInput} onChange={event => { setOffsetInput(event.target.value); setOffsetError(''); }} /></label>
              <Button size="sm" variant="secondary" onClick={() => { const offset = Number(offsetInput); if (!offsetInput.trim() || !Number.isInteger(offset) || offset < 0 || offset >= fileData.length) { setOffsetError('偏移量超出文件范围。'); return; } setSelectedIdx(offset); setCurrentPage(Math.floor(offset / pageSize)); }}>{tr("跳转")}</Button>
              {matches.size > 0 && <Button size="sm" variant="secondary" onClick={() => { const indexes = Array.from(matches).sort((a, b) => a - b); const next = indexes.find(index => index > (selectedIdx ?? -1)) ?? indexes[0]; setSelectedIdx(next); setCurrentPage(Math.floor(next / pageSize)); }}>{tr("下一个匹配字节")}</Button>}
              {searchQuery && <span className="text-xs text-slate-500">{matches.size}{tr("高亮字节 · 最多 5,000")}</span>}
              {offsetError && <span role="alert" className="text-xs text-red-600">{tr(offsetError)}</span>}
            </div>
            {/* Search and Navigation Bar */}
            <div className="p-3 border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 rounded-2xl flex flex-col md:flex-row items-center justify-between gap-3 text-xs flex-none">
              <div className="relative w-full md:w-80">
                <input
                  type="text"
                  aria-label={tr("搜索文件字节")} maxLength={1024}
                  placeholder={tr("UTF-8 文本或 HEX；text: 强制文本")}
                  className="w-full pl-8 pr-3 py-1.5 border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 rounded-xl font-mono text-[10px] focus:outline-none focus:ring-1 focus:ring-primary-500"
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                />
                <Search className="absolute left-2.5 top-2 w-3.5 h-3.5 text-slate-400" />
              </div>

              {/* Pagination controls */}
              <div className="flex items-center gap-3">
                <button
                  disabled={currentPage === 0}
                  onClick={() => {
                    setCurrentPage(prev => Math.max(0, prev - 1));
                    setSelectedIdx(null);
                  }}
                  className="px-2.5 py-1 border rounded-lg bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-850 hover:bg-slate-50 disabled:opacity-40 text-[10px] font-bold"
                >{tr("上一页")}</button>
                <span className="font-mono font-bold text-[10px] text-slate-500">
                  PAGE {currentPage + 1} / {totalPages}{tr("(字节范围:")}{currentPage * pageSize} - {Math.min(fileData.length, (currentPage + 1) * pageSize) - 1})
                </span>
                <button
                  disabled={currentPage === totalPages - 1}
                  onClick={() => {
                    setCurrentPage(prev => Math.min(totalPages - 1, prev + 1));
                    setSelectedIdx(null);
                  }}
                  className="px-2.5 py-1 border rounded-lg bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-850 hover:bg-slate-50 disabled:opacity-40 text-[10px] font-bold"
                >{tr("下一页")}</button>
              </div>

              <div className="flex gap-2">
                <Button size="sm" onClick={handleDownload} icon={<Download className="w-3.5 h-3.5" />}>{tr("下载该文件")}</Button>
              </div>
            </div>

            {/* Main Hex Viewer Grid */}
            <div className="flex-1 flex gap-4 min-h-0 bg-slate-950 p-4 rounded-2xl overflow-auto border border-slate-900 scrollbar-thin">
              {/* Left pane: Hex Grid */}
              <div className="flex-1 min-w-[480px]">
                <table className="w-full border-collapse font-mono text-[11px] leading-relaxed">
                  <thead>
                    <tr className="text-slate-500 border-b border-slate-900 text-left">
                      <th className="py-1 font-bold text-center pr-3">OFFSET</th>
                      {Array.from({ length: 16 }).map((_, idx) => (
                        <th key={idx} className="py-1 font-bold text-center">
                          {idx.toString(16).toUpperCase().padStart(2, '0')}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row, rowIdx) => (
                      <tr key={rowIdx} className="hover:bg-slate-900/40">
                        {/* Offset label */}
                        <td className="text-slate-500 text-center pr-3 font-semibold select-none">
                          {row.offset.toString(16).padStart(8, '0').toUpperCase()}
                        </td>

                        {/* 16 bytes values */}
                        {Array.from({ length: 16 }).map((_, byteIdx) => {
                          const byte = row.bytes[byteIdx];
                          const absoluteIdx = row.offset + byteIdx;
                          const hasByte = byte !== undefined;
                          const isMatch = matches.has(absoluteIdx);
                          const isSelected = selectedIdx === absoluteIdx;

                          return (
                            <td
                              key={byteIdx}
                              onClick={() => {
                                if (hasByte) setSelectedIdx(absoluteIdx);
                              }}
                              className={`text-center py-1 cursor-pointer rounded-md font-semibold select-all transition-all ${
                                !hasByte ? 'opacity-0 pointer-events-none' :
                                isSelected ? 'bg-primary-500 text-white font-bold scale-105 shadow' :
                                isMatch ? 'bg-rose-500/20 text-rose-400 font-bold border border-rose-500/40' :
                                'text-slate-300 hover:bg-slate-800'
                              }`}
                            >
                              {hasByte ? byte.toString(16).padStart(2, '0').toUpperCase() : ''}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Split Line */}
              <div className="w-[1px] bg-slate-900 self-stretch"></div>

              {/* Right pane: Printable ASCII translation */}
              <div className="w-56 font-mono text-[11px] leading-relaxed text-slate-400 flex flex-col justify-between">
                <div>
                  <div className="text-slate-500 border-b border-slate-900 pb-1 font-bold select-none mb-1 text-center">
                    PRINTABLE ASCII
                  </div>
                  {rows.map((row, rowIdx) => (
                    <div key={rowIdx} className="flex hover:bg-slate-900/40 py-1 font-semibold justify-center">
                      {Array.from({ length: 16 }).map((_, byteIdx) => {
                        const byte = row.bytes[byteIdx];
                        const absoluteIdx = row.offset + byteIdx;
                        const hasByte = byte !== undefined;
                        const isMatch = matches.has(absoluteIdx);
                        const isSelected = selectedIdx === absoluteIdx;

                        // Check printable character (ASCII 32 to 126)
                        const isPrintable = hasByte && byte >= 32 && byte <= 126;
                        const charStr = isPrintable ? String.fromCharCode(byte) : '.';

                        return (
                          <span
                            key={byteIdx}
                            onClick={() => {
                              if (hasByte) setSelectedIdx(absoluteIdx);
                            }}
                            className={`w-3.5 text-center cursor-pointer transition-all ${
                              !hasByte ? 'opacity-0' :
                              isSelected ? 'text-primary-400 font-bold underline' :
                              isMatch ? 'text-rose-400 font-bold' :
                              isPrintable ? 'text-emerald-500 hover:text-emerald-400' : 'text-slate-600'
                            }`}
                          >
                            {charStr}
                          </span>
                        );
                      })}
                    </div>
                  ))}
                </div>

                {selectedIdx !== null && fileData && (
                  <div className="p-3 bg-slate-900 rounded-xl border border-slate-850 space-y-1.5 animate-in fade-in duration-200 mt-4">
                    <span className="text-[10px] font-bold text-slate-500 block uppercase">{tr("选定字节明细")}</span>
                    <div className="grid grid-cols-2 text-[10px] gap-y-1">
                      <span className="text-slate-500">{tr("位置 (Index):")}</span>
                      <span className="text-slate-300 font-bold">{selectedIdx}</span>
                      <span className="text-slate-500">{tr("十六进制:")}</span>
                      <span className="text-primary-400 font-bold">0x{fileData[selectedIdx].toString(16).toUpperCase()}</span>
                      <span className="text-slate-500">{tr("二进制:")}</span>
                      <span className="text-slate-300 font-mono">{fileData[selectedIdx].toString(2).padStart(8, '0')}</span>
                      <span className="text-slate-500">{tr("十进制 (DEC):")}</span>
                      <span className="text-slate-300">{fileData[selectedIdx]}</span>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
};
