window.PIXIE_SESSION = (() => {
  const databaseName = 'pixie-session';
  const storeName = 'tabs';
  const tabKey = 'pixie.sessionTab';

  function openDatabase() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(databaseName, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(storeName);
      request.onsuccess = () => {
        const database = request.result;
        database.onversionchange = () => database.close();
        resolve(database);
      };
      request.onerror = () => reject(request.error);
    });
  }

  function create() {
    if (!window.indexedDB) return null;
    let key;
    try {
      key = sessionStorage.getItem(tabKey);
      if (!key) {
        key = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
        sessionStorage.setItem(tabKey, key);
      }
    } catch {
      key = 'current';
    }
    const database = openDatabase();
    function read(db, itemKey) {
      return new Promise((resolve, reject) => {
        const request = db.transaction(storeName, 'readonly').objectStore(storeName).get(itemKey);
        request.onsuccess = () => resolve(request.result || null);
        request.onerror = () => reject(request.error);
      });
    }
    async function load() {
      const db = await database;
      const current = await read(db, key);
      if (current) return current;
      const latest = await read(db, 'latest');
      if (latest?.tabKey) {
        const previous = await read(db, latest.tabKey);
        if (previous) return previous;
      }
      // Records saved before the latest pointer was added still need to be recoverable.
      return new Promise((resolve, reject) => {
        const request = db.transaction(storeName, 'readonly').objectStore(storeName).openCursor();
        let newest = null, newestTime = -1;
        request.onsuccess = () => {
          const cursor = request.result;
          if (!cursor) { resolve(newest); return; }
          if (cursor.value?.version === 1) {
            const time = cursor.value.savedAt || Number.parseInt(cursor.key, 10) || 0;
            if (time > newestTime) { newest = cursor.value; newestTime = time; }
          }
          cursor.continue();
        };
        request.onerror = () => reject(request.error);
      });
    }
    async function save(value) {
      const db = await database;
      value.savedAt = Date.now();
      return new Promise((resolve, reject) => {
        const transaction = db.transaction(storeName, 'readwrite');
        const store = transaction.objectStore(storeName);
        store.put(value, key);
        store.put({ tabKey: key, savedAt: value.savedAt }, 'latest');
        transaction.oncomplete = resolve;
        transaction.onerror = () => reject(transaction.error);
        transaction.onabort = () => reject(transaction.error);
      });
    }
    return { load, save };
  }
  return { create };
})();
