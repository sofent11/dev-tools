import type { Page } from '@playwright/test';

export const readPersisted = (page: Page) => page.evaluate(async () => {
  const name = 'devtoolbox-scratchpad-db';
  const local = Object.entries(localStorage);
  if (!(await indexedDB.databases()).some(db => db.name === name)) return JSON.stringify(local);
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(name);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  try {
    const records = await Promise.all(Array.from(db.objectStoreNames, store => new Promise<unknown[]>((resolve, reject) => {
      const request = db.transaction(store).objectStore(store).getAll();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    })));
    return JSON.stringify({ local, records });
  } finally { db.close(); }
});
