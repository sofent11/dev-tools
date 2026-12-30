import { translateUi as tr, useLocaleRender } from '../../../src/i18n/render';
import React, { lazy } from 'react';
import { Crosshair, FileVideo, Grid3X3, Image, Images, LayoutTemplate, Palette, Scissors } from 'lucide-react';
import { TabbedToolbox, SubTool, lazyNamed } from '../shared/TabbedToolbox';

const ImageTools = lazyNamed(() => import('../ImageTools'), 'ImageTools');
const BackgroundRemoval = lazyNamed(() => import('./BackgroundRemoval'), 'BackgroundRemoval');
const ImageToBase64Tool = lazyNamed(() => import('../images'), 'ImageToBase64Tool');
const ImageColorExtractTool = lazyNamed(() => import('../images'), 'ImageColorExtractTool');
const ImageWatermarkTool = lazyNamed(() => import('../images'), 'ImageWatermarkTool');
const PerlerBeadTool = lazyNamed(() => import('../images'), 'PerlerBeadTool');
const HeadshotExtractor = lazyNamed(() => import('../HeadshotExtractor'), 'HeadshotExtractor');
const AnimationFrameExtractor = lazy(() => import('../AnimationFrameExtractor').then(m => ({ default: m.AnimationFrameExtractor })));
const VideoDownloader = lazyNamed(() => import('../VideoDownloader'), 'VideoDownloader');
const VisualCentroidTool = lazyNamed(() => import('../images/VisualCentroidTool'), 'VisualCentroidTool');

const subTools: SubTool[] = [
  { id: 'image', stage: 'supported', name: '图片压缩/转换', description: '压缩、格式转换、表情包拆分与矢量化', icon: Image, component: ImageTools },
  { id: 'background-removal', stage: 'supported', name: '色键抠图与精修', description: '背景色去除、画笔擦除与恢复', icon: Scissors, component: BackgroundRemoval },
  { id: 'image-base64', stage: 'supported', name: '图片转 Base64', description: '图片 Data URL', icon: Images, component: ImageToBase64Tool },
  { id: 'image-colors', stage: 'supported', name: '图片颜色提取', description: '主色与色板', icon: Palette, component: ImageColorExtractTool },
  { id: 'image-watermark', stage: 'supported', name: '图片水印', description: 'Canvas 文字水印', icon: LayoutTemplate, component: ImageWatermarkTool },
  { id: 'visual-centroid', stage: 'supported', name: '视觉质心计算器', description: '透明度阈值、包围盒中心与背景移除辅助', icon: Crosshair, component: VisualCentroidTool },
  { id: 'perler-beads', stage: 'supported', name: '拼豆图纸生成', description: '图片转拼豆网格 (Worker 异步加速)', icon: Grid3X3, component: PerlerBeadTool },
  { id: 'headshot', stage: 'supported', name: '大头照提取', description: '自动人脸/肩部裁剪', icon: Image, component: HeadshotExtractor },
  { id: 'animation-frame', stage: 'supported', name: '动画帧提取', description: '动图与 Lottie 逐帧提取', icon: FileVideo, component: AnimationFrameExtractor },
  { id: 'video-download', stage: 'experimental', name: '视频下载解析', description: '解析视频直链 / HLS 视频流', icon: FileVideo, component: VideoDownloader },
];

export const ImageMediaStudio: React.FC = () => {
  useLocaleRender();
  return (
    <TabbedToolbox
      title={tr("图片、动画与视频工作室")}
      description={tr("集中处理图片压缩转换、抠图、水印、人像裁剪、动画帧提取、拼豆图纸和浏览器本地优先的视频解析")}
      tools={subTools}
      defaultTab="image"
    />
  );
};
