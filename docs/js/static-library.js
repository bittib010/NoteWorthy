// IndexedDB wrapper for storing FileSystemFileHandle objects so player page can reopen chosen files.
// Handles are structured-cloneable; we store entries keyed by filename.

const DB_NAME = 'PH_LIB_DB';
const STORE_NAME = 'files';
let dbPromise = null;

export function openLibraryDB(){
  if(dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject)=>{
    const req = indexedDB.open(DB_NAME,1);
    req.onupgradeneeded = (e)=>{
      const db = req.result;
      if(!db.objectStoreNames.contains(STORE_NAME)){
        db.createObjectStore(STORE_NAME, { keyPath: 'name' });
      }
    };
    req.onsuccess = ()=> resolve(req.result);
    req.onerror = ()=> reject(req.error);
  });
  return dbPromise;
}

export async function storeFileHandles(entries){
  if(!entries.length) return;
  const db = await openLibraryDB();
  const tx = db.transaction(STORE_NAME,'readwrite');
  const store = tx.objectStore(STORE_NAME);
  for(const e of entries){
    store.put({ name: e.name, handle: e.handle });
  }
  return new Promise((res,rej)=>{ tx.oncomplete=()=>res(); tx.onerror=()=>rej(tx.error); });
}

export async function getHandleByName(name){
  const db = await openLibraryDB();
  return new Promise((res,rej)=>{
    const tx = db.transaction(STORE_NAME,'readonly');
    const store = tx.objectStore(STORE_NAME);
    const req = store.get(name);
    req.onsuccess = ()=> res(req.result?.handle || null);
    req.onerror = ()=> rej(req.error);
  });
}

export async function getAllStoredHandles(){
  const db = await openLibraryDB();
  return new Promise((res,rej)=>{
    const tx = db.transaction(STORE_NAME,'readonly');
    const store = tx.objectStore(STORE_NAME);
    const req = store.getAll();
    req.onsuccess = ()=> res(req.result || []);
    req.onerror = ()=> rej(req.error);
  });
}
