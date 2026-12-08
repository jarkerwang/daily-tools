const database = new Promise((resolve, reject) => {
  const open = indexedDB.open('daily-tools', 1);
  open.onupgradeneeded = () => {
    open.result.createObjectStore('due', {keyPath: 'id'});
    open.result.createObjectStore('archive', {keyPath: 'id'});
  };
  open.onsuccess = () => resolve(open.result);
  open.onerror = () => reject(open.error);
});

async function transaction(name, mode, operation) {
  const db = await database;
  return new Promise((resolve, reject) => {
    const work = db.transaction(name, mode);
    const request = operation(work.objectStore(name));
    work.oncomplete = () => resolve(request?.result);
    work.onabort = () => reject(work.error || new Error('本地保存已取消。'));
    work.onerror = () => reject(work.error || request?.error);
  });
}

export const all = name => transaction(name, 'readonly', store => store.getAll());
export const save = (name, row) => transaction(name, 'readwrite', store => store.put(row));
export const remove = (name, id) => transaction(name, 'readwrite', store => store.delete(id));

export function completeDue(id, newRecord) {
  return transaction('due', 'readwrite', store => {
    const request = store.get(id);
    request.onsuccess = () => {
      const current = request.result;
      if (!current || current.done) return;
      store.put({...current, done: true});
      const next = newRecord(current);
      if (next) store.add(next);
    };
  });
}
