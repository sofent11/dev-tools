import { create } from 'zustand';
import { createVersionedScratchpadName } from './scratchpadNames';
import { saveEntity, deleteEntity, getEntity, clearEntities, listItems, updateEntity } from './scratchpadDb';
import { notifyToast } from './notifyToast';

export type ScratchpadStorageStatus = 'ok' | 'degraded' | 'error';

export interface ScratchpadItem {
  id: string;
  name: string;
  content: string;
  type: string;
  timestamp: number;
  size: number;
  mime?: string;
  mimeType?: string;
  sourceTool?: string;
  sensitive?: boolean;
  originAction?: string;
  isLarge?: boolean;
  isBinary?: boolean;
  thumbnail?: string;
  fallback?: boolean;
}

export interface ScratchpadPayload {
  id?: string;
  name: string;
  content: string | Blob | ArrayBuffer;
  type?: string;
  mime?: string;
  mimeType?: string;
  sourceTool?: string;
  sensitive?: boolean;
  originAction?: string;
  timestamp?: number;
}

interface ScratchpadState {
  items: ScratchpadItem[];
  storageStatus: ScratchpadStorageStatus;
  lastStorageError?: string;
  addItem: (nameOrPayload: string | ScratchpadPayload, content?: string | Blob | ArrayBuffer, type?: string, mimeType?: string) => void;
  addItemAsync: (nameOrPayload: string | ScratchpadPayload, content?: string | Blob | ArrayBuffer, type?: string, mimeType?: string) => Promise<string>;
  reload: () => Promise<void>;
  estimateQuota: () => Promise<StorageEstimate | null>;
  updateItem: (id: string, updates: Partial<Pick<ScratchpadItem, 'name' | 'type' | 'mime' | 'mimeType' | 'sourceTool' | 'originAction'>>) => void;
  removeItem: (id: string) => void;
  clearAll: () => void;
}

declare global {
  interface Window {
    __devToolboxScratchpadBridge?: EventListener;
  }
}

const sessionContent = new Map<string, string | Blob | ArrayBuffer>();

const createScratchpadItemId = () => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
};

const toPayload = (
  nameOrPayload: string | ScratchpadPayload,
  content: string | Blob | ArrayBuffer = '',
  type = 'text',
  mimeType?: string,
): ScratchpadPayload =>
  typeof nameOrPayload === 'string'
    ? { name: nameOrPayload, content, type, mimeType }
    : nameOrPayload;

const getContentSize = (content: string | Blob | ArrayBuffer) => {
  if (content instanceof Blob) return content.size;
  if (content instanceof ArrayBuffer) return content.byteLength;
  return new Blob([content]).size;
};

const generateImageThumbnail = (content: string | Blob): Promise<string | undefined> => {
  return new Promise((resolve) => {
    if (typeof window === 'undefined') {
      resolve(undefined);
      return;
    }
    const img = new Image();
    let objectUrlToCleanup: string | null = null;

    img.onload = () => {
      const canvas = document.createElement('canvas');
      const maxDim = 120;
      let w = img.width;
      let h = img.height;
      if (w > maxDim || h > maxDim) {
        if (w > h) {
          h = Math.round((h * maxDim) / w);
          w = maxDim;
        } else {
          w = Math.round((w * maxDim) / h);
          h = maxDim;
        }
      }
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(img, 0, 0, w, h);
        try {
          resolve(canvas.toDataURL('image/jpeg', 0.7));
        } catch {
          resolve(undefined);
        }
      } else {
        resolve(undefined);
      }
      if (objectUrlToCleanup) URL.revokeObjectURL(objectUrlToCleanup);
    };

    img.onerror = () => {
      resolve(undefined);
      if (objectUrlToCleanup) URL.revokeObjectURL(objectUrlToCleanup);
    };

    if (content instanceof Blob) {
      objectUrlToCleanup = URL.createObjectURL(content);
      img.src = objectUrlToCleanup;
    } else if (content.startsWith('data:image/') || content.startsWith('http')) {
      img.src = content;
    } else {
      resolve(undefined);
    }
  });
};

export const getScratchpadItemContent = async (item: ScratchpadItem): Promise<string | Blob | ArrayBuffer> => {
  if (item.sensitive) {
    if (!sessionContent.has(item.id)) throw new Error('Sensitive session content is no longer available');
    return sessionContent.get(item.id)!;
  }
  if (!item.isLarge && !item.isBinary) return item.content;
  return getEntity(item.id);
};

const fallbackPrefix = 'devtoolbox-scratchpad-fallback:';
const readFallback = (): ScratchpadItem[] => {
  const items: ScratchpadItem[] = [];
  try {
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith(fallbackPrefix)) continue;
      const item: ScratchpadItem = JSON.parse(localStorage.getItem(key) || 'null');
      if (item?.fallback && !item.sensitive && key === fallbackPrefix + item.id) items.push(item);
    }
  } catch { /* IndexedDB can still be available when localStorage is disabled. */ }
  return items;
};

let revision = 0;
let channel: BroadcastChannel | undefined;

export const useScratchpadStore = create<ScratchpadState>((set, get) => ({
  items: [],
  storageStatus: 'ok',

  reload: async () => {
    const request = ++revision;
    let records: ScratchpadItem[];
    let failure: string | undefined;
    try { records = await listItems(); }
    catch (error) {
      failure = (error as Error).message;
      records = get().items.filter(item => !item.sensitive && !item.fallback);
    }
    if (request !== revision) return;
    const fallback = readFallback();
    const session = get().items.filter(item => item.sensitive);
    set({
      items: [...session, ...fallback, ...records].sort((a, b) => b.timestamp - a.timestamp),
      storageStatus: failure || fallback.length ? 'degraded' : 'ok',
      lastStorageError: failure,
    });
  },

  addItem: (nameOrPayload, content = '', type = 'text', mimeType) => {
    get().addItemAsync(nameOrPayload, content, type, mimeType).catch((err) => {
      console.error('Background scratchpad stashing failed:', err);
      notifyToast({
        title: '暂存箱保存失败',
        description: err instanceof Error ? err.message : '浏览器本地存储不可用，请下载文件或清理空间后重试。',
        tone: 'error',
      });
    });
  },

  addItemAsync: async (nameOrPayload, content = '', type = 'text', mimeType) => {
    const payload = toPayload(nameOrPayload, content, type, mimeType);
    const id = payload.id && !get().items.some(item => item.id === payload.id) ? payload.id : createScratchpadItemId();
    const timestamp = payload.timestamp || Date.now();
    const itemType = payload.type || 'text';
    const resolvedMime = payload.mime || payload.mimeType;
    const size = getContentSize(payload.content);
    const isBinary = payload.content instanceof Blob || payload.content instanceof ArrayBuffer;
    const isLarge = typeof payload.content === 'string' && size >= 100000;
    let preview = '';
    let thumbnail: string | undefined;
    let nextMime = resolvedMime;

    if (typeof payload.content === 'string') {
      preview = isLarge ? '' : payload.content;
      if (!payload.sensitive && (itemType === 'image' || payload.content.startsWith('data:image/'))) {
        thumbnail = await generateImageThumbnail(payload.content);
        if (!nextMime && payload.content.startsWith('data:')) {
          nextMime = payload.content.match(/^data:([^;]+);/)?.[1];
        }
      }
    } else if (payload.content instanceof Blob) {
      nextMime = nextMime || payload.content.type;
      if (!payload.sensitive && payload.content.type.startsWith('image/')) {
        thumbnail = await generateImageThumbnail(payload.content);
      }
    }

    const item: ScratchpadItem = {
      id, name: createVersionedScratchpadName(payload.name, new Set(get().items.map(entry => entry.name))),
      content: payload.sensitive ? '' : preview, type: itemType, timestamp, size,
      mime: nextMime, mimeType: nextMime, sourceTool: payload.sourceTool, sensitive: payload.sensitive,
      originAction: payload.originAction, isLarge, isBinary, thumbnail,
    };
    if (payload.sensitive) {
      sessionContent.set(id, payload.content);
      set(state => ({ items: [item, ...state.items] }));
      return id;
    }
    try {
      await saveEntity(item, payload.content);
    } catch (error) {
      const message = (error as Error).message;
      if (isBinary || isLarge) {
        set({ storageStatus: 'error', lastStorageError: message });
        throw new Error('暂存箱存储失败：' + message);
      }
      // One key per fallback item avoids sharing a read-modify-write list.
      item.fallback = true;
      try { localStorage.setItem(fallbackPrefix + id, JSON.stringify(item)); }
      catch (storageError) {
        set({ storageStatus: 'error', lastStorageError: (storageError as Error).message });
        throw storageError;
      }
      set(state => ({ items: [item, ...state.items], storageStatus: 'degraded', lastStorageError: message }));
      return id;
    }
    channel?.postMessage('changed');
    await get().reload();
    return id;
  },

  estimateQuota: async () => {
    if (typeof navigator === 'undefined' || !navigator.storage?.estimate) return null;
    try {
      return await navigator.storage.estimate();
    } catch (err) {
      const message = err instanceof Error ? err.message : '无法读取浏览器存储配额';
      set({ storageStatus: 'degraded', lastStorageError: message });
      return null;
    }
  },

  updateItem: async (id, changes) => {
    const item = get().items.find(entry => entry.id === id);
    if (!item) return;
    try {
      if (item.sensitive) {
        set(state => ({ items: state.items.map(entry => entry.id === id ? { ...entry, ...changes } : entry) }));
        return;
      }
      if (item.fallback) {
        const key = fallbackPrefix + id;
        const raw = localStorage.getItem(key);
        if (raw) localStorage.setItem(key, JSON.stringify({ ...JSON.parse(raw), ...changes }));
      } else {
        await updateEntity(id, changes);
        channel?.postMessage('changed');
      }
      await get().reload();
    } catch (error) {
      notifyToast({ title: '暂存箱更新失败', description: (error as Error).message, tone: 'error' });
    }
  },

  removeItem: async id => {
    const item = get().items.find(entry => entry.id === id);
    if (!item) return;
    try {
      if (item.sensitive) {
        sessionContent.delete(id);
        set(state => ({ items: state.items.filter(entry => entry.id !== id) }));
        return;
      }
      if (item.fallback) localStorage.removeItem(fallbackPrefix + id);
      else {
        await deleteEntity(id);
        channel?.postMessage('changed');
      }
      await get().reload();
    } catch (error) {
      notifyToast({ title: '暂存箱删除失败', description: (error as Error).message, tone: 'error' });
    }
  },

  clearAll: async () => {
    sessionContent.clear();
    set(state => ({ items: state.items.filter(item => !item.sensitive) }));
    try {
      for (const item of readFallback()) localStorage.removeItem(fallbackPrefix + item.id);
      await clearEntities();
      channel?.postMessage('changed');
    } catch (error) {
      notifyToast({ title: '暂存箱清空失败', description: (error as Error).message, tone: 'error' });
    } finally { await get().reload(); }
  },
}));

if (typeof window !== 'undefined') {
  const reload = () => { void useScratchpadStore.getState().reload(); };
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key.startsWith(fallbackPrefix)) reload();
  };
  if (window.BroadcastChannel) {
    try {
      channel = new window.BroadcastChannel('devtoolbox-scratchpad');
      channel.onmessage = reload;
    } catch { /* Focus and pageshow still refresh tabs with restricted storage. */ }
  }
  window.addEventListener('storage', onStorage);
  window.addEventListener('focus', reload);
  window.addEventListener('pageshow', reload);
  reload();

  if (window.__devToolboxScratchpadBridge) {
    window.removeEventListener('add-scratchpad-item', window.__devToolboxScratchpadBridge);
  }

  const scratchpadBridge = ((event: CustomEvent<ScratchpadPayload>) => {
    if (event.detail && event.detail.name && event.detail.content !== undefined) {
      useScratchpadStore.getState().addItem(event.detail);
    }
  }) as EventListener;

  window.__devToolboxScratchpadBridge = scratchpadBridge;
  window.addEventListener('add-scratchpad-item', scratchpadBridge);

  if (import.meta.hot) {
    import.meta.hot.dispose(() => {
      channel?.close();
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('focus', reload);
      window.removeEventListener('pageshow', reload);
      window.removeEventListener('add-scratchpad-item', scratchpadBridge);
      if (window.__devToolboxScratchpadBridge === scratchpadBridge) {
        delete window.__devToolboxScratchpadBridge;
      }
    });
  }
}
