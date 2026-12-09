/// <reference lib="dom" />
/**
 * Where a browser keeps its DPoP key pair. IndexedDB stores the `CryptoKey`
 * objects themselves, so a non-extractable private key survives reloads without
 * its bytes ever being readable. Cookies and `localStorage` hold only text.
 */
const DATABASE = 'zero-trust-guard';
const STORE = 'dpop-keys';

export interface StoredKeyPair {
  readonly privateKey: CryptoKey;
  readonly publicKey: CryptoKey;
}

const done = <T>(request: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = (event) => {
      event.preventDefault();
      reject(request.error);
    };
  });

export async function openKeyStore() {
  if (typeof indexedDB === 'undefined') {
    throw new Error('DpopClient.persistent needs IndexedDB (a browser). Elsewhere use DpopClient.create or fromKeyPair.');
  }
  const request = indexedDB.open(DATABASE, 1);
  request.onupgradeneeded = () => request.result.createObjectStore(STORE);
  const db = await done(request);
  const store = (mode: IDBTransactionMode) => db.transaction(STORE, mode).objectStore(STORE);
  const get = (key: string): Promise<StoredKeyPair | undefined> => done(store('readonly').get(key));

  return {
    get,
    /** Saves the pair unless one is already there, and returns the one that stays. */
    async addIfAbsent(key: string, pair: StoredKeyPair): Promise<StoredKeyPair> {
      try {
        await done(store('readwrite').add({ privateKey: pair.privateKey, publicKey: pair.publicKey }, key));
        return pair;
      } catch (error) {
        const existing = await get(key);
        if (existing) return existing;
        throw error;
      }
    },
    async delete(key: string): Promise<void> {
      await done(store('readwrite').delete(key));
    },
    close: (): void => db.close(),
  };
}
