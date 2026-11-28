"use client";

import { memoryStore, type KeyValueStore } from "@ecommerce/api-client";

// Guardado do app do vendedor no aparelho (IndexedDB: aguenta a lista de produtos com fotos, diferente do
// localStorage). Sem IndexedDB (navegação privada antiga), cai pra memória: o app funciona, só não guarda entre aberturas.
const DB_NAME = "fullcommerce-vendedor";
const STORE = "kv";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export function indexedDbStore(): KeyValueStore {
  if (typeof indexedDB === "undefined") return memoryStore();
  const dbPromise = openDb();
  const run = <T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T> =>
    dbPromise.then(
      (db) =>
        new Promise<T>((resolve, reject) => {
          const req = fn(db.transaction(STORE, mode).objectStore(STORE));
          req.onsuccess = () => resolve(req.result as T);
          req.onerror = () => reject(req.error);
        }),
    );
  return {
    get: <T,>(key: string) => run<T | undefined>("readonly", (s) => s.get(key)),
    set: (key, value) => run<void>("readwrite", (s) => s.put(value, key)).then(() => undefined),
    del: (key) => run<void>("readwrite", (s) => s.delete(key)).then(() => undefined),
  };
}
