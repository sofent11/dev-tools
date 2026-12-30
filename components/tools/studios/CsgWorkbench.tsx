import { translateUi as tr } from '../../../src/i18n/render';
import React, { useState, useEffect, useRef, useCallback } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import { useMeshStore, SharedMesh } from '../shared/meshStore';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import { STLExporter } from 'three/examples/jsm/exporters/STLExporter.js';
import {
  HelpCircle, Layers, Trash2, Download, RefreshCw, Eye, EyeOff, Plus, Settings, Ruler
} from 'lucide-react';
import { useI18n } from '../../../src/i18n';
import { notifyToast } from '../shared/notifyToast';
import { FileDropzone, WorkflowSteps } from '../shared/WorkflowUi';

interface ShapeConfig {
  id: string;
  name: string;
  nameKey?: string;
  nameSuffix?: string;
  type: 'cube' | 'sphere' | 'cylinder' | 'cone' | 'upload';
  posX: number;
  posY: number;
  posZ: number;
  scaleX: number;
  scaleY: number;
  scaleZ: number;
  rotation?: [number, number, number, number];
  color: string;
  visible: boolean;
  uploadedGeo: THREE.BufferGeometry | null;
  uploadedFileName: string;
}

type MaterialType = 'default' | 'gold' | 'silver' | 'jade' | 'glass';

let globalShapeIdCounter = 3;

const PRESET_COLORS = [
  '#3b82f6', // blue
  '#f59e0b', // amber
  '#10b981', // emerald
  '#6366f1', // indigo
  '#ec4899', // pink
  '#14b8a6', // teal
];

export const getCsgTrianglePositions = (geometry: THREE.BufferGeometry): Float32Array => {
  const triangles = geometry.index ? geometry.toNonIndexed() : geometry;
  const attribute = triangles.getAttribute('position') as THREE.BufferAttribute | undefined;
  if (!attribute || attribute.count === 0 || attribute.count % 3 !== 0) {
    if (triangles !== geometry) triangles.dispose();
    throw new Error('输入网格不包含完整三角面。');
  }
  const positions = new Float32Array(attribute.array);
  if (triangles !== geometry) triangles.dispose();
  if (!positions.every(Number.isFinite)) throw new Error('输入网格包含无效坐标。');
  return positions;
};

export const CsgWorkbench: React.FC = () => {
  const { t } = useI18n();
  const containerRef = useRef<HTMLDivElement>(null);
  const sharedMesh = useMeshStore(state => state.sharedMesh);
  
  // Scene objects hierarchy state
  const [shapes, setShapes] = useState<ShapeConfig[]>([
    {
      id: 'shape-1',
      name: '基准立方体 A',
      nameKey: '基准立方体 A',
      type: 'cube',
      posX: 0,
      posY: 0,
      posZ: 0,
      scaleX: 15,
      scaleY: 15,
      scaleZ: 15,
      color: PRESET_COLORS[0],
      visible: true,
      uploadedGeo: null,
      uploadedFileName: ''
    },
    {
      id: 'shape-2',
      name: '开孔球体 B',
      nameKey: '开孔球体 B',
      type: 'sphere',
      posX: 8,
      posY: 4,
      posZ: 0,
      scaleX: 10,
      scaleY: 10,
      scaleZ: 10,
      color: PRESET_COLORS[1],
      visible: true,
      uploadedGeo: null,
      uploadedFileName: ''
    }
  ]);

  const [selectedShapeId, setSelectedShapeId] = useState<string>('shape-2');
  const [baseShapeId, setBaseShapeId] = useState<string>('shape-1');
  const [toolShapeIds, setToolShapeIds] = useState<Record<string, boolean>>({ 'shape-2': true });

  const [isProcessing, setIsProcessing] = useState(false);
  const [isReadingMesh, setIsReadingMesh] = useState(false);
  const uploadReaderRef = useRef<FileReader | null>(null);
  const uploadRequestRef = useRef(0);
  const uploadedGeometriesRef = useRef(new Set<THREE.BufferGeometry>());
  const [resultGeometry, setResultGeometry] = useState<THREE.BufferGeometry | null>(null);
  const [resultStats, setResultStats] = useState<{ vertices: number; triangles: number } | null>(null);
  const [opType, setOpType] = useState<'union' | 'subtract' | 'intersect' | null>(null);
  const [showWireframe, setShowWireframe] = useState(false);
  const [gizmoMode, setGizmoMode] = useState<'translate' | 'rotate' | 'scale'>('translate');
  const [materialType, setMaterialType] = useState<MaterialType>('default');

  const [sceneReady, setSceneReady] = useState(false);

  const [progressPercent, setProgressPercent] = useState<number>(0);
  const [progressText, setProgressText] = useState<string>('');
  const [statusMessage, setStatusMessage] = useState<{ tone: 'info' | 'warning' | 'success'; text: string } | null>({
    tone: 'warning',
    text: '实验级浏览器 CSG：适合快速预览布尔结果，导出前仍建议用 STL 修复工具或切片软件复检水密性。',
  });

  const workerRef = useRef<Worker | null>(null);
  const requestIdRef = useRef<number>(0);

  useEffect(() => {
    return () => {
      requestIdRef.current += 1;
      uploadRequestRef.current += 1;
      uploadReaderRef.current?.abort();
      workerRef.current?.terminate();
      uploadedGeometriesRef.current.forEach(geometry => geometry.dispose());
      uploadedGeometriesRef.current.clear();
    };
  }, []);

  // WebGL scene refs
  const sceneRef = useRef<THREE.Scene | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const transformControlsRef = useRef<TransformControls | null>(null);
  const isTransformingRef = useRef<boolean>(false);

  // Mesh objects inside scene mapping
  const meshesMapRef = useRef<Map<string, THREE.Mesh>>(new Map());
  const boxHelpersMapRef = useRef<Map<string, THREE.BoxHelper>>(new Map());
  const resultMeshRef = useRef<THREE.Mesh | null>(null);

  // Sync ref to prevent state-closure stale bugs
  const shapesRef = useRef<ShapeConfig[]>(shapes);
  useEffect(() => {
    shapesRef.current = shapes;
    const current = new Set(shapes.flatMap(shape => shape.uploadedGeo ? [shape.uploadedGeo] : []));
    uploadedGeometriesRef.current.forEach(geometry => { if (!current.has(geometry)) geometry.dispose(); });
    uploadedGeometriesRef.current = current;
  }, [shapes]);

  // Handle STL uploading
  const handleStlUpload = (files: File[], id: string) => {
    const file = files[0];
    if (!file || isProcessing) return;
    if (!/\.stl$/i.test(file.name) || !file.size || file.size > 64 * 1024 * 1024) {
      setStatusMessage({ tone: 'warning', text: '请选择非空 STL 文件，大小不能超过 64 MB。' });
      return;
    }
    uploadRequestRef.current += 1;
    const request = uploadRequestRef.current;
    uploadReaderRef.current?.abort();
    const reader = new FileReader();
    uploadReaderRef.current = reader;
    setIsReadingMesh(true);
    reader.onload = (e) => {
      if (request !== uploadRequestRef.current) return;
      const contents = e.target?.result as ArrayBuffer;
      try {
        const loader = new STLLoader();
        const geometry = loader.parse(contents);
        const positions = getCsgTrianglePositions(geometry);
        if (positions.length / 9 > 50000) { geometry.dispose(); throw new Error('CSG 输入累计最多 50,000 个三角面，请先降面。'); }
        geometry.computeVertexNormals();
        geometry.center();

        setShapes(prev => prev.map(s => {
          if (s.id === id) {
            return {
              ...s,
              type: 'upload',
              uploadedGeo: geometry,
              uploadedFileName: file.name
            };
          }
          return s;
        }));
      } catch (error) {
        const message = error instanceof Error ? error.message : '解析 STL 文件失败，请确保格式正确！';
        setStatusMessage({ tone: 'warning', text: message });
        notifyToast({ title: 'STL 解析失败', description: message, tone: 'error' });
      } finally { setIsReadingMesh(false); }
    };
    reader.onerror = () => { if (request !== uploadRequestRef.current) return; setIsReadingMesh(false); setStatusMessage({ tone: 'warning', text: 'STL 文件读取失败，请更换文件。' }); };
    reader.readAsArrayBuffer(file);
  };

  // Add new shape to hierarchy
  const addShape = (type: 'cube' | 'sphere' | 'cylinder' | 'cone') => {
    const newId = `shape-${globalShapeIdCounter++}`;
    const color = PRESET_COLORS[shapes.length % PRESET_COLORS.length];
    const newShape: ShapeConfig = {
      id: newId,
      name: `新增实体 ${shapes.length + 1}`,
      nameKey: '新增实体',
      nameSuffix: ` ${shapes.length + 1}`,
      type,
      posX: 5,
      posY: 5,
      posZ: 0,
      scaleX: 10,
      scaleY: 10,
      scaleZ: 10,
      color,
      visible: true,
      uploadedGeo: null,
      uploadedFileName: ''
    };

    setShapes(prev => [...prev, newShape]);
    setSelectedShapeId(newId);
  };

  const importSharedMesh = (shared: SharedMesh) => {
    const newId = `shape-${globalShapeIdCounter++}`;
    const color = PRESET_COLORS[shapes.length % PRESET_COLORS.length];

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(shared.positions.slice(), 3));
    geometry.setIndex(new THREE.Uint32BufferAttribute(shared.indices.slice(), 1));
    geometry.computeVertexNormals();
    geometry.center();

    const newShape: ShapeConfig = {
      id: newId,
      name: `导入 - ${shared.fileName.replace(/\.[^.]+$/, '')}`,
      nameKey: '导入',
      nameSuffix: ` - ${shared.fileName.replace(/\.[^.]+$/, '')}`,
      type: 'upload',
      posX: 0,
      posY: 0,
      posZ: 0,
      scaleX: 10,
      scaleY: 10,
      scaleZ: 10,
      color,
      visible: true,
      uploadedGeo: geometry,
      uploadedFileName: shared.fileName
    };

    setShapes(prev => [...prev, newShape]);
    setSelectedShapeId(newId);
  };

  const deleteShape = (id: string) => {
    if (shapes.length <= 1) {
      setStatusMessage({ tone: 'warning', text: '场景中必须保留至少一个实体。' });
      return;
    }
    setShapes(prev => prev.filter(s => s.id !== id));
    if (selectedShapeId === id) {
      const remaining = shapes.filter(s => s.id !== id);
      setSelectedShapeId(remaining[0]?.id || '');
    }
  };

  const toggleVisibility = (id: string) => {
    setShapes(prev => prev.map(s => {
      if (s.id === id) return { ...s, visible: !s.visible };
      return s;
    }));
  };

  const getShapeName = (shape: ShapeConfig) => shape.nameKey ? `${t(shape.nameKey)}${shape.nameSuffix || ''}` : shape.name;

  const renameShape = (id: string, name: string) => {
    setShapes(prev => prev.map(s => {
      if (s.id === id) return { ...s, name, nameKey: undefined, nameSuffix: undefined };
      return s;
    }));
  };

  // Build local geometry based on type and scale
  const buildGeometry = useCallback((config: ShapeConfig, applyRotation = true): THREE.BufferGeometry => {
    if (config.type === 'upload' && config.uploadedGeo) {
      const geo = config.uploadedGeo.clone();
      geo.scale(config.scaleX / 10, config.scaleY / 10, config.scaleZ / 10);
      if (applyRotation && config.rotation) geo.applyQuaternion(new THREE.Quaternion(...config.rotation));
      return geo;
    }

    let base: THREE.BufferGeometry;
    switch (config.type) {
      case 'sphere':
        base = new THREE.SphereGeometry(1, 32, 32);
        break;
      case 'cylinder':
        base = new THREE.CylinderGeometry(1, 1, 2, 32);
        break;
      case 'cone':
        base = new THREE.ConeGeometry(1, 2, 32);
        break;
      case 'cube':
      default:
        base = new THREE.BoxGeometry(1, 1, 1);
        break;
    }

    base.scale(config.scaleX, config.scaleY, config.scaleZ);
    if (applyRotation && config.rotation) base.applyQuaternion(new THREE.Quaternion(...config.rotation));
    base.computeVertexNormals();
    return base;
  }, []);

  const getWorker = () => {
    if (!workerRef.current) {
      workerRef.current = new Worker(new URL('../shared/csg.worker.ts', import.meta.url), { type: 'module' });
    }
    return workerRef.current;
  };

  // Execute advanced multiple Boolean CSG calculations asynchronously via Web Worker
  const executeCsg = (type: 'union' | 'subtract' | 'intersect') => {
    if (isProcessing || isReadingMesh) return;
    const baseShape = shapes.find(s => s.id === baseShapeId);
    if (!baseShape || !baseShape.visible) {
      setStatusMessage({ tone: 'warning', text: '请确保已选定并显示基准实体。' });
      return;
    }

    const activeTools = shapes.filter(s => s.id !== baseShapeId && toolShapeIds[s.id] && s.visible);
    if (activeTools.length === 0) {
      setStatusMessage({ tone: 'warning', text: '请在场景树勾选至少一个工具实体作为布尔计算输入。' });
      return;
    }

    setIsProcessing(true);
    setOpType(type);
    setProgressPercent(0);
    setProgressText('已启动 Web Worker 线程...');
    setStatusMessage({ tone: 'info', text: '正在 Worker 中执行实验级布尔运算，请保持页面打开。' });

    const id = requestIdRef.current + 1;
    requestIdRef.current = id;

    try {
    // 1. Prepare Base Geometry position attribute
    const baseGeo = buildGeometry(baseShape);
    baseGeo.translate(baseShape.posX, baseShape.posY, baseShape.posZ);
    const basePositions = getCsgTrianglePositions(baseGeo);
    baseGeo.dispose();

    // 2. Prepare Tools position attributes and transform parameters
    const toolsData = activeTools.map(tool => {
      const toolGeo = buildGeometry(tool);
      const toolPositions = getCsgTrianglePositions(toolGeo);
      toolGeo.dispose();
      return {
        positions: toolPositions,
        posX: tool.posX,
        posY: tool.posY,
        posZ: tool.posZ
      };
    });

    if ((basePositions.length + toolsData.reduce((sum, tool) => sum + tool.positions.length, 0)) / 9 > 50000) {
      throw new Error('CSG 输入累计最多 50,000 个三角面，请先降面。');
    }
    const worker = getWorker();

    worker.onmessage = (event: MessageEvent<unknown>) => {
      const data = event.data as {
        id: number;
        type: 'success' | 'error' | 'progress';
        progress?: number;
        status?: string;
        mesh?: { positions: ArrayBuffer; normals: ArrayBuffer; uvs: ArrayBuffer };
        stats?: { vertices: number; triangles: number };
        error?: string;
      };
      if (data.id !== requestIdRef.current) return;

      if (data.type === 'progress') {
        setProgressPercent(data.progress || 0);
        setProgressText(data.status || '');
        return;
      }

      setIsProcessing(false);
      if (data.type === 'error') {
        const message = data.error || '空间布尔运算失败';
        setStatusMessage({ tone: 'warning', text: message });
        notifyToast({ title: '空间布尔运算失败', description: message, tone: 'error' });
        setOpType(null);
        return;
      }

      const { positions, normals, uvs } = data.mesh!;
      const resultGeo = new THREE.BufferGeometry();
      resultGeo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(positions), 3));
      resultGeo.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(normals), 3));
      resultGeo.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(uvs), 2));
      resultGeo.computeBoundingBox();
      resultGeo.computeBoundingSphere();

      setResultGeometry(resultGeo);
      setResultStats(data.stats || null);
      setStatusMessage({ tone: positions.byteLength ? 'success' : 'warning', text: positions.byteLength ? '布尔运算完成；结果为浏览器端实验级网格，请导出后复检。' : '运算结果为空；请检查交集、减法顺序与形状位置。' });
    };

    worker.onerror = event => {
      if (id !== requestIdRef.current) return;
      setIsProcessing(false);
      const message = event.message || 'Worker 执行失败';
      setStatusMessage({ tone: 'warning', text: message });
      notifyToast({ title: 'CSG Worker 执行失败', description: message, tone: 'error' });
      setOpType(null);
      worker.terminate();
      workerRef.current = null;
    };

    // Serialize and post message to worker
    worker.postMessage({
      id,
      opType: type,
      base: { positions: basePositions },
      tools: toolsData
    }, [basePositions.buffer, ...toolsData.map(t => t.positions.buffer)]);
    } catch (error) {
      setIsProcessing(false);
      setOpType(null);
      setStatusMessage({ tone: 'warning', text: error instanceof Error ? error.message : '无法启动布尔运算，请重试。' });
    }
  };

  // Export and download STL
  const downloadStl = () => {
    if (!resultMeshRef.current || !resultGeometry?.getAttribute('position')?.count) return;
    const exporter = new STLExporter();
    const result = exporter.parse(resultMeshRef.current, { binary: true });
    
    const blob = new Blob([result], { type: 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `csg_tree_result_${opType}.stl`;
    link.click();
    URL.revokeObjectURL(url);
  };

  // Handle parameters updates cleanly
  const handleParamChange = useCallback(<K extends keyof ShapeConfig>(id: string, key: K, val: ShapeConfig[K]) => {
    setShapes(prev => prev.map(s => {
      if (s.id === id) {
        return { ...s, [key]: val };
      }
      return s;
    }));
  }, []);

  // Bounding box quick alignment solver (align B relative to A)
  const alignShape = (type: 'centerX' | 'centerY' | 'centerZ' | 'centerAll' | 'top' | 'bottom' | 'right' | 'left' | 'front' | 'back') => {
    const baseShape = shapes.find(s => s.id === baseShapeId);
    const targetShape = shapes.find(s => s.id === selectedShapeId);

    if (!baseShape || !targetShape || baseShape.id === targetShape.id) {
      setStatusMessage({ tone: 'warning', text: '请选择一个非基准的工具实体进行对齐。' });
      return;
    }

    const geoA = buildGeometry(baseShape);
    const geoB = buildGeometry(targetShape);

    geoA.computeBoundingBox();
    geoB.computeBoundingBox();

    const boxA = geoA.boundingBox!;
    const boxB = geoB.boundingBox!;

    // World centers of A
    const cAx = baseShape.posX + (boxA.min.x + boxA.max.x) / 2;
    const cAy = baseShape.posY + (boxA.min.y + boxA.max.y) / 2;
    const cAz = baseShape.posZ + (boxA.min.z + boxA.max.z) / 2;

    // Local center offsets of B
    const hcBx = (boxB.min.x + boxB.max.x) / 2;
    const hcBy = (boxB.min.y + boxB.max.y) / 2;
    const hcBz = (boxB.min.z + boxB.max.z) / 2;

    let newX = targetShape.posX;
    let newY = targetShape.posY;
    let newZ = targetShape.posZ;

    switch (type) {
      case 'centerX':
        newX = cAx - hcBx;
        break;
      case 'centerY':
        newY = cAy - hcBy;
        break;
      case 'centerZ':
        newZ = cAz - hcBz;
        break;
      case 'centerAll':
        newX = cAx - hcBx;
        newY = cAy - hcBy;
        newZ = cAz - hcBz;
        break;
      case 'top':
        newY = baseShape.posY + boxA.max.y - boxB.min.y;
        break;
      case 'bottom':
        newY = baseShape.posY + boxA.min.y - boxB.max.y;
        break;
      case 'right':
        newX = baseShape.posX + boxA.max.x - boxB.min.x;
        break;
      case 'left':
        newX = baseShape.posX + boxA.min.x - boxB.max.x;
        break;
      case 'front':
        newZ = baseShape.posZ + boxA.max.z - boxB.min.z;
        break;
      case 'back':
        newZ = baseShape.posZ + boxA.min.z - boxB.max.z;
        break;
    }

    geoA.dispose();
    geoB.dispose();

    setShapes(prev => prev.map(s => {
      if (s.id === targetShape.id) {
        return {
          ...s,
          posX: Number(newX.toFixed(2)),
          posY: Number(newY.toFixed(2)),
          posZ: Number(newZ.toFixed(2))
        };
      }
      return s;
    }));
  };

  const cancelCsg = () => {
    workerRef.current?.terminate();
    workerRef.current = null;
    requestIdRef.current += 1;
    setIsProcessing(false);
    setProgressPercent(0);
    setOpType(null);
    setStatusMessage({ tone: 'warning', text: '已取消当前布尔运算。' });
  };

  const handleReset = () => {
    if (resultGeometry) {
      resultGeometry.dispose();
      setResultGeometry(null);
    }
    setResultStats(null);
    setOpType(null);
  };

  // Mount/Unmount WebGL Context & Gizmo Controls
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const ownedMeshes = meshesMapRef.current;
    const ownedHelpers = boxHelpersMapRef.current;

    // Create scene
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xf8fafc);
    sceneRef.current = scene;

    // Camera
    const camera = new THREE.PerspectiveCamera(
      45,
      container.clientWidth / container.clientHeight,
      1,
      1000
    );
    camera.position.set(40, 40, 60);

    // Renderer
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    container.appendChild(renderer.domElement);
    rendererRef.current = renderer;

    // Orbit Controls
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.05;
    controls.maxPolarAngle = Math.PI / 2;
    controlsRef.current = controls;

    // Transform controls (3D Gizmo)
    const tControls = new TransformControls(camera, renderer.domElement);
    scene.add(tControls.getHelper());
    transformControlsRef.current = tControls;

    // Block OrbitControls when dragging gizmo
    tControls.addEventListener('dragging-changed', (event) => {
      const isDragging = Boolean(event.value);
      controls.enabled = !isDragging;
      isTransformingRef.current = isDragging;
      
      // Update values to React state upon finishing drag
      if (!isDragging && tControls.object) {
        const obj = tControls.object;
        const targetId = obj.name; // We mapped mesh.name = config.id
        
        setShapes(prev => prev.map(s => {
          if (s.id === targetId) {
            return {
              ...s,
              posX: Number(obj.position.x.toFixed(2)),
              posY: Number(obj.position.y.toFixed(2)),
              posZ: Number(obj.position.z.toFixed(2)),
              scaleX: Number(Math.max(0.1, s.scaleX * obj.scale.x).toFixed(2)),
              scaleY: Number(Math.max(0.1, s.scaleY * obj.scale.y).toFixed(2)),
              scaleZ: Number(Math.max(0.1, s.scaleZ * obj.scale.z).toFixed(2)),
              rotation: [obj.quaternion.x, obj.quaternion.y, obj.quaternion.z, obj.quaternion.w],
            };
          }
          return s;
        }));
      }
    });

    // Real-time synchronization while dragging
    tControls.addEventListener('change', () => {
      if (tControls.object && isTransformingRef.current) {
        const obj = tControls.object;
        const targetId = obj.name;
        // Keep BoxHelper synchronized during translate dragging
        const helper = boxHelpersMapRef.current.get(targetId);
        if (helper) helper.update();
      }
    });

    // Lights
    const ambientLight = new THREE.AmbientLight(0xffffff, 0.6);
    scene.add(ambientLight);

    const dirLight = new THREE.DirectionalLight(0xffffff, 0.8);
    dirLight.position.set(30, 50, 40);
    dirLight.castShadow = true;
    scene.add(dirLight);

    const dirLight2 = new THREE.DirectionalLight(0xa5b4fc, 0.4);
    dirLight2.position.set(-30, -30, -20);
    scene.add(dirLight2);

    // Floor
    const gridHelper = new THREE.GridHelper(80, 80, 0xcbd5e1, 0xf1f5f9);
    gridHelper.position.y = -10;
    scene.add(gridHelper);

    // Resize Handler
    const handleResize = () => {
      if (!rendererRef.current || !container.clientWidth || !container.clientHeight) return;
      camera.aspect = container.clientWidth / container.clientHeight;
      camera.updateProjectionMatrix();
      rendererRef.current.setSize(container.clientWidth, container.clientHeight);
    };
    const observer = new ResizeObserver(handleResize);
    observer.observe(container);

    // Render loop
    let animId: number;
    const animate = () => {
      animId = requestAnimationFrame(animate);
      if (controlsRef.current) controlsRef.current.update();
      if (rendererRef.current && sceneRef.current) {
        rendererRef.current.render(sceneRef.current, camera);
      }
    };
    animate();

    setSceneReady(true);

    return () => {
      cancelAnimationFrame(animId);
      observer.disconnect();
      
      scene.remove(tControls.getHelper());
      tControls.dispose(); controls.dispose();
      ownedMeshes.forEach(mesh => {
        mesh.geometry.dispose();
        (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).forEach(material => material.dispose());
      });
      ownedMeshes.clear();
      ownedHelpers.forEach(helper => { helper.geometry.dispose(); helper.material.dispose(); });
      ownedHelpers.clear();
      renderer.forceContextLoss(); renderer.dispose();
      renderer.domElement.remove();
      sceneRef.current = null; rendererRef.current = null;
      transformControlsRef.current = null; controlsRef.current = null;
    };
  }, []);

  // Update gizmo mode in transform controls
  useEffect(() => {
    if (transformControlsRef.current) {
      transformControlsRef.current.setMode(gizmoMode);
    }
  }, [gizmoMode]);

  useEffect(() => {
    if (transformControlsRef.current) transformControlsRef.current.enabled = !isProcessing && !isReadingMesh;
  }, [isProcessing, isReadingMesh]);

  // Synchronize 3D meshes in Scene
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;

    // 1. Remove obsolete meshes and helpers
    meshesMapRef.current.forEach((mesh, id) => {
      if (!shapes.some(s => s.id === id) || resultGeometry) {
        scene.remove(mesh);
        mesh.geometry.dispose();
        (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).forEach(material => material.dispose());
        meshesMapRef.current.delete(id);

        const helper = boxHelpersMapRef.current.get(id);
        if (helper) {
          scene.remove(helper);
          helper.geometry.dispose(); helper.material.dispose();
          boxHelpersMapRef.current.delete(id);
        }
      }
    });

    if (resultMeshRef.current) {
      scene.remove(resultMeshRef.current);
      (Array.isArray(resultMeshRef.current.material) ? resultMeshRef.current.material : [resultMeshRef.current.material]).forEach(material => material.dispose());
      resultMeshRef.current = null;
    }

    // 2. Render Result Mesh if computing was executed
    if (resultGeometry) {
      if (transformControlsRef.current) transformControlsRef.current.detach();
      
      let mat: THREE.MeshStandardMaterial;
      if (materialType === 'gold') {
        mat = new THREE.MeshStandardMaterial({
          color: 0xffd700,
          roughness: 0.12,
          metalness: 0.96,
          wireframe: showWireframe,
          side: THREE.DoubleSide
        });
      } else if (materialType === 'silver') {
        mat = new THREE.MeshStandardMaterial({
          color: 0xe5e7eb,
          roughness: 0.15,
          metalness: 0.90,
          wireframe: showWireframe,
          side: THREE.DoubleSide
        });
      } else if (materialType === 'jade') {
        mat = new THREE.MeshStandardMaterial({
          color: 0x34d399,
          roughness: 0.22,
          metalness: 0.05,
          emissive: 0x064e3b,
          emissiveIntensity: 0.12,
          wireframe: showWireframe,
          side: THREE.DoubleSide
        });
      } else if (materialType === 'glass') {
        mat = new THREE.MeshStandardMaterial({
          color: 0xffffff,
          roughness: 0.05,
          metalness: 0.1,
          transparent: true,
          opacity: 0.35,
          wireframe: showWireframe,
          side: THREE.DoubleSide
        });
      } else {
        mat = new THREE.MeshStandardMaterial({
          color: 0xcbd5e1,
          roughness: 0.15,
          metalness: 0.85,
          wireframe: showWireframe,
          side: THREE.DoubleSide
        });
      }

      const mesh = new THREE.Mesh(resultGeometry, mat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      scene.add(mesh);
      resultMeshRef.current = mesh;
      return;
    }

    // 3. Render list hierarchy meshes
    shapes.forEach(shape => {
      let mesh = meshesMapRef.current.get(shape.id);
      
      if (!shape.visible) {
        if (mesh) {
          scene.remove(mesh);
          mesh.geometry.dispose();
          (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).forEach(material => material.dispose());
          meshesMapRef.current.delete(shape.id);
          const helper = boxHelpersMapRef.current.get(shape.id);
          if (helper) {
            scene.remove(helper);
            helper.geometry.dispose(); helper.material.dispose();
            boxHelpersMapRef.current.delete(shape.id);
          }
        }
        return;
      }

      // Rebuild or update mesh
      if (mesh) {
        // Simple parameter updates
        mesh.position.set(shape.posX, shape.posY, shape.posZ);
        mesh.quaternion.fromArray(shape.rotation || [0, 0, 0, 1]);
        mesh.scale.set(1, 1, 1);
        
        // Rebuild geometry to support live scale slider modifications
        mesh.geometry.dispose();
        mesh.geometry = buildGeometry(shape, false);
        
        // Highlight selected mesh with standard color opacity
        const mat = mesh.material as THREE.MeshStandardMaterial;
        mat.wireframe = showWireframe;
        
        if (materialType === 'gold') {
          mat.color.set(shape.color);
          mat.roughness = 0.12;
          mat.metalness = 0.96;
          mat.emissive.setHex(0x000000);
          mat.transparent = true;
          mat.opacity = shape.id === selectedShapeId ? 0.85 : 0.45;
        } else if (materialType === 'silver') {
          mat.color.set(shape.color);
          mat.roughness = 0.15;
          mat.metalness = 0.90;
          mat.emissive.setHex(0x000000);
          mat.transparent = true;
          mat.opacity = shape.id === selectedShapeId ? 0.85 : 0.45;
        } else if (materialType === 'jade') {
          mat.color.set(shape.color);
          mat.roughness = 0.22;
          mat.metalness = 0.05;
          mat.emissive.set(shape.color).multiplyScalar(0.2);
          mat.emissiveIntensity = 0.12;
          mat.transparent = true;
          mat.opacity = shape.id === selectedShapeId ? 0.85 : 0.45;
        } else if (materialType === 'glass') {
          mat.color.set(shape.color);
          mat.roughness = 0.05;
          mat.metalness = 0.1;
          mat.emissive.setHex(0x000000);
          mat.transparent = true;
          mat.opacity = shape.id === selectedShapeId ? 0.35 : 0.15;
        } else {
          mat.color.set(shape.color);
          mat.roughness = 0.4;
          mat.metalness = 0.2;
          mat.emissive.setHex(0x000000);
          mat.transparent = true;
          mat.opacity = shape.id === selectedShapeId ? 0.85 : 0.45;
        }

        // Bounding Box outline highlight
        let helper = boxHelpersMapRef.current.get(shape.id);
        if (shape.id === selectedShapeId) {
          if (!helper) {
            helper = new THREE.BoxHelper(mesh, new THREE.Color(0x3b82f6));
            scene.add(helper);
            boxHelpersMapRef.current.set(shape.id, helper);
          } else {
            helper.update();
          }
        } else if (helper) {
          scene.remove(helper);
          boxHelpersMapRef.current.delete(shape.id);
        }
      } else {
        const geo = buildGeometry(shape, false);
        
        let roughness = 0.4;
        let metalness = 0.2;
        let opacity = shape.id === selectedShapeId ? 0.85 : 0.45;
        const transparent = true;
        let emissiveColor = new THREE.Color(0x000000);
        let emissiveIntensity = 0;
        
        if (materialType === 'gold') {
          roughness = 0.12;
          metalness = 0.96;
        } else if (materialType === 'silver') {
          roughness = 0.15;
          metalness = 0.90;
        } else if (materialType === 'jade') {
          roughness = 0.22;
          metalness = 0.05;
          emissiveColor = new THREE.Color(shape.color).multiplyScalar(0.2);
          emissiveIntensity = 0.12;
        } else if (materialType === 'glass') {
          roughness = 0.05;
          metalness = 0.1;
          opacity = shape.id === selectedShapeId ? 0.35 : 0.15;
        }

        const mat = new THREE.MeshStandardMaterial({
          color: shape.color,
          opacity: opacity,
          transparent: transparent,
          roughness: roughness,
          metalness: metalness,
          emissive: emissiveColor,
          emissiveIntensity: emissiveIntensity,
          wireframe: showWireframe,
          side: THREE.DoubleSide
        });
        mesh = new THREE.Mesh(geo, mat);
        mesh.name = shape.id;
        mesh.quaternion.fromArray(shape.rotation || [0, 0, 0, 1]);
        mesh.position.set(shape.posX, shape.posY, shape.posZ);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        scene.add(mesh);
        meshesMapRef.current.set(shape.id, mesh);

        // Selected highlights
        if (shape.id === selectedShapeId) {
          const helper = new THREE.BoxHelper(mesh, new THREE.Color(0x3b82f6));
          scene.add(helper);
          boxHelpersMapRef.current.set(shape.id, helper);
        }
      }
    });

    // 4. Attach transform controls gizmo to selected active mesh
    const activeMesh = meshesMapRef.current.get(selectedShapeId);
    if (activeMesh && transformControlsRef.current) {
      transformControlsRef.current.attach(activeMesh);
    } else if (transformControlsRef.current) {
      transformControlsRef.current.detach();
    }

  }, [shapes, selectedShapeId, resultGeometry, showWireframe, materialType, buildGeometry, sceneReady]);

  const selectedShape = shapes.find(s => s.id === selectedShapeId);

  // Compute precise mm bounding dimensions
  const getSelectedShapeDimensions = (): { x: number; y: number; z: number } | null => {
    if (!selectedShape) return null;
    const geo = buildGeometry(selectedShape);
    geo.computeBoundingBox();
    const box = geo.boundingBox!;
    const size = new THREE.Vector3();
    box.getSize(size);
    geo.dispose();
    return {
      x: Number(size.x.toFixed(1)),
      y: Number(size.y.toFixed(1)),
      z: Number(size.z.toFixed(1))
    };
  };

  const selectedDim = getSelectedShapeDimensions();
  const visibleToolCount = shapes.filter(shape => shape.id !== baseShapeId && toolShapeIds[shape.id] && shape.visible).length;
  const baseShape = shapes.find(shape => shape.id === baseShapeId);
  const canCalculate = !isProcessing && !isReadingMesh && !!baseShape?.visible && visibleToolCount > 0;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 lg:grid-rows-[auto_minmax(0,1fr)] gap-4 h-auto lg:h-full min-h-[500px]">
      <div className="lg:col-span-3"><WorkflowSteps steps={['选择基准与工具实体', '调整并运算', '检查与导出网格']} active={resultGeometry ? 2 : 1} /></div>
      
      {/* 3D WebGL Canvas */}
      <div className="lg:col-span-2 relative flex min-h-80 min-w-0 flex-col rounded-xl border border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-950 overflow-hidden shadow-inner">
        <div ref={containerRef} className="absolute inset-0" />
        
        {/* Canvas floating gizmo mode controls */}
        {!resultGeometry && selectedShape && (
          <div className="absolute bottom-4 left-4 flex gap-1 bg-white/90 dark:bg-slate-900/90 backdrop-blur-md p-1 rounded-lg border border-slate-200/50 dark:border-slate-800/50 shadow-sm z-10">
            {(['translate', 'rotate', 'scale'] as const).map(mode => (
              <button
                key={mode}
                onClick={() => setGizmoMode(mode)}
                disabled={isProcessing || isReadingMesh}
                aria-pressed={gizmoMode === mode}
                className={`text-[10px] font-bold px-2 py-1.5 rounded transition-all cursor-pointer capitalize ${gizmoMode === mode ? 'bg-primary-500 text-white' : 'text-slate-500 hover:text-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 dark:hover:text-slate-200'}`}
              >
                {mode === 'translate' ? tr('移动') : mode === 'rotate' ? tr('旋转') : tr('缩放')}
              </button>
            ))}
          </div>
        )}

        <div className="absolute top-4 left-4 flex items-center gap-3 bg-white/80 dark:bg-slate-900/80 backdrop-blur-md px-3 py-1.5 rounded-lg border border-slate-200/50 dark:border-slate-800/50 shadow-sm z-10">
          <div className="flex items-center gap-1">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">{tr("样式：")}</span>
            <select aria-label={tr("预览材质")}
              value={materialType}
              onChange={event => setMaterialType(event.target.value as MaterialType)}
              className="min-h-8 text-xs font-bold bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded px-1.5 py-0.5 text-slate-700 dark:text-slate-200 focus:outline-none"
            >
              <option value="default">{tr("默认风格")}</option>
              <option value="gold">{tr("🏆 皇家黄金")}</option>
              <option value="silver">{tr("🥈 抛光白银")}</option>
              <option value="jade">{tr("🍀 温润翡翠")}</option>
              <option value="glass">{tr("💎 高透玻璃")}</option>
            </select>
          </div>
          <div className="h-4 w-px bg-slate-350 dark:bg-slate-700" />
          <button
            onClick={() => setShowWireframe(!showWireframe)}
            aria-pressed={showWireframe}
            className={`flex items-center gap-1 text-xs font-medium px-2 py-1 rounded transition-colors cursor-pointer ${showWireframe ? 'bg-primary-500 text-white' : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'}`}
          >
            <Eye className="w-3.5 h-3.5" />
            <span>{tr("网格线")}</span>
          </button>
        </div>

        {/* Processing Spinner Overlay */}
        {isProcessing && (
          <div className="absolute inset-0 bg-white/60 dark:bg-slate-950/60 backdrop-blur-sm flex items-center justify-center z-20">
            <div className="flex flex-col items-center gap-3 bg-white dark:bg-slate-900 px-6 py-4 rounded-xl border border-slate-200/50 shadow-md w-72">
              <RefreshCw className="w-8 h-8 animate-spin text-primary-600" />
              <span className="text-sm font-semibold text-slate-700 dark:text-slate-300 text-center">
                {tr(progressText || '正在进行三维实体布尔运算...')}
              </span>
              <div className="mt-1 h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-primary-500 transition-all duration-300 ease-out"
                  style={{ width: `${progressPercent}%` }}
                />
              </div>
              <span className="text-[10px] text-slate-400 font-bold">{progressPercent}%</span>
              <button
                type="button"
                onClick={cancelCsg}
                className="rounded-lg border border-slate-200 px-3 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-50"
              >
                {tr("取消")}</button>
            </div>
          </div>
        )}
      </div>

      {/* Control Panel Sidebar */}
      <div className="flex flex-col bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 shadow-sm lg:max-h-[800px] overflow-y-auto">
        {statusMessage && (
          <div className={`mb-4 rounded-xl border p-3 text-xs leading-5 ${
            statusMessage.tone === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : statusMessage.tone === 'info'
                ? 'border-blue-200 bg-blue-50 text-blue-800'
                : 'border-amber-200 bg-amber-50 text-amber-800'
          }`}>
            {tr(statusMessage.text)}
          </div>
        )}
        {!resultGeometry ? (
          <fieldset disabled={isProcessing || isReadingMesh} className="contents">
            {/* Shared mesh quick loader panel */}
            {sharedMesh && (
              <div className="mb-4 rounded-xl border border-primary-100 bg-primary-50/30 p-3 dark:border-primary-900/40 dark:bg-primary-950/10 flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2 text-xs font-semibold text-primary-700 dark:text-primary-400">
                  <span className="truncate">{tr("💡 共享内存可载入网格模型")}</span>
                </div>
                <button
                  type="button"
                  onClick={() => importSharedMesh(sharedMesh)}
                  className="w-full text-[10px] font-bold py-1.5 px-3 rounded-lg bg-primary-600 hover:bg-primary-700 text-white transition-all shadow-sm cursor-pointer truncate"
                  title={tr(sharedMesh.fileName)}
                >
                  {tr("导入：")}{sharedMesh.fileName}
                </button>
              </div>
            )}

            {/* Multi-mesh hierarchy tree outline list */}
            <div className="space-y-3.5 flex-none mb-5">
              <div className="flex justify-between items-center">
                <h4 className="text-xs font-bold text-slate-500 uppercase flex items-center gap-1.5">
                  <Layers className="w-3.5 h-3.5 text-primary-600" />
                  <span>{tr("3D 实体场景大纲树")}</span>
                </h4>
                <div className="flex gap-1">
                  {(['cube', 'sphere', 'cylinder', 'cone'] as const).map(type => (
                    <button
                      key={type}
                      onClick={() => addShape(type)}
                      className="p-1.5 rounded bg-slate-50 hover:bg-slate-100 dark:bg-slate-800 dark:hover:bg-slate-750 text-slate-500 hover:text-slate-700 transition-colors cursor-pointer"
                      title={tr(`添加${type === 'cube' ? '立方体' : type === 'sphere' ? '球体' : type === 'cylinder' ? '圆柱' : '圆锥'}`)}
                    >
                      <Plus className="w-3 h-3" />
                    </button>
                  ))}
                </div>
              </div>

              {/* Hierarchy nodes tree */}
              <div className="space-y-1.5 border border-slate-100 dark:border-slate-800/80 p-2 rounded-lg max-h-[160px] overflow-y-auto">
                {shapes.map(s => {
                  const isSelected = s.id === selectedShapeId;
                  const isBase = s.id === baseShapeId;
                  return (
                    <div
                      key={s.id}
                      onClick={() => setSelectedShapeId(s.id)}
                      tabIndex={0}
                      role="group"
                      aria-label={`${t('选择实体')} ${getShapeName(s)}`}
                      onKeyDown={event => { if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); setSelectedShapeId(s.id); } }}
                      className={`group flex items-center justify-between gap-2 p-1.5 rounded-lg text-xs font-medium cursor-pointer transition-all ${isSelected ? 'bg-primary-50 text-primary-800 ring-1 ring-primary-100/50 dark:bg-primary-950/20 dark:text-primary-400 dark:ring-primary-900/50' : 'text-slate-600 hover:bg-slate-50 dark:text-slate-400 dark:hover:bg-slate-800'}`}
                    >
                      <div className="flex items-center gap-2 min-w-0 flex-1">
                        {/* Checkbox for tooling selecting */}
                        <input
                          type="checkbox"
                          aria-label={`${t('工具实体')} ${getShapeName(s)}`}
                          checked={isBase ? false : !!toolShapeIds[s.id]}
                          disabled={isBase}
                          onChange={(e) => {
                            e.stopPropagation();
                            setToolShapeIds(prev => ({
                              ...prev,
                              [s.id]: e.target.checked
                            }));
                          }}
                          className="w-3.5 h-3.5 rounded border-slate-300 text-primary-600 focus:ring-primary-500 cursor-pointer disabled:cursor-not-allowed"
                          title={tr(isBase ? '基准实体不可勾选' : '勾选作为布尔工具')}
                        />
                        <div
                          className="w-2.5 h-2.5 rounded-full border border-white"
                          style={{ backgroundColor: s.color }}
                        />
                        <input
                          type="text"
                          aria-label={tr("实体名称")}
                          value={getShapeName(s)}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) => renameShape(s.id, e.target.value)}
                          className="bg-transparent border-none outline-none font-semibold text-slate-800 dark:text-slate-200 truncate focus:bg-white dark:focus:bg-slate-900 focus:px-1 rounded w-full"
                        />
                      </div>

                      {/* Icons operations */}
                      <div className="flex items-center gap-1">
                        {/* Base toggle */}
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            setBaseShapeId(s.id);
                            // Deselect from tool list
                            setToolShapeIds(prev => ({ ...prev, [s.id]: false }));
                          }}
                          className={`min-h-7 px-1.5 rounded text-xs font-bold ${isBase ? 'bg-primary-600 text-white' : 'bg-slate-100 text-slate-500 hover:bg-slate-200 dark:bg-slate-800'}`}
                          title={tr("设为布尔基准实体")}
                          aria-pressed={isBase}
                        >
                          {tr("基准")}</button>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleVisibility(s.id);
                          }}
                          aria-label={`${t(s.visible ? '隐藏' : '显示')} ${getShapeName(s)}`}
                          className="p-1.5 rounded text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                        >
                          {s.visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                        </button>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            deleteShape(s.id);
                          }}
                          aria-label={`${t('删除')} ${getShapeName(s)}`}
                          className="p-1.5 rounded text-slate-400 hover:text-red-600"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Boolean Actions panel */}
            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex-none space-y-2">
              <h4 className="text-[10px] font-bold text-slate-500 uppercase mb-1 flex items-center gap-1">
                <Settings className="w-3 h-3 text-slate-400" />
                <span>{tr("选择运算")}</span>
              </h4>
              <p className="text-xs leading-5 text-slate-500">{tr("基准：")}{baseShape ? getShapeName(baseShape) : tr('未选择')}{tr("· 已选工具：")}{visibleToolCount}</p>
              <p className="text-xs leading-5 text-slate-500">{tr("合并连接所有实体；相减从基准挖去工具；相交仅保留重叠部分。")}</p>
              <div className="grid grid-cols-3 gap-2">
                <button
                  onClick={() => executeCsg('union')}
                  disabled={!canCalculate}
                  className="bg-primary-600 hover:bg-primary-700 text-white py-1.5 rounded-lg text-xs font-semibold shadow-sm transition-colors flex flex-col items-center gap-0.5 cursor-pointer"
                >
                  <Layers className="w-3.5 h-3.5" />
                  <span>{tr("合并")}</span>
                </button>
                <button
                  onClick={() => executeCsg('subtract')}
                  disabled={!canCalculate}
                  className="bg-primary-600 hover:bg-primary-700 text-white py-1.5 rounded-lg text-xs font-semibold shadow-sm transition-colors flex flex-col items-center gap-0.5 cursor-pointer"
                  title={tr("从选定的基准实体中相减所有勾选的工具实体")}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{tr("相减")}</span>
                </button>
                <button
                  onClick={() => executeCsg('intersect')}
                  disabled={!canCalculate}
                  className="bg-primary-600 hover:bg-primary-700 text-white py-1.5 rounded-lg text-xs font-semibold shadow-sm transition-colors flex flex-col items-center gap-0.5 cursor-pointer"
                >
                  <HelpCircle className="w-3.5 h-3.5" />
                  <span>{tr("相交")}</span>
                </button>
              </div>
            </div>

            {/* Config Panel for the selected shape */}
            {selectedShape && (
              <details className="workflow-settings mt-4">
                <summary>{tr("实体尺寸、坐标与导入")}</summary>
                <div className="space-y-4 pt-4"><p className="text-xs text-slate-500">{tr("当前实体：")}{getShapeName(selectedShape)}</p>

                {/* Shape selection procedural */}
                <div>
                  <div className="grid grid-cols-4 gap-1">
                    {(['cube', 'sphere', 'cylinder', 'cone'] as const).map(type => (
                      <button
                        key={type}
                        onClick={() => handleParamChange(selectedShape.id, 'type', type)}
                        className={`text-[10px] py-1 font-medium border rounded transition-all capitalize ${selectedShape.type === type ? 'border-primary-500 bg-primary-50/50 text-primary-600 font-semibold' : 'border-slate-200 hover:bg-slate-50 dark:border-slate-700'}`}
                      >
                        {type === 'cube' ? tr('立方体') : type === 'sphere' ? tr('球体') : type === 'cylinder' ? tr('圆柱') : tr('圆锥')}
                      </button>
                    ))}
                  </div>
                  
                  {/* STL Custom upload */}
                  <div className="mt-2">
                    <FileDropzone compact accept=".stl" title={tr("导入自定义 STL 模型")} fileName={selectedShape.type === 'upload' ? selectedShape.uploadedFileName : undefined} disabled={isProcessing} onFiles={files => handleStlUpload(files, selectedShape.id)} />
                  </div>
                </div>

                {/* Real-time Bounding Box dimensions mm measure card */}
                {selectedDim && (
                  <div className="bg-slate-50 dark:bg-slate-800/40 p-3 rounded-lg border border-slate-100 dark:border-slate-800 space-y-1.5 flex-none">
                    <h5 className="text-[10px] font-bold text-slate-500 uppercase flex items-center gap-1">
                      <Ruler className="w-3 h-3 text-slate-400" />
                      <span>{tr("实体包围盒（模型单位）")}</span>
                    </h5>
                    <p className="text-[10px] leading-4 text-slate-500">{tr('STL 不包含单位；尺寸按模型坐标显示，导出前请确认切片软件的单位。')}</p>
                    <div className="grid grid-cols-3 gap-2 text-[11px] text-center">
                      <div className="bg-white dark:bg-slate-900 p-1 rounded border border-slate-100 dark:border-slate-800">
                        <span className="block text-xs text-slate-400 font-semibold">{tr("长度 (X)")}</span>
                        <span className="font-bold text-slate-800 dark:text-slate-200">{selectedDim.x} u</span>
                      </div>
                      <div className="bg-white dark:bg-slate-900 p-1 rounded border border-slate-100 dark:border-slate-800">
                        <span className="block text-xs text-slate-400 font-semibold">{tr("宽度 (Y)")}</span>
                        <span className="font-bold text-slate-800 dark:text-slate-200">{selectedDim.y} u</span>
                      </div>
                      <div className="bg-white dark:bg-slate-900 p-1 rounded border border-slate-100 dark:border-slate-800">
                        <span className="block text-xs text-slate-400 font-semibold">{tr("高度 (Z)")}</span>
                        <span className="font-bold text-slate-800 dark:text-slate-200">{selectedDim.z} u</span>
                      </div>
                    </div>
                  </div>
                )}

                {/* Position parameters */}
                <div className="space-y-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <h4 className="text-[10px] font-bold text-slate-500 uppercase">{tr("空间坐标位移 (位置)")}</h4>
                  <div>
                    <div className="flex justify-between text-[11px] mb-0.5">
                      <span className="font-medium text-slate-500">{tr("位置 X")}</span>
                      <span className="font-bold text-slate-900 dark:text-slate-100">{selectedShape.posX}</span>
                    </div>
                    <input
                      aria-label={tr('位置 X')}
                      type="range" min="-30" max="30" step="0.5"
                      value={selectedShape.posX}
                      onChange={(e) => handleParamChange(selectedShape.id, 'posX', parseFloat(e.target.value))}
                      className="w-full h-1.5 bg-slate-200 rounded-lg appearance-none cursor-pointer dark:bg-slate-700 accent-primary-600"
                    />
                  </div>
                  <div>
                    <div className="flex justify-between text-[11px] mb-0.5">
                      <span className="font-medium text-slate-500">{tr("位置 Y")}</span>
                      <span className="font-bold text-slate-900 dark:text-slate-100">{selectedShape.posY}</span>
                    </div>
                    <input
                      aria-label={tr('位置 Y')}
                      type="range" min="-30" max="30" step="0.5"
                      value={selectedShape.posY}
                      onChange={(e) => handleParamChange(selectedShape.id, 'posY', parseFloat(e.target.value))}
                      className="w-full h-1.5 bg-slate-200 rounded-lg appearance-none cursor-pointer dark:bg-slate-700 accent-primary-600"
                    />
                  </div>
                  <div>
                    <div className="flex justify-between text-[11px] mb-0.5">
                      <span className="font-medium text-slate-500">{tr("位置 Z")}</span>
                      <span className="font-bold text-slate-900 dark:text-slate-100">{selectedShape.posZ}</span>
                    </div>
                    <input
                      aria-label={tr('位置 Z')}
                      type="range" min="-30" max="30" step="0.5"
                      value={selectedShape.posZ}
                      onChange={(e) => handleParamChange(selectedShape.id, 'posZ', parseFloat(e.target.value))}
                      className="w-full h-1.5 bg-slate-200 rounded-lg appearance-none cursor-pointer dark:bg-slate-700 accent-primary-600"
                    />
                  </div>
                </div>

                {/* Quick Alignment Actions */}
                {selectedShape.id !== baseShapeId && (
                  <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                    <div className="flex items-center justify-between">
                      <h4 className="text-[10px] font-bold text-slate-500 uppercase">{tr("快速对齐 (调整至基准实体)")}</h4>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        onClick={() => alignShape('centerAll')}
                        className="text-[10px] py-1 font-medium border border-slate-200 bg-slate-50/50 hover:bg-slate-100/50 rounded-lg transition-all dark:border-slate-700 dark:hover:bg-slate-800 cursor-pointer text-slate-700 dark:text-slate-200 font-semibold"
                        title={tr("完全居中")}
                      >
                        {tr("完全居中对齐")}</button>
                      <button
                        onClick={() => alignShape('top')}
                        className="text-[10px] py-1 font-medium border border-slate-200 bg-slate-50/50 hover:bg-slate-100/50 rounded-lg transition-all dark:border-slate-700 dark:hover:bg-slate-800 cursor-pointer text-slate-700 dark:text-slate-200"
                        title={tr("叠放上方")}
                      >
                        {tr("叠放在正上方")}</button>
                    </div>
                    <div className="grid grid-cols-3 gap-1">
                      <button
                        onClick={() => alignShape('right')}
                        className="min-h-7 text-xs font-medium bg-slate-50 hover:bg-slate-100 rounded text-slate-600 dark:bg-slate-800 dark:text-slate-300 cursor-pointer text-center"
                        title={tr("右贴齐")}
                      >
                        {tr("右侧贴合")}</button>
                      <button
                        onClick={() => alignShape('left')}
                        className="min-h-7 text-xs font-medium bg-slate-50 hover:bg-slate-100 rounded text-slate-600 dark:bg-slate-800 dark:text-slate-300 cursor-pointer text-center"
                        title={tr("左贴齐")}
                      >
                        {tr("左侧贴合")}</button>
                      <button
                        onClick={() => alignShape('bottom')}
                        className="min-h-7 text-xs font-medium bg-slate-50 hover:bg-slate-100 rounded text-slate-600 dark:bg-slate-800 dark:text-slate-300 cursor-pointer text-center"
                        title={tr("底贴齐")}
                      >
                        {tr("底部贴合")}</button>
                    </div>
                  </div>
                )}

                {/* Scale parameters */}
                <div className="space-y-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <h4 className="text-[10px] font-bold text-slate-500 uppercase">{tr("网格比例缩放 (尺寸)")}</h4>
                  <div>
                    <div className="flex justify-between text-[11px] mb-0.5">
                      <span className="font-medium text-slate-500">{tr("缩放 X")}</span>
                      <span className="font-bold text-slate-900 dark:text-slate-100">{selectedShape.scaleX}</span>
                    </div>
                    <input
                      aria-label={tr('缩放 X')}
                      type="range" min="1" max="30" step="0.5"
                      value={selectedShape.scaleX}
                      onChange={(e) => handleParamChange(selectedShape.id, 'scaleX', parseFloat(e.target.value))}
                      className="w-full h-1.5 bg-slate-200 rounded-lg appearance-none cursor-pointer dark:bg-slate-700 accent-primary-600"
                    />
                  </div>
                  <div>
                    <div className="flex justify-between text-[11px] mb-0.5">
                      <span className="font-medium text-slate-500">{tr("缩放 Y")}</span>
                      <span className="font-bold text-slate-900 dark:text-slate-100">{selectedShape.scaleY}</span>
                    </div>
                    <input
                      aria-label={tr('缩放 Y')}
                      type="range" min="1" max="30" step="0.5"
                      value={selectedShape.scaleY}
                      onChange={(e) => handleParamChange(selectedShape.id, 'scaleY', parseFloat(e.target.value))}
                      className="w-full h-1.5 bg-slate-200 rounded-lg appearance-none cursor-pointer dark:bg-slate-700 accent-primary-600"
                    />
                  </div>
                  <div>
                    <div className="flex justify-between text-[11px] mb-0.5">
                      <span className="font-medium text-slate-500">{tr("缩放 Z")}</span>
                      <span className="font-bold text-slate-900 dark:text-slate-100">{selectedShape.scaleZ}</span>
                    </div>
                    <input
                      aria-label={tr('缩放 Z')}
                      type="range" min="1" max="30" step="0.5"
                      value={selectedShape.scaleZ}
                      onChange={(e) => handleParamChange(selectedShape.id, 'scaleZ', parseFloat(e.target.value))}
                      className="w-full h-1.5 bg-slate-200 rounded-lg appearance-none cursor-pointer dark:bg-slate-700 accent-primary-600"
                    />
                  </div>
                </div>
                </div>
              </details>
            )}

          </fieldset>
        ) : (
          /* Result Export View */
          <div className="flex flex-col h-full justify-between gap-6">
            <div className="space-y-5">
              <div className="bg-emerald-50 border border-emerald-200 dark:bg-emerald-950/20 dark:border-emerald-900/50 p-4 rounded-xl">
                <h4 className="text-sm font-semibold text-emerald-800 dark:text-emerald-400 flex items-center gap-2">
                  <span className="w-2 h-2 bg-emerald-500 rounded-full" />{tr(resultStats?.triangles ? '批量布尔运算成功！' : '运算结果为空')}</h4>
                <p className="text-xs text-emerald-600 dark:text-emerald-500 mt-1">
                  {tr(resultStats?.triangles ? '网格实体已在本地融合成型；这是实验级浏览器布尔结果，导出后请继续用修复工具或切片软件复核。' : '请返回场景检查交集、减法顺序与形状位置，再重新计算。')}</p>
              </div>

              {/* Bounding Box Stats */}
              <div className="bg-slate-50 dark:bg-slate-800/40 p-4 rounded-xl border border-slate-100 dark:border-slate-800 space-y-2.5">
                <h5 className="text-xs font-bold text-slate-500 uppercase">{tr("新合成网格拓扑")}</h5>
                <div className="flex justify-between text-xs">
                  <span className="text-slate-500">{tr("总顶点数 (Vertices)")}</span>
                  <span className="font-semibold text-slate-800 dark:text-slate-200">{resultStats?.vertices}</span>
                </div>
                <div className="flex justify-between text-xs">
                  <span className="text-slate-500">{tr("三角面数 (Triangles)")}</span>
                  <span className="font-semibold text-slate-800 dark:text-slate-200">{resultStats?.triangles}</span>
                </div>
                <div className="flex justify-between text-xs">
                  <span className="text-slate-500">{tr("制造可信度")}</span>
                  <span className="font-semibold text-amber-600">{tr("需导出复检")}</span>
                </div>
              </div>
            </div>

            {/* Actions */}
            <div className="space-y-2 pt-6">
              <button
                onClick={downloadStl}
                disabled={!resultStats?.triangles}
                className="w-full bg-primary-600 hover:bg-primary-700 text-white font-semibold py-2.5 rounded-xl text-xs flex items-center justify-center gap-2 shadow-sm transition-all cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>{tr("导出 3D STL 文件 (二进制)")}</span>
              </button>
              <button
                onClick={handleReset}
                className="w-full bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold py-2.5 rounded-xl text-xs flex items-center justify-center gap-2 transition-all dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>{tr("返回场景树大纲继续设计")}</span>
              </button>
            </div>
          </div>
        )}
      </div>

    </div>
  );
};
