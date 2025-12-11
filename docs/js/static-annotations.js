// static-annotations.js
// IndexedDB-based annotation storage keyed by video hash (SHA-256).
// Provides: initAnnotationDB(), computeVideoHash(file), loadAnnotations(hash), addAnnotation(hash, time, note),
// updateAnnotation(id, fields), deleteAnnotation(id), subscribe to changes, filter helpers.

const ANN_DB_NAME = 'PH_ANN_DB';
const ANN_DB_VERSION = 1; // bump if store schema changes (isMovable is additive, no version bump needed)
const STORE_VIDEOS = 'videos'; // { hash, name, size, type }
const STORE_ANN = 'annotations'; // { id (auto), videoHash, time, note, type }
let dbPromise = null;
let _subscribers = [];

function phLog(evt, payload){ try{ console.info('[PH]', new Date().toISOString(), evt, payload || {}); }catch(_){}}


export function initAnnotationDB(){
  if(dbPromise) return dbPromise;
  dbPromise = new Promise((resolve,reject)=>{
    const req = indexedDB.open(ANN_DB_NAME, ANN_DB_VERSION);
    phLog('initAnnotationDB.start');
    req.onupgradeneeded = () => {
      const db = req.result;
      if(!db.objectStoreNames.contains(STORE_VIDEOS)){
        db.createObjectStore(STORE_VIDEOS, { keyPath: 'hash' });
      }
      if(!db.objectStoreNames.contains(STORE_ANN)){
        const annStore = db.createObjectStore(STORE_ANN, { keyPath: 'id', autoIncrement: true });
        annStore.createIndex('videoHash','videoHash',{ unique:false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  dbPromise.then(()=> phLog('initAnnotationDB.ready')).catch(()=>{});
  return dbPromise;
}

// Lightweight streaming SHA-256 (incremental) implementation adapted for in-browser use.
// Avoids allocating full file into memory; processes chunks sequentially.
// Reference algorithm derived from FIPS 180-4; minimized & tailored (no message length > 2^53 bits).
function Sha256(){
  this.h = new Uint32Array([0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19]);
  this.buf = new Uint8Array(64); this.bufLen=0; this.bytes=0; this.finished=false;
}
Sha256.prototype._rotr = function(v,n){ return (v>>>n)|(v<<(32-n)); };
Sha256.prototype._compress = function(chunk){
  const K=[0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2];
  const w=new Uint32Array(64);
  for(let i=0;i<16;i++){ w[i]= (chunk[i*4]<<24)|(chunk[i*4+1]<<16)|(chunk[i*4+2]<<8)|(chunk[i*4+3]); }
  for(let i=16;i<64;i++){
    const s0=this._rotr(w[i-15],7)^this._rotr(w[i-15],18)^(w[i-15]>>>3);
    const s1=this._rotr(w[i-2],17)^this._rotr(w[i-2],19)^(w[i-2]>>>10);
    w[i]=(w[i-16]+s0+w[i-7]+s1)|0;
  }
  let [a,b,c,d,e,f,g,h]=this.h;
  for(let i=0;i<64;i++){
    const S1=this._rotr(e,6)^this._rotr(e,11)^this._rotr(e,25);
    const ch=(e & f) ^ (~e & g);
    const temp1=(h + S1 + ch + K[i] + w[i])|0;
    const S0=this._rotr(a,2)^this._rotr(a,13)^this._rotr(a,22);
    const maj=(a & b) ^ (a & c) ^ (b & c);
    const temp2=(S0 + maj)|0;
    h=g; g=f; f=e; e=(d + temp1)|0; d=c; c=b; b=a; a=(temp1 + temp2)|0;
  }
  this.h[0]=(this.h[0]+a)|0; this.h[1]=(this.h[1]+b)|0; this.h[2]=(this.h[2]+c)|0; this.h[3]=(this.h[3]+d)|0;
  this.h[4]=(this.h[4]+e)|0; this.h[5]=(this.h[5]+f)|0; this.h[6]=(this.h[6]+g)|0; this.h[7]=(this.h[7]+h)|0;
};
Sha256.prototype.update=function(data){
  if(this.finished) throw new Error('SHA256: already finalized');
  for(let i=0;i<data.length;i++){
    this.buf[this.bufLen++]=data[i]; this.bytes++;
    if(this.bufLen===64){ this._compress(this.buf); this.bufLen=0; }
  }
};
Sha256.prototype.final=function(){
  if(this.finished) return;
  this.finished=true;
  // Append padding
  const bitLen = this.bytes*8;
  this.buf[this.bufLen++]=0x80;
  if(this.bufLen>56){ while(this.bufLen<64) this.buf[this.bufLen++]=0; this._compress(this.buf); this.bufLen=0; }
  while(this.bufLen<56) this.buf[this.bufLen++]=0;
  // 64-bit length big-endian (limit 53 bits ok)
  for(let i=7;i>=0;i--){ this.buf[this.bufLen++]= (bitLen >>> (i*8)) & 0xff; }
  this._compress(this.buf);
};
Sha256.prototype.hex=function(){
  this.final();
  let out='';
  for(let i=0;i<8;i++){ out += ('00000000'+this.h[i].toString(16)).slice(-8); }
  return out;
};

export async function computeVideoHashStreaming(file, onProgress){
  phLog('computeVideoHashStreaming.start',{name:file && file.name, size:file && file.size});
  const hasher=new Sha256();
  const CHUNK_SIZE = 1_000_000; // 1MB
  for(let offset=0; offset < file.size; offset += CHUNK_SIZE){
    const slice = file.slice(offset, Math.min(file.size, offset + CHUNK_SIZE));
    /* eslint-disable no-await-in-loop */
    const buf = new Uint8Array(await slice.arrayBuffer());
    hasher.update(buf);
    if(onProgress){ onProgress(Math.min(1, (offset + CHUNK_SIZE)/file.size)); }
    // Yield to UI thread
    await new Promise(r=> setTimeout(r,0));
    try{ onProgress && phLog('computeVideoHashStreaming.progress',{progress: Math.min(1, (offset + CHUNK_SIZE)/file.size)}); }catch(_){ }
  }
  phLog('computeVideoHashStreaming.done');
  return hasher.hex();
}

// Backwards compatibility: simple whole-file hash (may allocate memory for large files)
export async function computeVideoHash(file){
  return computeVideoHashStreaming(file);
}

function classifyAnnotation(note){
  if(!note) return 'other';
  if(note === '|' || note === '||') return 'bar';
  if(note === 'PLACEHOLDER') return 'placeholder';
  if(/^\[.+?\]$/.test(note)) return 'note';
  if(note === '(chord)') return 'chordplaceholder';
  if(/^\d+\/\d+$/.test(note)) return 'fret';
  if(/^\(\d+\/\d+(\.\d+\/\d+)+\)$/.test(note)) return 'chordgroup';
  if(/\$.Times-14-bold\.[^$]+\$/.test(note)) return 'chordtext';
  return 'other';
}

function notify(event,payload){ _subscribers.forEach(fn=>{ try{ fn(event,payload); }catch(e){ console.warn('Annotation subscriber error', e); } }); }
export function subscribe(fn){ _subscribers.push(fn); return ()=>{ const i=_subscribers.indexOf(fn); if(i>=0) _subscribers.splice(i,1); }; }

export async function registerVideo(file, hash){
  const db = await initAnnotationDB();
  const tx = db.transaction(STORE_VIDEOS,'readwrite');
  const store = tx.objectStore(STORE_VIDEOS);
  store.put({ hash, name:file.name, size:file.size, type:file.type });
  phLog('registerVideo',{name:file.name, hash});
  return txComplete(tx);
}

export async function loadAnnotations(videoHash){
  const db = await initAnnotationDB();
  const tx = db.transaction(STORE_ANN,'readonly');
  const store = tx.objectStore(STORE_ANN);
  const idx = store.index('videoHash');
  return new Promise((res,rej)=>{
    const req = idx.getAll(videoHash);
    req.onsuccess = ()=>{ const list=req.result || []; list.forEach(a=>{ if(a.isMovable == null) a.isMovable = false; }); list.sort((a,b)=> a.time - b.time); res(list); };
    req.onerror = ()=> rej(req.error);
  });
}

export async function addAnnotation(videoHash, time, note){
  const type = classifyAnnotation(note);
  phLog('addAnnotation.request',{videoHash,time,note,type});
  const db = await initAnnotationDB();
  const tx = db.transaction(STORE_ANN,'readwrite');
  const store = tx.objectStore(STORE_ANN);
  const entry = { videoHash, time, note, type, isMovable: false };
  const idReq = store.add(entry);
  return new Promise((res,rej)=>{
    idReq.onsuccess = ()=>{ entry.id = idReq.result; notify('insert', entry); res(entry); };
    idReq.onerror = ()=> rej(idReq.error);
  });
}

export async function updateAnnotation(id, fields){
  phLog('updateAnnotation.request',{id,fields});
  const db = await initAnnotationDB();
  const tx = db.transaction(STORE_ANN,'readwrite');
  const store = tx.objectStore(STORE_ANN);
  const getReq = store.get(id);
  return new Promise((res,rej)=>{
    getReq.onsuccess = ()=>{
      const obj = getReq.result;
      if(!obj){ res(null); return; }
      Object.assign(obj, fields);
      obj.type = classifyAnnotation(obj.note); // refresh type if note changed
      const putReq = store.put(obj);
      putReq.onsuccess = ()=>{ notify('update', obj); res(obj); };
      putReq.onerror = ()=> rej(putReq.error);
    };
    getReq.onerror = ()=> rej(getReq.error);
  });
}

export async function deleteAnnotation(id){
  phLog('deleteAnnotation.request',{id});
  const db = await initAnnotationDB();
  const tx = db.transaction(STORE_ANN,'readwrite');
  const store = tx.objectStore(STORE_ANN);
  const delReq = store.delete(id);
  return new Promise((res,rej)=>{
    delReq.onsuccess = ()=>{ notify('delete', id); res(true); };
    delReq.onerror = ()=> rej(delReq.error);
  });
}

// Batch update multiple annotations (e.g., for moving a group of annotations)
export async function batchUpdateAnnotations(updates){
  // updates: array of { id, fields: { time, ... } }
  if(!updates || !updates.length) return [];
  phLog('batchUpdateAnnotations.request', { count: updates.length });
  const db = await initAnnotationDB();
  const tx = db.transaction(STORE_ANN, 'readwrite');
  const store = tx.objectStore(STORE_ANN);
  const results = [];
  for(const u of updates){
    const obj = await new Promise((res, rej) => {
      const getReq = store.get(u.id);
      getReq.onsuccess = () => res(getReq.result);
      getReq.onerror = () => rej(getReq.error);
    });
    if(!obj) continue;
    Object.assign(obj, u.fields);
    obj.type = classifyAnnotation(obj.note);
    await new Promise((res, rej) => {
      const putReq = store.put(obj);
      putReq.onsuccess = () => { results.push(obj); res(); };
      putReq.onerror = () => rej(putReq.error);
    });
  }
  await txComplete(tx);
  results.forEach(obj => notify('update', obj));
  phLog('batchUpdateAnnotations.done', { count: results.length });
  return results;
}

function txComplete(tx){ return new Promise((res,rej)=>{ tx.oncomplete=()=>res(); tx.onerror=()=>rej(tx.error); }); }

// Get all registered videos
export async function getAllVideos(){
  const db = await initAnnotationDB();
  const tx = db.transaction(STORE_VIDEOS,'readonly');
  const store = tx.objectStore(STORE_VIDEOS);
  return new Promise((res,rej)=>{
    const req = store.getAll();
    req.onsuccess = ()=> res(req.result || []);
    req.onerror = ()=> rej(req.error);
  });
}

// Get annotation count for a specific video hash
export async function getAnnotationCount(videoHash){
  const db = await initAnnotationDB();
  const tx = db.transaction(STORE_ANN,'readonly');
  const store = tx.objectStore(STORE_ANN);
  const idx = store.index('videoHash');
  return new Promise((res,rej)=>{
    const req = idx.count(videoHash);
    req.onsuccess = ()=> res(req.result || 0);
    req.onerror = ()=> rej(req.error);
  });
}

// Get video metadata by hash
export async function getVideoMeta(videoHash){
  const db = await initAnnotationDB();
  const tx = db.transaction(STORE_VIDEOS,'readonly');
  const store = tx.objectStore(STORE_VIDEOS);
  return new Promise((res,rej)=>{
    const req = store.get(videoHash);
    req.onsuccess = ()=> res(req.result || null);
    req.onerror = ()=> rej(req.error);
  });
}

// Set video completed status (creates record if it doesn't exist)
export async function setVideoCompleted(videoHash, completed, filename = null){
  phLog('setVideoCompleted', { videoHash, completed, filename });
  const db = await initAnnotationDB();
  const tx = db.transaction(STORE_VIDEOS,'readwrite');
  const store = tx.objectStore(STORE_VIDEOS);
  return new Promise((res,rej)=>{
    const getReq = store.get(videoHash);
    getReq.onsuccess = ()=>{
      let obj = getReq.result;
      if(!obj){
        // Create a new record if it doesn't exist
        obj = { hash: videoHash, name: filename || 'unknown', size: 0, type: 'video/mp4' };
      }
      obj.completed = !!completed;
      const putReq = store.put(obj);
      putReq.onsuccess = ()=> res(obj);
      putReq.onerror = ()=> rej(putReq.error);
    };
    getReq.onerror = ()=> rej(getReq.error);
  });
}

// Check if video is completed
export async function isVideoCompleted(videoHash){
  const meta = await getVideoMeta(videoHash);
  return meta?.completed || false;
}

// Get annotation counts for multiple hashes
export async function getAnnotationCounts(hashes){
  const counts = {};
  for(const hash of hashes){
    counts[hash] = await getAnnotationCount(hash);
  }
  return counts;
}

export function filterAnnotations(list, filters){
  if(!filters) return list.slice();
  return list.filter(a=> filters[a.type] !== false);
}

export function formatTime(t){ return t==null?'-': t.toFixed(2); }

// Build annotation list DOM items
export function renderAnnotationList(listEl, annotations, filters, selectedId){
  if(!listEl) return;
  listEl.innerHTML='';
  const filtered = filterAnnotations(annotations, filters);
  filtered.forEach(a=>{
    const li=document.createElement('li');
    li.className='ann-type-'+(a.type||'other');
    li.dataset.id=a.id;
    li.innerHTML=`<span>[${formatTime(a.time)}] ${a.note}</span><button class="btn-soft btn-compact" data-accent="rose" title="Delete">✕</button>`;
    if(a.id===selectedId) li.classList.add('selected-annotation');
    li.querySelector('button').addEventListener('click', e=>{ e.stopPropagation(); deleteAnnotation(a.id).then(()=> notify('refresh')); });
    li.addEventListener('click', ()=>{ notify('select', a); });
    listEl.appendChild(li);
  });
}
