// Start page script: library display + media picker
// Displays media from ../library folder with thumbnails, duration, and annotation counts
// Hash used to look up existing annotations; media passed via blob URL (#media) and name (#name).

import { computeVideoHashStreaming, registerVideo, initAnnotationDB, getAnnotationCount, isVideoCompleted, setVideoCompleted } from './static-annotations.js';
import { openLibraryDB, storeFileHandles } from './static-library.js';

const LIBRARY_PATH = '../library/'; // Relative to docs/
const VIDEO_EXTENSIONS = ['.mp4', '.webm', '.ogg', '.m4v', '.mov'];
const HASH_CACHE_KEY = 'PH_HASH_CACHE'; // localStorage key for hash cache

const pickBtn = document.getElementById('pickMediaBtn');
const pickInput = document.getElementById('pickMediaInput');
const statusEl = document.getElementById('libraryStatus');
const gridEl = document.getElementById('libraryGrid');

function setStatus(msg){ if(statusEl) statusEl.textContent = msg; }

// Hash cache utilities - avoid re-hashing files we've seen before
function getHashCache(){
  try {
    return JSON.parse(localStorage.getItem(HASH_CACHE_KEY) || '{}');
  } catch(e){ return {}; }
}
function setHashCache(cache){
  try {
    localStorage.setItem(HASH_CACHE_KEY, JSON.stringify(cache));
  } catch(e){ /* quota exceeded, ignore */ }
}
function getCachedHash(filename, size){
  const cache = getHashCache();
  const entry = cache[filename];
  // Validate by size to detect file changes
  if(entry && entry.size === size) return entry.hash;
  return null;
}
function setCachedHash(filename, size, hash){
  const cache = getHashCache();
  cache[filename] = { hash, size, ts: Date.now() };
  setHashCache(cache);
}

// Format duration as mm:ss
function formatDuration(seconds){
  if(!seconds || isNaN(seconds)) return '--:--';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

// Update a card's metadata in-place (no re-render)
function updateCardMeta(card, item){
  // Annotation count
  const countEl = card.querySelector('.annotation-count');
  if(countEl){
    const count = item.annotationCount || 0;
    countEl.className = count > 0 ? 'annotation-count' : 'annotation-count zero';
    countEl.textContent = count > 0 ? `${count} annotations` : 'No annotations';
  }
  
  // Completed status
  const toggleBtn = card.querySelector('.completed-toggle');
  const thumb = card.querySelector('.media-card-thumb');
  
  if(item.completed){
    card.classList.add('completed');
    if(toggleBtn){
      toggleBtn.textContent = '✓ Done';
      toggleBtn.title = 'Mark as incomplete';
    }
    if(thumb && !thumb.querySelector('.completed-badge')){
      const badge = document.createElement('span');
      badge.className = 'completed-badge';
      badge.title = 'Transcription complete';
      badge.textContent = '✓';
      thumb.insertBefore(badge, thumb.firstChild);
    }
  } else {
    card.classList.remove('completed');
    if(toggleBtn){
      toggleBtn.textContent = '○ Mark done';
      toggleBtn.title = 'Mark as complete';
    }
    const existingBadge = thumb?.querySelector('.completed-badge');
    if(existingBadge) existingBadge.remove();
  }
  
  // Hash
  if(item.hash) card.dataset.hash = item.hash;
  
  // Remove loading state
  card.classList.remove('loading');
  card.classList.add('loaded');
}

// Create a media card element
function createMediaCard(item){
  const card = document.createElement('div');
  card.className = 'media-card loading'; // Start in loading state
  card.dataset.filename = item.name;
  card.dataset.hash = item.hash || '';
  
  const countClass = item.annotationCount > 0 ? 'annotation-count' : 'annotation-count zero';
  const countText = item.annotationCount > 0 ? `${item.annotationCount} annotations` : 'No annotations';
  const completedBadge = item.completed ? '<span class="completed-badge" title="Transcription complete">✓</span>' : '';
  
  card.innerHTML = `
    <div class="media-card-thumb">
      ${completedBadge}
      ${item.thumbnailUrl 
        ? `<video src="${item.thumbnailUrl}" muted preload="metadata"></video>`
        : `<span class="thumb-placeholder">🎵</span>`
      }
    </div>
    <div class="media-card-body">
      <div class="media-card-title" title="${item.name}">${item.displayName}</div>
      <div class="media-card-meta">
        <span class="duration">${formatDuration(item.duration)}</span>
        <span class="${countClass}">${countText}</span>
        <button class="completed-toggle" title="${item.completed ? 'Mark as incomplete' : 'Mark as complete'}">
          ${item.completed ? '✓ Done' : '○ Mark done'}
        </button>
      </div>
    </div>
  `;
  
  // Click to open
  card.addEventListener('click', (e) => {
    // Don't open if clicking the toggle button
    if(e.target.closest('.completed-toggle')) return;
    openMediaFile(item);
  });
  
  // Handle completed toggle
  const toggleBtn = card.querySelector('.completed-toggle');
  if(toggleBtn){
    toggleBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      if(!item.hash){ return; }
      const newStatus = !item.completed;
      await setVideoCompleted(item.hash, newStatus, item.name);
      item.completed = newStatus;
      updateCardMeta(card, item);
    });
  }
  
  // Load video metadata for duration and thumbnail
  const video = card.querySelector('video');
  if(video){
    video.addEventListener('loadedmetadata', () => {
      item.duration = video.duration;
      card.querySelector('.duration').textContent = formatDuration(video.duration);
      // Seek to 10% for thumbnail
      video.currentTime = video.duration * 0.1;
    });
    video.addEventListener('error', () => {
      // Replace with placeholder on error
      card.querySelector('.media-card-thumb').innerHTML = '<span class="thumb-placeholder">🎵</span>';
    });
  }
  
  return card;
}

// Open a media file from the library
async function openMediaFile(item){
  setStatus('Opening…');
  // Navigate with library source URL - player will fetch and hash
  // Use mode=library to indicate it's a fetchable URL (not a blob or handle)
  const fragment = `#name=${encodeURIComponent(item.name)}&src=${encodeURIComponent(item.url)}&mode=library`;
  window.location.href = `./player.html${fragment}`;
}

// Smoothly reorder cards using CSS transforms (no flash)
function reorderCards(gridEl, items, cardMap){
  // Sort items by: completed first (descending), then annotation count (descending), then name
  items.sort((a, b) => {
    // Completed items first
    if(a.completed !== b.completed) return b.completed ? 1 : -1;
    // Then by annotation count
    if((b.annotationCount || 0) !== (a.annotationCount || 0)){
      return (b.annotationCount || 0) - (a.annotationCount || 0);
    }
    // Then alphabetically
    return a.displayName.localeCompare(b.displayName);
  });
  
  // Get current positions
  const cards = Array.from(gridEl.children);
  const oldPositions = new Map();
  cards.forEach(card => {
    const rect = card.getBoundingClientRect();
    oldPositions.set(card, { x: rect.left, y: rect.top });
  });
  
  // Reorder DOM
  items.forEach(item => {
    const card = cardMap.get(item.name);
    if(card) gridEl.appendChild(card);
  });
  
  // Animate from old positions (FLIP technique)
  cards.forEach(card => {
    const oldPos = oldPositions.get(card);
    if(!oldPos) return;
    
    const newRect = card.getBoundingClientRect();
    const deltaX = oldPos.x - newRect.left;
    const deltaY = oldPos.y - newRect.top;
    
    if(Math.abs(deltaX) > 1 || Math.abs(deltaY) > 1){
      card.style.transform = `translate(${deltaX}px, ${deltaY}px)`;
      card.style.transition = 'none';
      
      // Force reflow
      card.offsetHeight;
      
      card.style.transition = 'transform 0.3s ease-out';
      card.style.transform = '';
      
      // Cleanup after animation
      card.addEventListener('transitionend', () => {
        card.style.transition = '';
      }, { once: true });
    }
  });
}

// Process a single item (fetch hash, annotation count, completed status)
async function processItem(item, card, updateCallback){
  try {
    // First, try to get hash from cache
    const response = await fetch(item.url, { method: 'HEAD' });
    if(!response.ok) return;
    
    const contentLength = parseInt(response.headers.get('content-length') || '0', 10);
    let hash = getCachedHash(item.name, contentLength);
    
    if(!hash){
      // Need to compute hash - fetch the full file
      const fullResponse = await fetch(item.url);
      if(!fullResponse.ok) return;
      
      const blob = await fullResponse.blob();
      const file = new File([blob], item.name, { type: blob.type || 'video/mp4' });
      
      hash = await computeVideoHashStreaming(file, () => {});
      setCachedHash(item.name, contentLength, hash);
    }
    
    item.hash = hash;
    
    // Get annotation count and completed status in parallel
    const [count, completed] = await Promise.all([
      getAnnotationCount(hash),
      isVideoCompleted(hash)
    ]);
    
    item.annotationCount = count;
    item.completed = completed;
    
    // Update card UI
    updateCardMeta(card, item);
    
    // Notify that this item is ready for potential reorder
    if(updateCallback) updateCallback(item);
    
  } catch(e){
    console.warn('Failed to process', item.name, e);
    card.classList.remove('loading');
  }
}

// Load library from the library folder
async function loadLibrary(){
  if(!gridEl) return;
  
  setStatus('Loading library…');
  
  try {
    await initAnnotationDB();
    
    // Fetch the library index (we'll try to list files from the library folder)
    const libraryFiles = await discoverLibraryFiles();
    
    if(libraryFiles.length === 0){
      gridEl.innerHTML = `
        <div class="text-center text-secondary py-5 w-100">
          <p class="mb-2">No media files found in library.</p>
          <p class="small">Click "Add Media" to pick a file, or add video files to the <code>library/</code> folder.</p>
        </div>
      `;
      setStatus('');
      return;
    }
    
    // Create items array
    const items = libraryFiles.map(filename => {
      const url = LIBRARY_PATH + filename;
      const displayName = filename
        .replace(/\.[^.]+$/, '') // Remove extension
        .replace(/_/g, ' ')      // Replace underscores
        .replace(/[-_]conv$/, '') // Remove common suffixes
        .trim();
      
      return {
        name: filename,
        displayName,
        url,
        thumbnailUrl: url,
        hash: null,
        annotationCount: 0,
        completed: false,
        duration: null
      };
    });
    
    // Sort alphabetically initially
    items.sort((a, b) => a.displayName.localeCompare(b.displayName));
    
    // Render all cards immediately (in loading state)
    gridEl.innerHTML = '';
    const cardMap = new Map();
    items.forEach(item => {
      const card = createMediaCard(item);
      cardMap.set(item.name, card);
      gridEl.appendChild(card);
    });
    
    setStatus(`${items.length} files`);
    
    // Track processed count for debounced reordering
    let processedCount = 0;
    let reorderScheduled = false;
    
    const scheduleReorder = () => {
      if(reorderScheduled) return;
      reorderScheduled = true;
      // Debounce: wait a bit to batch multiple updates
      setTimeout(() => {
        reorderScheduled = false;
        reorderCards(gridEl, items, cardMap);
      }, 300);
    };
    
    // Process items in parallel (limit concurrency to avoid overwhelming)
    const CONCURRENCY = 3;
    const queue = [...items.map((item, i) => ({ item, card: cardMap.get(item.name), index: i }))];
    
    const processNext = async () => {
      while(queue.length > 0){
        const { item, card } = queue.shift();
        await processItem(item, card, () => {
          processedCount++;
          // Reorder after first few items, then periodically
          if(processedCount === 1 || processedCount === 3 || processedCount % 5 === 0){
            scheduleReorder();
          }
        });
      }
    };
    
    // Start parallel workers
    const workers = [];
    for(let i = 0; i < Math.min(CONCURRENCY, items.length); i++){
      workers.push(processNext());
    }
    
    // Wait for all to complete
    await Promise.all(workers);
    
    // Final reorder
    reorderCards(gridEl, items, cardMap);
    setStatus(`${items.length} files`);
    
  } catch(err){
    console.error('Failed to load library:', err);
    gridEl.innerHTML = `
      <div class="text-center text-secondary py-5 w-100">
        <p class="mb-2">Failed to load library.</p>
        <p class="small">${err.message || 'Unknown error'}</p>
      </div>
    `;
    setStatus('Error');
  }
}

// Discover files in the library folder
// Since browsers can't list directories, we try known filenames
async function discoverLibraryFiles(){
  const knownFiles = [
    'Antoine Boyer - An Ancient Tale.mp4',
    'Antoine Boyer - Donna Lee.mp4',
    'Antoine Boyer - Like Someone in Love.mp4',
    'Antoine_Boyer_-_Prélude_&_Arabesque_1p_xTKTf3Kw_conv.mp4',
    'Ben Eunson - Giant Steps.mp4',
    'Ben Eunson - Incredible Altered Scales on Guitar.mp4',
    'Ben Monder Trio - Luteous Pangolin.mp4',
    'Matteo Mancuso - Brent Mason solo on Pick it apart.mp4',
    'Matteo Mancuso - Donna Lee.mp4',
    'Matteo Mancuso - Paul Position.mp4',
    'New_Year_trDPr0tt-3c_conv.mp4',
    'Pat_Metheny_-_And_I_Love_Her_(The_Beatles)_MYcZ6s3z1jg_conv.mp4',
    'Pat_Metheny_-_Secret_Story_Live_(1993)_-_(4)_How_Insensitive._4VjcVHhcab0_conv.mp4',
    'Scott Henderson - Dolemite.mp4',
    'The_Sound_of_Silence_-_Antoine_Boyer_ZW6ahT12-P8_conv.mp4'
  ];
  
  // Check which files actually exist (parallel for speed)
  const checks = knownFiles.map(async filename => {
    try {
      const response = await fetch(LIBRARY_PATH + filename, { method: 'HEAD' });
      return response.ok ? filename : null;
    } catch(e){
      return null;
    }
  });
  
  const results = await Promise.all(checks);
  return results.filter(Boolean);
}

// Primary flow uses File System Access API for persistent handle
async function handleOpenViaFSAPI(){
  try {
    setStatus('Choosing file…');
    const [fileHandle] = await window.showOpenFilePicker({
      multiple: false,
      types: [ { description: 'Media', accept: { 'video/*': ['.mp4','.webm','.ogg','.m4v','.mov'], 'audio/*': ['.mp3','.wav','.ogg'] } } ]
    });
    if(!fileHandle){ setStatus('No file picked'); return; }
    setStatus('Reading…');
    const file = await fileHandle.getFile();
    setStatus('Hashing…');
    const hash = await computeVideoHashStreaming(file, p=> setStatus(`Hashing ${(p*100).toFixed(0)}%…`));
    setStatus('Registering…');
    try { await registerVideo(file, hash); } catch(e){ /* ignore duplicate */ }
    try { await openLibraryDB(); await storeFileHandles([{ name: file.name, handle: fileHandle }]); } catch(e){ console.warn('Failed to store handle', e); }
    const fragment = `#name=${encodeURIComponent(file.name)}&hash=${encodeURIComponent(hash)}&mode=handle`;
    setStatus('Opening player…');
    window.location.href = `./player.html${fragment}`;
  } catch(err){
    if(err?.name === 'AbortError'){ setStatus(''); return; }
    console.error(err); setStatus('Failed: ' + (err.message || 'Unknown error'));
  }
}

// Fallback for browsers without File System Access API
async function handleFallbackInput(e){
  const file = e.target.files && e.target.files[0];
  if(!file){ setStatus('No file selected'); return; }
  try {
    setStatus('Hashing…');
    const hash = await computeVideoHashStreaming(file, p=> setStatus(`Hashing ${(p*100).toFixed(0)}%…`));
    try { await registerVideo(file, hash); } catch(e){ }
    const blobUrl = URL.createObjectURL(file);
    const fragment = `#name=${encodeURIComponent(file.name)}&hash=${encodeURIComponent(hash)}&media=${encodeURIComponent(blobUrl)}&mode=fallback`;
    window.location.href = `./player.html${fragment}`;
  } catch(err){ console.error(err); setStatus('Failed: ' + (err.message || 'Unknown')); }
  finally { if(pickInput) pickInput.value=''; }
}

pickBtn?.addEventListener('click', ()=>{
  if(window.showOpenFilePicker){ handleOpenViaFSAPI(); } else { pickInput?.click(); }
});
pickInput?.addEventListener('change', handleFallbackInput);

// Load library on page load
loadLibrary();
