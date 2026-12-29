import { createVersionedScratchpadName } from './scratchpadNames';
import type { ScratchpadItem, ScratchpadPayload } from './scratchpadStore';

const DB_NAME = 'devtoolbox-scratchpad-db';
const BODIES = 'entries';
const ITEMS = 'items';
const LEGACY = 'devtoolbox-scratchpad-storage';
type Content = ScratchpadPayload['content'];

// v1 kept the directory in a shared localStorage value. Import it in the upgrade
// transaction, including small texts previously saved while IndexedDB was down.
function migrate(tx: IDBTransaction, raw: string | null) {
  const entries = tx.objectStore(BODIES);
  const items = tx.objectStore(ITEMS);
  const legacy: ScratchpadItem[] = raw ? JSON.parse(raw).state.items : [];
  const known = new Set<string>();
  for (const item of legacy) {
    if (known.has(item.id)) continue;
    known.add(item.id);
    if (item.sensitive) {
      entries.delete(item.id);
      continue;
    }
    items.put(item);
    if (!item.isBinary && !item.isLarge) entries.put(item.content, item.id);
  }

  // A v1 tab could overwrite the index while a different tab's body survived.
  // Do not enumerate file contents for records whose metadata is already intact.
  const keys = entries.openKeyCursor();
  keys.onsuccess = () => {
    const cursor = keys.result;
    if (!cursor) return;
    const id = String(cursor.primaryKey);
    if (!known.has(id)) {
      const read = entries.get(id);
      read.onsuccess = () => {
        const content: Content = read.result;
        const binary = typeof content !== 'string';
        const size = content instanceof ArrayBuffer ? content.byteLength : new Blob([content]).size;
        items.put({
          id, name: 'Recovered-' + id + (binary ? '.bin' : '.txt'), type: binary ? 'binary' : 'text',
          content: '', size, timestamp: 0, isBinary: binary, isLarge: !binary, originAction: 'recovered',
        } satisfies ScratchpadItem);
      };
    }
    cursor.continue();
  };
}

let opening: Promise<IDBDatabase> | undefined;
const openDb = (): Promise<IDBDatabase> => {
  if (opening) return opening;
  opening = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 2);
    let legacy: string | null = null;
    let blocked = false;
    request.onerror = () => reject(request.error || new Error('Cannot open scratchpad'));
    request.onblocked = () => {
      blocked = true;
      reject(new Error('Close other toolbox tabs to update storage'));
    };
    request.onupgradeneeded = event => {
      const db = request.result;
      const tx = request.transaction!;
      if (blocked) { tx.abort(); return; }
      if (!db.objectStoreNames.contains(BODIES)) db.createObjectStore(BODIES);
      db.createObjectStore(ITEMS, { keyPath: 'id' });
      try {
        legacy = localStorage.getItem(LEGACY);
      } catch {
        // If the v1 index cannot be read, leave the original database intact.
        if (event.oldVersion) { tx.abort(); return; }
      }
      try { migrate(tx, legacy); }
      catch (error) { tx.abort(); reject(error); }
    };
    request.onsuccess = () => {
      const db = request.result;
      if (blocked) { db.close(); return; }
      db.onversionchange = () => { db.close(); opening = undefined; };
      db.onclose = () => { opening = undefined; };
      // Remove the old directory only after commit and only if unchanged.
      try {
        if (legacy && localStorage.getItem(LEGACY) === legacy) localStorage.removeItem(LEGACY);
      } catch { /* the committed IndexedDB directory is authoritative */ }
      resolve(db);
    };
  }).catch(error => { opening = undefined; throw error; });
  return opening;
};

async function transaction<T>(stores: string[], mode: IDBTransactionMode, run: (tx: IDBTransaction, done: (value: T) => void) => void): Promise<T> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(stores, mode);
    let value: T;
    tx.oncomplete = () => resolve(value);
    tx.onabort = () => reject(tx.error || new Error('Scratchpad transaction aborted'));
    try { run(tx, result => { value = result; }); }
    catch (error) { tx.abort(); reject(error); }
  });
}

export function listItems(): Promise<ScratchpadItem[]> {
  return transaction([ITEMS], 'readonly', (tx, done) => {
    const request = tx.objectStore(ITEMS).getAll();
    request.onsuccess = () => done(request.result);
  });
}

export function saveEntity(item: ScratchpadItem, content: Content): Promise<void> {
  const { id } = item;
  if (item.sensitive) throw new Error('Session-only records cannot be persisted');
  return transaction([BODIES, ITEMS], 'readwrite', tx => {
    tx.objectStore(BODIES).put(content, id);
    const store = tx.objectStore(ITEMS);
    const all = store.getAll();
    all.onsuccess = () => {
      const names = new Set<string>(all.result.filter(entry => entry.id !== id).map(entry => entry.name));
      store.put({ ...item, name: createVersionedScratchpadName(item.name, names) });
    };
  });
}

export function updateEntity(id: string, changes: Partial<ScratchpadItem>): Promise<void> {
  return transaction([ITEMS], 'readwrite', tx => {
    const store = tx.objectStore(ITEMS);
    const request = store.get(id);
    request.onsuccess = () => {
      // A stale rename after a concurrent deletion cannot recreate the record.
      if (request.result) store.put({ ...request.result, ...changes, id });
    };
  });
}

export function deleteEntity(id: string): Promise<void> {
  return transaction([BODIES, ITEMS], 'readwrite', tx => {
    tx.objectStore(BODIES).delete(id);
    tx.objectStore(ITEMS).delete(id);
  });
}

export function clearEntities(): Promise<void> {
  return transaction([BODIES, ITEMS], 'readwrite', tx => {
    tx.objectStore(BODIES).clear();
    tx.objectStore(ITEMS).clear();
  });
}

export async function getEntity(id: string): Promise<Content> {
  const content = await transaction<Content | undefined>([BODIES], 'readonly', (tx, done) => {
    const request = tx.objectStore(BODIES).get(id);
    request.onsuccess = () => done(request.result);
  });
  if (content === undefined) throw new Error('Scratchpad content is missing: ' + id);
  return content;
}
