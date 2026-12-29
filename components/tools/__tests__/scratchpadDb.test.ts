import { IDBFactory, IDBObjectStore } from 'fake-indexeddb';
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
const item = (id: string, name = id) => ({ id, name, size: 5, type: 'text', content: 'value', timestamp: 1 });
const legacyKey = 'devtoolbox-scratchpad-storage';
beforeEach(() => {
  vi.resetModules();
  vi.stubGlobal('indexedDB', new IDBFactory());
  const saved = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, value: string) => saved.set(key, value),
    removeItem: (key: string) => saved.delete(key),
  });
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
describe('scratchpad durable transactions', () => {
  it('round-trips binary content and reports missing content after deletion', async () => {
    const db = await import('../shared/scratchpadDb');
    const buffer = new Uint8Array([1,2,3]).buffer;
    await db.saveEntity({ ...item('binary'), content: '', isBinary: true }, buffer);
    expect(new Uint8Array(await db.getEntity('binary') as ArrayBuffer)).toEqual(new Uint8Array([1,2,3]));
    expect(await db.listItems()).toHaveLength(1);
    await db.deleteEntity('binary');
    expect(await db.listItems()).toEqual([]);
    await expect(db.getEntity('binary')).rejects.toThrow('missing');
  });
  it('rejects a transaction aborted after the write request succeeds', async () => {
    const put = IDBObjectStore.prototype.put;
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function(this: IDBObjectStore, ...args) {
      const request = put.apply(this, args);
      request.addEventListener('success', () => this.transaction.abort());
      return request;
    });
    const db = await import('../shared/scratchpadDb');
    await expect(db.saveEntity(item('aborted'), 'value')).rejects.toThrow('aborted');
    await expect(db.getEntity('aborted')).rejects.toThrow('missing');
    expect(await db.listItems()).toHaveLength(0);
  });
  it('migrates v1 fallback texts and orphan bodies, and removes sensitive v1 entries', async () => {
    localStorage.setItem(legacyKey, JSON.stringify({
      version: 1, state: { items: [
        item('fallback'), { ...item('secret'), sensitive: true }, { ...item('missing'), content: '', isBinary: true },
      ] },
    }));
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.open('devtoolbox-scratchpad-db', 1);
      request.onupgradeneeded = () => {
        const entries = request.result.createObjectStore('entries');
        entries.put('session-secret', 'secret');
        entries.put('recover this', 'orphan');
      };
      request.onsuccess = () => { request.result.close(); resolve(); };
      request.onerror = () => reject(request.error);
    });

    const db = await import('../shared/scratchpadDb');
    const items = await db.listItems();
    expect(items.map(entry => entry.id)).toEqual(['fallback', 'missing', 'orphan']);
    expect(items.find(entry => entry.id === 'orphan')).toMatchObject({ originAction: 'recovered', content: '' });
    expect(await db.getEntity('orphan')).toBe('recover this');
    expect(await db.getEntity('fallback')).toBe('value');
    for (const id of ['secret', 'missing']) await expect(db.getEntity(id)).rejects.toThrow('missing');
    expect(localStorage.getItem(legacyKey)).toBeNull();
  });
  it('retains the legacy directory when an upgrade is aborted', async () => {
    const legacy = JSON.stringify({ version: 1, state: { items: [item('old')] } });
    localStorage.setItem(legacyKey, legacy);
    const put = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementationOnce(() => { throw new Error('failed upgrade'); });
    const db = await import('../shared/scratchpadDb');
    await expect(db.listItems()).rejects.toThrow('failed upgrade');
    expect(localStorage.getItem(legacyKey)).toEqual(legacy);
    put.mockRestore();
    expect(await db.listItems()).toEqual([item('old')]);
  });
  it('serializes name allocation and never revives a deleted entry on a stale edit', async () => {
    const db = await import('../shared/scratchpadDb');
    await Promise.all(['a', 'b'].map(id => db.saveEntity(item(id, 'data.txt'), 'value')));
    expect((await db.listItems()).map(entry => entry.name)).toEqual(['data.txt', 'data (2).txt']);
    await db.deleteEntity('a');
    await db.updateEntity('a', { name: 'obsolete' });
    expect((await db.listItems()).map(entry => entry.id)).toEqual(['b']);
    await db.clearEntities();
    expect(await db.listItems()).toEqual([]);
    await expect(db.getEntity('b')).rejects.toThrow('missing');
  });
});
