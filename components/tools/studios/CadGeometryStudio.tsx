import { translateUi as tr, useLocaleRender } from '../../../src/i18n/render';
import React, { lazy } from 'react';
import { Box, Boxes, Gem, Layers, Ruler } from 'lucide-react';
import { TabbedToolbox, SubTool, lazyNamed } from '../shared/TabbedToolbox';

const JewelryCustomizer = lazy(() => import('../JewelryCustomizer'));
const StlRepairTool = lazy(() => import('../StlRepair'));
const VoronoiLatticeTool = lazy(() => import('../VoronoiLattice'));
const CsgWorkbench = lazyNamed(() => import('./CsgWorkbench'), 'CsgWorkbench');
const SmartGeometryTool = lazy(() => import('../SmartGeometry'));

const subTools: SubTool[] = [
  { id: 'jewelry', stage: 'experimental', name: '文字首饰定制', description: '文字首饰生成器与 3D PBR 实时预览及 DXF/STL 导出', icon: Gem, component: JewelryCustomizer },
  { id: 'stl-repair', stage: 'experimental', name: 'STL 修复/降面', description: '本地清理 / 降面 / 导出及 Worker 进度反馈', icon: Box, component: StlRepairTool },
  { id: 'stl-voronoi', stage: 'experimental', name: 'STL 镂空/Voronoi', description: '本地蜂窝镂空 / STL 预览与导出', icon: Boxes, component: VoronoiLatticeTool },
  { id: '3d-csg', stage: 'experimental', name: '3D 实体布尔运算', description: '网页端 3D 实体交互式并集、差集、交集运算与 STL 导出', icon: Layers, component: CsgWorkbench },
  { id: 'smart-geometry', stage: 'experimental', name: '小学几何练习', description: '自由作图与 JSON 步骤讲解', icon: Ruler, component: SmartGeometryTool },
];

export const CadGeometryStudio: React.FC = () => { useLocaleRender(); return (
  <TabbedToolbox
    title={tr("3D 打印、CAD 与几何工作室")}
    description={tr("面向 3D 打印、CAD 建模、首饰定制和交互几何讲解的空间计算工具集合")}
    tools={subTools}
    defaultTab="jewelry"
  />
); };
