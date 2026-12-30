import { dayProgress, localDatetimeInput, parseDateInput } from './timeCore';
import { notifyToast } from '../shared/notifyToast';
import { translateUi as tr, useLocaleRender } from '../../../src/i18n/render';
import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Copy,
  Check,
  Calculator,
  Compass,
  ListOrdered
} from 'lucide-react';
import { CronExpressionParser } from 'cron-parser';
import { Card, CardContent, CardHeader } from '../../ui/Card';
import { Button } from '../../ui/Button';
import { FieldLabel, Input, Select } from '../../ui/ToolUi';

const WORLD_ZONES = [
  { id: 'Asia/Shanghai', name: '上海 (Asia/Shanghai)', flag: '🇨🇳' },
  { id: 'Asia/Tokyo', name: '东京 (Asia/Tokyo)', flag: '🇯🇵' },
  { id: 'Asia/Singapore', name: '新加坡 (Asia/Singapore)', flag: '🇸🇬' },
  { id: 'Europe/London', name: '伦敦 (Europe/London)', flag: '🇬🇧' },
  { id: 'Europe/Berlin', name: '柏林 (Europe/Berlin)', flag: '🇩🇪' },
  { id: 'America/New_York', name: '纽约 (America/New_York)', flag: '🇺🇸' },
  { id: 'America/Los_Angeles', name: '洛杉矶 (America/Los_Angeles)', flag: '🇺🇸' },
  { id: 'Australia/Sydney', name: '悉尼 (Australia/Sydney)', flag: '🇦🇺' },
  { id: 'UTC', name: '协调世界时 (UTC)', flag: '🌐' },
];

const formatInZone = (date: Date, timeZone: string) => {
  try {
    return new Intl.DateTimeFormat('zh-CN', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
      timeZoneName: 'short',
    }).format(date);
  } catch {
    return date.toLocaleString();
  }
};

const getDayOfWeekCN = (date: Date): string => {
  const days = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];
  return days[date.getDay()];
};

export const UnixTimeStudio: React.FC = () => {
  useLocaleRender();
  const [task, setTask] = useState<'convert' | 'compare' | 'world' | 'cron'>('convert');
  const [tickerNow, setTickerNow] = useState(() => new Date());

  // Conversion States
  const [timestampInput, setTimestampInput] = useState(() => Math.floor(Date.now() / 1000).toString());
  const [unit, setUnit] = useState<'ms' | 's'>('s');
  const [targetZone, setTargetZone] = useState(() => Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Shanghai');

  const [dateStrInput, setDateStrInput] = useState(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
  });

  // Date Diff States
  const [diffStart, setDiffStart] = useState(() => localDatetimeInput(new Date()));
  const [diffEnd, setDiffEnd] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    return localDatetimeInput(d);
  });

  // Cron Predictor States
  const [cronExpression, setCronExpression] = useState('*/15 * * * 1-5');

  // Copy status maps
  const [copiedStates, setCopiedStates] = useState<Record<string, boolean>>({});

  const handleCopy = useCallback(async (text: string, key: string) => {
    if (!text) return;
    try { await navigator.clipboard.writeText(text); } catch (error) { notifyToast({ title: tr('复制失败'), description: (error as Error).message, tone: 'error' }); return; }
    setCopiedStates(prev => ({ ...prev, [key]: true }));
    setTimeout(() => {
      setCopiedStates(prev => ({ ...prev, [key]: false }));
    }, 1500);
  }, []);

  // Update ticks
  useEffect(() => {
    const timer = setInterval(() => setTickerNow(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  // Convert Timestamp -> Date Time Info
  const timestampConversionOutput = useMemo(() => {
    const numeric = Number(timestampInput.trim());
    if (!Number.isFinite(numeric) || timestampInput.trim() === '') {
      return null;
    }
    const date = new Date(unit === 's' ? numeric * 1000 : numeric);
    if (isNaN(date.getTime())) return null;

    return {
      local: date.toLocaleString('zh-CN', { hour12: false }),
      utc: date.toUTCString(),
      iso: date.toISOString(),
      zoned: formatInZone(date, targetZone),
      seconds: Math.floor(date.getTime() / 1000).toString(),
      milliseconds: date.getTime().toString(),
    };
  }, [timestampInput, unit, targetZone]);

  // Convert Date Time String -> Timestamp Info
  const dateStrConversionOutput = useMemo(() => {
    if (!dateStrInput.trim()) return null;
    const date = parseDateInput(dateStrInput);
    if (isNaN(date.getTime())) return null;

    return {
      seconds: Math.floor(date.getTime() / 1000).toString(),
      milliseconds: date.getTime().toString(),
      iso: date.toISOString(),
      local: date.toLocaleString('zh-CN', { hour12: false }),
    };
  }, [dateStrInput]);

  // Presets Handlers
  const applyPresetNow = () => {
    const now = Date.now();
    if (unit === 's') {
      setTimestampInput(Math.floor(now / 1000).toString());
    } else {
      setTimestampInput(now.toString());
    }
  };

  const applyPresetStartOfToday = () => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    if (unit === 's') {
      setTimestampInput(Math.floor(d.getTime() / 1000).toString());
    } else {
      setTimestampInput(d.getTime().toString());
    }
  };

  const applyPresetEndOfToday = () => {
    const d = new Date();
    d.setHours(23, 59, 59, 999);
    if (unit === 's') {
      setTimestampInput(Math.floor(d.getTime() / 1000).toString());
    } else {
      setTimestampInput(d.getTime().toString());
    }
  };

  const applyPresetPlus24Hours = () => {
    const current = Number(timestampInput.trim());
    if (Number.isFinite(current)) {
      const delta = unit === 's' ? 86400 : 86400000;
      setTimestampInput((current + delta).toString());
    }
  };

  const applyDatePresetNow = () => {
    const d = new Date();
    setDateStrInput(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`);
  };

  // Date Diff Output
  const dateDiffOutput = useMemo(() => {
    if (!diffStart || !diffEnd) return null;
    const d1 = new Date(diffStart);
    const d2 = new Date(diffEnd);
    if (isNaN(d1.getTime()) || isNaN(d2.getTime())) return null;

    const diffMs = Math.abs(d2.getTime() - d1.getTime());
    const totalSeconds = Math.floor(diffMs / 1000);
    const totalMinutes = Math.floor(totalSeconds / 60);
    const totalHours = Math.floor(totalMinutes / 60);
    const days = Math.floor(totalHours / 24);
    const remainingHours = totalHours % 24;

    return {
      daysAndHours: `${days} 天 ${remainingHours} 小时`,
      totalDays: (diffMs / (1000 * 60 * 60 * 24)).toFixed(2) + ' 天',
      totalHours: totalHours.toLocaleString() + ' 小时',
      totalMinutes: totalMinutes.toLocaleString() + ' 分钟',
      totalSeconds: totalSeconds.toLocaleString() + ' 秒',
    };
  }, [diffStart, diffEnd]);

  // Cron occurrence prediction
  const cronPreview = useMemo(() => {
    const expression = cronExpression.trim();
    if (!expression) {
      return { dates: [], error: '请输入有效的 Cron 表达式' };
    }
    try {
      const interval = CronExpressionParser.parse(expression);
      const nextDates: Date[] = [];
      // Get next 5 execution times
      for (let i = 0; i < 5; i++) {
        nextDates.push(interval.next().toDate());
      }
      return {
        dates: nextDates,
        error: '',
      };
    } catch (err) {
      return {
        dates: [],
        error: err instanceof Error ? err.message : '解析失败，请检查表达式语法',
      };
    }
  }, [cronExpression]);

  const progress = dayProgress(tickerNow);
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap gap-2">{([['convert',tr('时间戳换算')],['compare',tr('日期跨度')],['world',tr('世界时钟')],['cron',tr('Cron 预测')]] as const).map(([id,label]) => <Button key={id} size="sm" variant={task === id ? 'primary' : 'secondary'} onClick={() => setTask(id)}>{label}</Button>)}</div>

      {/* 🚀 Active Real-time Clock Dashboard */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Card className="md:col-span-2 border-primary-100 bg-gradient-to-r from-primary-500/10 via-transparent to-transparent dark:border-primary-950/30">
          <CardContent className="flex flex-col md:flex-row md:items-center justify-between gap-4 p-5">
            <div>
              <h3 className="text-xs font-bold text-primary-600 dark:text-primary-400 uppercase tracking-wider mb-1">
                {tr("⏱️ 当前时间与全局时间戳")}</h3>
              <p className="text-2xl font-black text-slate-800 dark:text-slate-100 font-mono tracking-tight">
                {tickerNow.toLocaleString('zh-CN', { hour12: false })}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                {tr("时区:")}{Intl.DateTimeFormat().resolvedOptions().timeZone}
              </p>
            </div>

            <div className="flex gap-3">
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3 flex flex-col justify-center min-w-[120px] shadow-sm relative group">
                <span className="text-[10px] text-slate-400 dark:text-slate-500 font-bold uppercase mb-0.5">{tr("秒级 (s)")}</span>
                <span className="font-mono text-sm font-black text-slate-700 dark:text-slate-300">
                  {Math.floor(tickerNow.getTime() / 1000)}
                </span>
                <button
                  onClick={() => handleCopy(Math.floor(tickerNow.getTime() / 1000).toString(), 'ticker-s')}
                  className="absolute top-1.5 right-1.5 p-2 text-slate-500 hover:text-primary-600 transition-colors rounded-md hover:bg-slate-100 dark:hover:bg-slate-800"
                  title={tr("复制秒级时间戳")}
                >
                  {copiedStates['ticker-s'] ? <Check className="w-3.5 h-3.5 text-green-500" /> : <Copy className="w-3.5 h-3.5" />}
                </button>
              </div>

              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3 flex flex-col justify-center min-w-[140px] shadow-sm relative group">
                <span className="text-[10px] text-slate-400 dark:text-slate-500 font-bold uppercase mb-0.5">{tr("毫秒级 (ms)")}</span>
                <span className="font-mono text-sm font-black text-slate-700 dark:text-slate-300">
                  {tickerNow.getTime()}
                </span>
                <button
                  onClick={() => handleCopy(tickerNow.getTime().toString(), 'ticker-ms')}
                  className="absolute top-1.5 right-1.5 p-2 text-slate-500 hover:text-primary-600 transition-colors rounded-md hover:bg-slate-100 dark:hover:bg-slate-800"
                  title={tr("复制毫秒级时间戳")}
                >
                  {copiedStates['ticker-ms'] ? <Check className="w-3.5 h-3.5 text-green-500" /> : <Copy className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card className="bg-gradient-to-br from-emerald-500/10 via-transparent to-transparent border-emerald-100 dark:border-emerald-950/20">
          <CardContent className="p-5 flex flex-col justify-between h-full">
            <div>
              <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 uppercase tracking-wider">{tr("今日时间进度")}</span>
              <div className="mt-2.5 flex items-center justify-between text-xs font-semibold text-slate-700 dark:text-slate-300 font-mono">
                <span>00:00</span>
                <span>{progress.percent.toFixed(2)}%</span>
                <span>24:00</span>
              </div>
              <div className="mt-1.5 h-2 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-emerald-500 transition-all duration-1000 ease-out"
                  style={{ width: `${progress.percent}%` }}
                />
              </div>
            </div>
            <div className="text-[10px] text-slate-500 mt-2 font-mono flex items-center gap-1">
              <Compass className="w-3 h-3 text-emerald-600" />
              <span>{tr("今日剩余秒数:")}{progress.remainingSeconds} {tr("秒")}</span>
            </div>
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-5">

        {/* ⏰ Column 1 & 2: Main Conversions */}
        <div className={task === 'convert' || task === 'compare' ? 'grid gap-5 lg:grid-cols-2' : 'hidden'}>

          {/* Card: Timestamp -> Date Time */}
          <Card className={task === 'convert' ? '' : 'hidden'}>
            <CardHeader
              title={tr("时间戳 ➔ 日期时间转换")}
              description={tr("双向无缝转换，支持自定义时区与丰富的毫秒级秒级自动兼容转换")}
              actions={
                <div className="flex gap-1.5 flex-wrap">
                  <Button size="sm" variant="secondary" onClick={applyPresetNow}>{tr("现在")}</Button>
                  <Button size="sm" variant="secondary" onClick={applyPresetStartOfToday}>{tr("今日零点")}</Button>
                  <Button size="sm" variant="secondary" onClick={applyPresetEndOfToday}>{tr("今日结束")}</Button>
                  <Button size="sm" variant="secondary" onClick={applyPresetPlus24Hours}>{tr("+24 小时")}</Button>
                </div>
              }
            />
            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className="md:col-span-2">
                  <FieldLabel htmlFor="time-stamp">{tr("输入 Unix 时间戳")}</FieldLabel>
                  <Input id="time-stamp"
                    className="font-mono text-sm"
                    value={timestampInput}
                    onChange={event => setTimestampInput(event.target.value)}
                    placeholder={tr("例如: 1780148255")}
                  />
                </div>
                <div>
                  <FieldLabel htmlFor="time-unit">{tr("单位")}</FieldLabel>
                  <Select id="time-unit" value={unit} onChange={event => { const next = event.target.value as 'ms' | 's'; const numeric = Number(timestampInput); if (timestampInput.trim() && Number.isFinite(numeric)) setTimestampInput(String(next === 'ms' ? numeric * 1000 : Math.trunc(numeric / 1000))); setUnit(next); }}>
                    <option value="s">{tr("秒 (s)")}</option>
                    <option value="ms">{tr("毫秒 (ms)")}</option>
                  </Select>
                </div>
              </div>

              <div>
                <FieldLabel htmlFor="time-zone" hint={tr("选择转换输出所对应的参考时区")}>{tr("目标显示时区")}</FieldLabel>
                <Select id="time-zone" value={targetZone} onChange={event => setTargetZone(event.target.value)}>
                  {!WORLD_ZONES.some(zone => zone.id === targetZone) && <option value={targetZone}>{targetZone}</option>}
                  {WORLD_ZONES.map(z => (
                    <option key={z.id} value={z.id}>{z.flag} {tr(z.name)}</option>
                  ))}
                </Select>
              </div>

              {timestampConversionOutput ? (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mt-4">
                  <div className="tool-panel p-3.5 relative group">
                    <div className="pr-8 text-xs font-bold text-slate-400 uppercase mb-1">{tr("本地时间 (Locale)")}</div>
                    <div className="font-mono text-sm text-slate-800 dark:text-slate-200 font-bold">{timestampConversionOutput.local}</div>
                    <button title={tr('复制') + ' ' + tr('本地时间 (Locale)')}
                      onClick={() => handleCopy(timestampConversionOutput.local, 'conv-local')}
                      className="absolute top-2 right-2 p-2 text-slate-500 hover:text-primary-600 transition-colors rounded"
                    >
                      {copiedStates['conv-local'] ? <Check className="w-3.5 h-3.5 text-green-500" /> : <Copy className="w-3.5 h-3.5" />}
                    </button>
                  </div>

                  <div className="tool-panel p-3.5 relative group">
                    <div className="pr-8 text-xs font-bold text-slate-400 uppercase mb-1">{tr("选定目标时区时间 (Zoned)")}</div>
                    <div className="font-mono text-sm text-slate-800 dark:text-slate-200 font-bold">{timestampConversionOutput.zoned}</div>
                    <button title={tr('复制') + ' ' + tr('选定目标时区时间 (Zoned)')}
                      onClick={() => handleCopy(timestampConversionOutput.zoned, 'conv-zoned')}
                      className="absolute top-2 right-2 p-2 text-slate-500 hover:text-primary-600 transition-colors rounded"
                    >
                      {copiedStates['conv-zoned'] ? <Check className="w-3.5 h-3.5 text-green-500" /> : <Copy className="w-3.5 h-3.5" />}
                    </button>
                  </div>

                  <div className="tool-panel p-3.5 relative group">
                    <div className="pr-8 text-xs font-bold text-slate-400 uppercase mb-1">{tr("ISO 8601 格式")}</div>
                    <div className="font-mono text-sm text-slate-800 dark:text-slate-200 break-all">{timestampConversionOutput.iso}</div>
                    <button title={tr('复制') + ' ' + tr('ISO 8601 格式')}
                      onClick={() => handleCopy(timestampConversionOutput.iso, 'conv-iso')}
                      className="absolute top-2 right-2 p-2 text-slate-500 hover:text-primary-600 transition-colors rounded"
                    >
                      {copiedStates['conv-iso'] ? <Check className="w-3.5 h-3.5 text-green-500" /> : <Copy className="w-3.5 h-3.5" />}
                    </button>
                  </div>

                  <div className="tool-panel p-3.5 relative group">
                    <div className="pr-8 text-xs font-bold text-slate-400 uppercase mb-1">{tr("UTC 格式")}</div>
                    <div className="font-mono text-xs text-slate-800 dark:text-slate-200">{timestampConversionOutput.utc}</div>
                    <button title={tr('复制') + ' ' + tr('UTC 格式')}
                      onClick={() => handleCopy(timestampConversionOutput.utc, 'conv-utc')}
                      className="absolute top-2 right-2 p-2 text-slate-500 hover:text-primary-600 transition-colors rounded"
                    >
                      {copiedStates['conv-utc'] ? <Check className="w-3.5 h-3.5 text-green-500" /> : <Copy className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="status-error p-3 text-xs leading-5">{tr("⚠️ 请输入有效的数字时间戳以查看转换。")}</div>
              )}
            </CardContent>
          </Card>

          {/* Card: Date Time -> Timestamp */}
          <Card className={task === 'convert' ? '' : 'hidden'}>
            <CardHeader
              title={tr("日期时间 ➔ 时间戳转换")}
              description={tr("支持标准 ISO-8601 或自定义的文本日期格式智能解析")}
              actions={
                <Button size="sm" variant="secondary" onClick={applyDatePresetNow}>{tr("现在")}</Button>
              }
            />
            <CardContent className="space-y-4">
              <div>
                <FieldLabel htmlFor="time-date" hint={tr("支持任意标准可解析日期格式，例如 YYYY-MM-DD HH:mm:ss 或 ISO")}>
                  {tr("输入日期时间字符串")}</FieldLabel>
                <Input id="time-date"
                  className="font-mono text-sm"
                  value={dateStrInput}
                  onChange={event => setDateStrInput(event.target.value)}
                  placeholder={tr("例如: 2026-05-30 23:00:00")}
                />
              </div>

              {dateStrConversionOutput ? (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mt-4">
                  <div className="tool-panel p-3.5 relative group">
                    <div className="pr-8 text-xs font-bold text-slate-400 uppercase mb-1">{tr("秒级时间戳 (s)")}</div>
                    <div className="font-mono text-sm text-slate-900 dark:text-slate-100 font-extrabold">{dateStrConversionOutput.seconds}</div>
                    <button title={tr('复制') + ' ' + tr('秒级时间戳 (s)')}
                      onClick={() => handleCopy(dateStrConversionOutput.seconds, 'd-sec')}
                      className="absolute top-2 right-2 p-2 text-slate-500 hover:text-primary-600 transition-colors rounded"
                    >
                      {copiedStates['d-sec'] ? <Check className="w-3.5 h-3.5 text-green-500" /> : <Copy className="w-3.5 h-3.5" />}
                    </button>
                  </div>

                  <div className="tool-panel p-3.5 relative group">
                    <div className="pr-8 text-xs font-bold text-slate-400 uppercase mb-1">{tr("毫秒级时间戳 (ms)")}</div>
                    <div className="font-mono text-sm text-slate-900 dark:text-slate-100 font-extrabold">{dateStrConversionOutput.milliseconds}</div>
                    <button title={tr('复制') + ' ' + tr('毫秒级时间戳 (ms)')}
                      onClick={() => handleCopy(dateStrConversionOutput.milliseconds, 'd-ms')}
                      className="absolute top-2 right-2 p-2 text-slate-500 hover:text-primary-600 transition-colors rounded"
                    >
                      {copiedStates['d-ms'] ? <Check className="w-3.5 h-3.5 text-green-500" /> : <Copy className="w-3.5 h-3.5" />}
                    </button>
                  </div>

                  <div className="tool-panel p-3.5 relative group">
                    <div className="pr-8 text-xs font-bold text-slate-400 uppercase mb-1">{tr("解析为 ISO 格式")}</div>
                    <div className="font-mono text-xs text-slate-700 dark:text-slate-350 break-all">{dateStrConversionOutput.iso}</div>
                    <button title={tr('复制') + ' ' + tr('解析为 ISO 格式')}
                      onClick={() => handleCopy(dateStrConversionOutput.iso, 'd-iso')}
                      className="absolute top-2 right-2 p-2 text-slate-500 hover:text-primary-600 transition-colors rounded"
                    >
                      {copiedStates['d-iso'] ? <Check className="w-3.5 h-3.5 text-green-500" /> : <Copy className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="status-error p-3 text-xs leading-5">{tr("⚠️ 日期格式不正确，解析失败。")}</div>
              )}
            </CardContent>
          </Card>

          {/* Card: Date Diff Calculator */}
          <Card className={task === 'compare' ? 'lg:col-span-2' : 'hidden'}>
            <CardHeader
              title={tr("📅 日期时间跨度计算器")}
              description={tr("支持高精度跨度统计，快速计算两个精确时刻之间的差距")}
            />
            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-center">
                <div>
                  <FieldLabel htmlFor="time-start">{tr("起始时间 (Start Date)")}</FieldLabel>
                  <input id="time-start"
                    type="datetime-local"
                    className="w-full p-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-primary-200 focus:outline-none dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100 text-sm font-semibold"
                    value={diffStart}
                    onChange={e => setDiffStart(e.target.value)}
                  />
                </div>
                <div>
                  <FieldLabel htmlFor="time-end">{tr("结束时间 (End Date)")}</FieldLabel>
                  <input id="time-end"
                    type="datetime-local"
                    className="w-full p-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-primary-200 focus:outline-none dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100 text-sm font-semibold"
                    value={diffEnd}
                    onChange={e => setDiffEnd(e.target.value)}
                  />
                </div>
              </div>

              {dateDiffOutput ? (
                <div className="grid grid-cols-2 gap-2 mt-2">
                  <div className="tool-panel p-3 col-span-2 bg-gradient-to-r from-primary-500/5 to-transparent flex items-center justify-between">
                    <div>
                      <span className="text-[10px] text-slate-400 font-bold uppercase block">{tr("总时间差距")}</span>
                      <span className="text-base font-extrabold text-primary-700 dark:text-primary-400 font-mono">
                        {tr(dateDiffOutput.daysAndHours)}
                      </span>
                    </div>
                    <Calculator className="w-5 h-5 text-primary-600 opacity-60" />
                  </div>
                  <div className="tool-panel p-3">
                    <span className="text-[10px] text-slate-400 font-bold uppercase block">{tr("折合天数")}</span>
                    <span className="text-sm font-semibold text-slate-800 dark:text-slate-200 font-mono">{tr(dateDiffOutput.totalDays)}</span>
                  </div>
                  <div className="tool-panel p-3">
                    <span className="text-[10px] text-slate-400 font-bold uppercase block">{tr("折合小时")}</span>
                    <span className="text-sm font-semibold text-slate-800 dark:text-slate-200 font-mono">{tr(dateDiffOutput.totalHours)}</span>
                  </div>
                  <div className="tool-panel p-3">
                    <span className="text-[10px] text-slate-400 font-bold uppercase block">{tr("折合分钟")}</span>
                    <span className="text-sm font-semibold text-slate-800 dark:text-slate-200 font-mono">{tr(dateDiffOutput.totalMinutes)}</span>
                  </div>
                  <div className="tool-panel p-3">
                    <span className="text-[10px] text-slate-400 font-bold uppercase block">{tr("折合秒数")}</span>
                    <span className="text-sm font-semibold text-slate-800 dark:text-slate-200 font-mono">{tr(dateDiffOutput.totalSeconds)}</span>
                  </div>
                </div>
              ) : (
                <div className="status-error p-3 text-xs leading-5">{tr("⚠️ 请配置有效的起止时间。")}</div>
              )}
            </CardContent>
          </Card>
        </div>

        {/* 🌏 Column 3: World Clocks & Cron Triggers */}
        <div className={task === 'world' || task === 'cron' ? 'space-y-5' : 'hidden'}>

          {/* Card: World Clock Comparison */}
          <Card className={task === 'world' ? 'flex flex-col' : 'hidden'}>
            <CardHeader
              title={tr("🌐 世界主要城市时区时钟")}
              description={tr("高精度秒级同步跳秒比较表")}
            />
            <CardContent className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 flex-1">
              {WORLD_ZONES.map(zone => (
                <div
                  key={zone.id}
                  className="flex flex-col items-start justify-between p-4 rounded-lg border border-slate-200/60 dark:border-slate-850 bg-slate-50/50 hover:bg-slate-50 dark:bg-slate-900/50 dark:hover:bg-slate-900 transition-all gap-3"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-lg flex-none select-none">{zone.flag}</span>
                    <div className="min-w-0">
                      <div className="text-[10px] font-bold text-slate-700 dark:text-slate-350 truncate">{zone.id.split('/')[1] || zone.id}</div>
                      <div className="text-[9px] text-slate-400 uppercase font-semibold truncate">{zone.id}</div>
                    </div>
                  </div>
                  <div className="font-mono text-xs font-black text-primary-700 dark:text-primary-400 whitespace-nowrap text-right">
                    {formatInZone(tickerNow, zone.id)}
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>

          {/* Card: Cron Trigger Predictor */}
          <Card className={task === 'cron' ? '' : 'hidden'}>
            <CardHeader
              title={tr("⏳ Cron 表达式执行预测")}
              description={tr("使用 cron-parser 瞬间展现未来 5 次的精确执行时刻")}
            />
            <CardContent className="space-y-4">
              <div>
                <FieldLabel htmlFor="time-cron" hint={tr("支持 5 位标准 Cron 表达式")}>{tr("输入 Cron 表达式")}</FieldLabel>
                <Input id="time-cron"
                  className="font-mono text-sm font-bold text-slate-800 dark:text-slate-200"
                  value={cronExpression}
                  onChange={event => setCronExpression(event.target.value)}
                  placeholder="*/15 * * * 1-5"
                />
              </div>

              {cronPreview.error ? (
                <div className="status-error p-3 text-xs leading-5">
                  {cronPreview.error}
                </div>
              ) : (
                <div className="space-y-2">
                  <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider block flex items-center gap-1">
                    <ListOrdered className="w-3.5 h-3.5 text-primary-600" />{tr("未来 5 次触发预测")}</span>

                  <div className="space-y-1.5">
                    {cronPreview.dates.map((date, idx) => {
                      const localStr = date.toLocaleString('zh-CN', { hour12: false });
                      const dayOfWeek = getDayOfWeekCN(date);
                      const timestampStr = Math.floor(date.getTime() / 1000).toString();
                      const key = `cron-${idx}`;

                      return (
                        <div
                          key={idx}
                          className="tool-panel p-2.5 flex flex-col gap-1 text-xs relative group"
                        >
                          <div className="flex items-center justify-between text-slate-400">
                            <span className="font-bold text-primary-600">{tr("第")}{idx + 1} {tr("次")}</span>
                            <span className="font-semibold">{tr(dayOfWeek)}</span>
                          </div>
                          <div className="font-mono font-bold text-slate-800 dark:text-slate-200">
                            {localStr}
                          </div>
                          <div className="font-mono text-[10px] text-slate-500 flex items-center gap-1">
                            <span>TS: {timestampStr}</span>
                          </div>

                          <button
                            onClick={() => handleCopy(timestampStr, key)}
                            className="absolute top-2.5 right-2.5 p-2 text-slate-500 hover:text-primary-600 transition-colors rounded bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700"
                            title={tr("复制触发时刻秒级时间戳")}
                          >
                            {copiedStates[key] ? <Check className="w-3 h-3 text-green-500" /> : <Copy className="w-3 h-3" />}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
};

export default UnixTimeStudio;
