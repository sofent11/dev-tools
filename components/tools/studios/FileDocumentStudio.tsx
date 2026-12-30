import { translateUi as tr, useLocaleRender } from '../../../src/i18n/render';
import React from 'react';
import { Files, FileSearch, FileText } from 'lucide-react';
import { TabbedToolbox, SubTool, lazyNamed } from '../shared/TabbedToolbox';

const PdfTools = lazyNamed(() => import('../PdfTools'), 'PdfTools');
const FileInfoTool = lazyNamed(() => import('../files'), 'FileInfoTool');
const FileNameExtractorTool = lazyNamed(() => import('../files'), 'FileNameExtractorTool');
const MimeTypeTool = lazyNamed(() => import('../frontend'), 'MimeTypeTool');

const subTools: SubTool[] = [
  { id: 'pdf', stage: 'supported', name: 'PDF 工具箱', description: '合并、拆分、旋转页面或转 PNG', icon: Files, component: PdfTools },
  { id: 'file-info', stage: 'supported', name: '文件属性信息', description: '大小/类型/哈希检测', icon: FileSearch, component: FileInfoTool },
  { id: 'filename', stage: 'supported', name: '文件名路径提取', description: '从路径与 URL 中快速提取', icon: FileText, component: FileNameExtractorTool },
  { id: 'mime', stage: 'supported', name: 'MIME 类型速查', description: '扩展名与 MIME 查询', icon: FileSearch, component: MimeTypeTool },
];

export const FileDocumentStudio: React.FC = () => {
  useLocaleRender();
  return (
    <TabbedToolbox
      title={tr("文件、PDF 与 MIME 工作室")}
      description={tr("集中处理本地 PDF 合并转换、文件属性与哈希检测、文件名路径提取和 MIME 类型查询")}
      tools={subTools}
      defaultTab="pdf"
    />
  );
};
