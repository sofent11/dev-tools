import React, { useMemo } from 'react';
import { Button } from '../../ui/Button';
import { useI18n } from '../../../src/i18n';
import { useToolNavigation, type JsonTransfer } from './toolNavigation';

const destinations = [
  { tab: 'json', name: 'JSON 格式化' },
  { tab: 'json-schema', name: 'JSON Schema' },
  { tab: 'json-diff', side: 'left', name: '原始 JSON · 左侧' },
  { tab: 'json-diff', side: 'right', name: '修改 JSON · 右侧' },
  { tab: 'json2ts', name: 'JSON 转代码' },
] as const;
let snapshotVersion = 0;

export const OpenJsonIn: React.FC<{
  text: string;
  source: JsonTransfer['source'];
  sensitive?: boolean;
}> = ({ text, source, sensitive }) => {
  const { t } = useI18n();
  const { navigate } = useToolNavigation();
  const status = useMemo(() => {
    if (!text) return 'empty';
    if (text.length > 1_000_000 || new TextEncoder().encode(text).length > 1_000_000) return 'oversize';
    if (source === 'http') {
      // Syntax check only. The exact response, including numeric tokens, is passed on.
      try { JSON.parse(text); } catch { return 'invalid'; }
    }
    return 'valid';
  }, [text, source]);

  if (status === 'oversize') return <span className="text-xs text-slate-500">{t('超过 1 MB，无法直接传递。')}</span>;
  if (status !== 'valid') return null;
  return <select className="max-w-full rounded border px-2 py-1 text-xs" aria-label={t('用其他工具打开')} value="" onChange={event => {
    const target = destinations.find(item => ('side' in item ? item.side : item.tab) === event.target.value);
    if (!target) return;
    navigate('data-format-studio', target.tab, { incoming: {
      text, source, sensitive: source === 'http' || !!sensitive, version: ++snapshotVersion,
      side: 'side' in target ? target.side : undefined,
    } });
  }}>
    <option disabled value="">{t('用其他工具打开')}</option>
    {destinations.filter(item => item.tab !== source).map(item => {
      const key = 'side' in item ? item.side : item.tab;
      return <option key={key} value={key}>{'side' in item && t('JSON 结构化对比') + ' · '}{t(item.name)}</option>;
    })}
  </select>;
};

export const ReceiveJson: React.FC<{
  value: string | { left: string; right: string };
  onAccept: (snapshot: JsonTransfer) => void;
}> = ({ value, onAccept }) => {
  const { t } = useI18n();
  const { incoming, dismiss } = useToolNavigation();
  if (!incoming) return null;
  const { source, side, version, sensitive } = incoming;
  const existing = typeof value === 'string' ? value : value[side || 'left'];
  return <section aria-label={t('待接收的 JSON')} className="workflow-notice flex flex-wrap items-center gap-2 text-xs">
    <span className="mr-auto">
      {t('来自')} {t(source === 'http' ? 'HTTP 响应' : 'JSON 格式化')} · #{version}
      {side && <> → {t(side === 'left' ? '原始 JSON · 左侧' : '修改 JSON · 右侧')}</>}
      {sensitive && <> · {t('仅当前标签页')}</>}
    </span>
    <Button size="sm" onClick={() => { onAccept(incoming); dismiss(); }}>{existing ? t('替换当前输入') : t('载入内容')}</Button>
    <Button size="sm" variant="ghost" onClick={dismiss}>{t('取消传递')}</Button>
  </section>;
};
