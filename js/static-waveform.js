// static-waveform.js
// Waveform rendering with zoom, loop selection, annotation markers, and batch move preview.
// Exports: renderWaveform, enableLoopSelection, getLoop, setWaveformMarkers, zoomToLoop, resetZoom, etc.

let zoomStart = null;
let zoomEnd = null;
let originalAudioBuffer = null; // keep decoded buffer for high-res zoom redraws
let peaks = null;
let duration = 0;
let loopA = null, loopB = null;
let annotationMarkers = [];
let markerFilters = null;
let selectedAnnotationId = null;
// Optional overview canvas (full-track miniature)
let overviewCanvas = null;
// Batch move preview state: when moving annotations, show their preview positions
let batchMovePreview = null; // { annotationIds: Set, offset: number, originalLoopA, originalLoopB } or null

function drawOverview(){
  if(!overviewCanvas || !duration) return;
  const dpr = window.devicePixelRatio || 1;
  const w = overviewCanvas.clientWidth || 600;
  const h = overviewCanvas.clientHeight || 45;
  overviewCanvas.width = Math.round(w * dpr);
  overviewCanvas.height = Math.round(h * dpr);
  const ctx = overviewCanvas.getContext('2d');
  ctx.setTransform(1,0,0,1,0,0);
  ctx.clearRect(0,0,overviewCanvas.width, overviewCanvas.height);
  // Background
  ctx.fillStyle='#132029';
  ctx.fillRect(0,0,overviewCanvas.width, overviewCanvas.height);
  // Waveform (peaks)
  if(peaks){
    const mid = overviewCanvas.height/2;
    ctx.fillStyle='#245d7d';
    for(let i=0;i<peaks.length;i++){
      const hBar = peaks[i]*mid;
      const x = (i/(peaks.length-1||1))*(overviewCanvas.width-1);
      ctx.fillRect(Math.round(x), mid-hBar, 1, hBar*2);
    }
  }
  // Loop highlight
  if(loopA!=null && loopB!=null && loopB>loopA){
    const x1 = (loopA/duration)*overviewCanvas.width;
    const x2 = (loopB/duration)*overviewCanvas.width;
    ctx.save(); ctx.globalAlpha=0.25; ctx.fillStyle='#76e5c5'; ctx.fillRect(x1,0,x2-x1,overviewCanvas.height); ctx.restore();
  }
  // Zoom window rectangle
  if(zoomStart!=null && zoomEnd!=null){
    const zx1 = (zoomStart/duration)*overviewCanvas.width;
    const zx2 = (zoomEnd/duration)*overviewCanvas.width;
    ctx.save(); ctx.strokeStyle='#ffdf7c'; ctx.lineWidth=2; ctx.globalAlpha=0.95; ctx.strokeRect(Math.round(zx1)+0.5,0.5,Math.round(zx2-zx1),overviewCanvas.height-1); ctx.restore();
  }
  // Playback head
  const video=document.getElementById('video');
  if(video && !isNaN(video.currentTime) && duration>0){
    const headX = (video.currentTime/duration)*overviewCanvas.width;
    ctx.save(); ctx.strokeStyle='#ffd27a'; ctx.lineWidth=2; ctx.beginPath(); ctx.moveTo(headX+0.5,0); ctx.lineTo(headX+0.5,overviewCanvas.height); ctx.stroke(); ctx.restore();
  }
}

function pxToTime(x, canvas) {
  if (!duration) return 0;
  const spanStart = (zoomStart != null ? zoomStart : 0);
  const spanEnd = (zoomEnd != null ? zoomEnd : duration);
  const span = Math.max(0.0001, spanEnd - spanStart);
  return spanStart + (x / canvas.width) * span;
}
function timeToPx(t, canvas) {
  if (!duration) return 0;
  const spanStart = (zoomStart != null ? zoomStart : 0);
  const spanEnd = (zoomEnd != null ? zoomEnd : duration);
  const span = Math.max(0.0001, spanEnd - spanStart);
  return ((t - spanStart) / span) * canvas.width;
}

function drawMarkersAndLoop(canvas) {
  const ctx = canvas.getContext('2d');
  try{ console.debug('drawMarkersAndLoop', { markerCount: Array.isArray(annotationMarkers)? annotationMarkers.length : 0, filters: markerFilters, preview: !!batchMovePreview }); }catch(_){}
  if(!duration || duration <= 0){ return; }
  if (loopA != null && loopB != null) {
    ctx.save(); ctx.globalAlpha = 0.18; ctx.fillStyle = '#76e5c5';
    const x1 = timeToPx(loopA, canvas); const x2 = timeToPx(loopB, canvas);
    ctx.fillRect(Math.min(x1,x2), 0, Math.abs(x2 - x1), canvas.height); ctx.restore();
  }
  if (Array.isArray(annotationMarkers) && annotationMarkers.length) {
    for (const a of annotationMarkers) {
      if (markerFilters && markerFilters[a.type] === false) continue;
      
      // Determine if this annotation is being moved in batch preview
      const isBeingMoved = batchMovePreview && batchMovePreview.annotationIds.has(a.id);
      const displayTime = isBeingMoved ? (a.time + batchMovePreview.offset) : a.time;
      const x = timeToPx(displayTime, canvas); 
      if (x < -5 || x > canvas.width + 5) continue;
      
      const palette = {
        bar: { line: '#ffd27a', diamond: '#ffb347' },
        placeholder: { line: '#ff9de6', diamond: '#ff6fd6' },
        note: { line: '#8ad2ff', diamond: '#65c0ff' },
        chordplaceholder: { line: '#d7b3ff', diamond: '#c69bff' },
        fret: { line: '#b3f7df', diamond: '#8fe9c9' },
        chordgroup: { line: '#ffc9a9', diamond: '#ffb189' },
        chordtext: { line: '#f7b3d9', diamond: '#f08fc4' },
        other: { line: '#5fb3ff', diamond: '#3997e0' }
      }[a.type] || { line: '#5fb3ff', diamond: '#3997e0' };
      
      // If being moved, draw with highlight effect
      if(isBeingMoved){
        ctx.save();
        ctx.globalAlpha = 0.85;
        // Draw glow effect
        ctx.shadowColor = '#ffdf7c';
        ctx.shadowBlur = 8;
        ctx.strokeStyle = '#ffdf7c';
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(x+0.5,0); ctx.lineTo(x+0.5,canvas.height); ctx.stroke();
        const size = 7; const y = 14;
        ctx.fillStyle = '#ffdf7c';
        ctx.beginPath(); ctx.moveTo(x,y-size); ctx.lineTo(x+size,y); ctx.lineTo(x,y+size); ctx.lineTo(x-size,y); ctx.closePath(); ctx.fill();
        ctx.restore();
      } else {
        ctx.strokeStyle = palette.line;
        ctx.beginPath(); ctx.moveTo(x+0.5,0); ctx.lineTo(x+0.5,canvas.height); ctx.stroke();
        const size = a.id === selectedAnnotationId ? 7 : 5; const y = 14;
        ctx.fillStyle = palette.diamond; ctx.beginPath(); ctx.moveTo(x,y-size); ctx.lineTo(x+size,y); ctx.lineTo(x,y+size); ctx.lineTo(x-size,y); ctx.closePath(); ctx.fill();
        if (a.id === selectedAnnotationId) { ctx.strokeStyle='rgba(0,0,0,.45)'; ctx.stroke(); }
      }
    }
  }
}

export function getLoop(){ return { a: loopA, b: loopB }; }
export function setWaveformMarkers(markers, filters, selectedId){
  annotationMarkers = Array.isArray(markers)? markers : [];
  // Normalize filters: ensure keys for known types exist (default true)
  const known = ['bar','placeholder','note','chordplaceholder','fret','chordgroup','chordtext','other'];
  markerFilters = { ...(filters || {}) };
  known.forEach(k=>{ if(markerFilters[k] == null) markerFilters[k] = true; });
  selectedAnnotationId = selectedId || null;
  try{ console.debug('setWaveformMarkers', { count: annotationMarkers.length, types: annotationMarkers.slice(0,10).map(a=>a.type), filters: markerFilters, selectedId: selectedAnnotationId }); }catch(_){}
}

// Batch move preview: set which annotations are being moved and by what offset
export function setBatchMovePreview(annotationIds, offset, originalLoopA, originalLoopB){
  if(!annotationIds || annotationIds.length === 0){
    batchMovePreview = null;
  } else {
    batchMovePreview = {
      annotationIds: new Set(annotationIds),
      offset: offset || 0,
      originalLoopA,
      originalLoopB
    };
  }
  const canvas = document.getElementById('waveCanvas');
  if(canvas) canvas.dispatchEvent(new Event('redraw'));
}

// Clear the batch move preview
export function clearBatchMovePreview(){
  batchMovePreview = null;
  const canvas = document.getElementById('waveCanvas');
  if(canvas) canvas.dispatchEvent(new Event('redraw'));
}

// Get current batch move preview state
export function getBatchMovePreview(){
  return batchMovePreview ? { ...batchMovePreview, annotationIds: [...batchMovePreview.annotationIds] } : null;
}

export function attachOverviewCanvas(canvas){
  overviewCanvas = canvas;
  drawOverview();
  // Enable drag-to-pan of current zoom window from the overview miniature.
  // User expectation: click+drag the yellow zoom rectangle to horizontally scroll the focused region.
  let dragActive = false; let dragOffsetTime = 0; let dragSpan = 0;
  function clientXToTime(clientX){
    if(!overviewCanvas || !duration) return 0;
    const rect = overviewCanvas.getBoundingClientRect();
    const ratio = (clientX - rect.left) / rect.width;
    return Math.max(0, Math.min(duration, ratio * duration));
  }
  overviewCanvas.addEventListener('mousedown', e=>{
    if(e.button!==0) return; // left button only
    if(zoomStart==null || zoomEnd==null) return; // only when zoomed
    const rect = overviewCanvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const zx1 = (zoomStart/duration)*rect.width;
    const zx2 = (zoomEnd/duration)*rect.width;
    if(x < zx1 || x > zx2){
      // Optional behavior: clicking outside recenters window so drag can start immediately.
      const t = clientXToTime(e.clientX);
      const span = zoomEnd - zoomStart;
      let newStart = t - span/2;
      newStart = Math.max(0, Math.min(duration - span, newStart));
      zoomStart = newStart; zoomEnd = newStart + span;
      document.getElementById('waveCanvas')?.dispatchEvent(new Event('redraw'));
      drawOverview();
      // Do not initiate drag if outside; user can click again inside if desired.
      return;
    }
    dragActive = true;
    dragSpan = zoomEnd - zoomStart;
    const clickTime = clientXToTime(e.clientX);
    dragOffsetTime = clickTime - zoomStart; // preserve relative cursor within window
    e.preventDefault();
  });
  window.addEventListener('mousemove', e=>{
    if(!dragActive) return;
    const t = clientXToTime(e.clientX);
    let newStart = t - dragOffsetTime;
    newStart = Math.max(0, Math.min(duration - dragSpan, newStart));
    zoomStart = newStart; zoomEnd = newStart + dragSpan;
    document.getElementById('waveCanvas')?.dispatchEvent(new Event('redraw'));
    drawOverview();
  });
  window.addEventListener('mouseup', ()=>{ if(dragActive){ dragActive=false; }});
}
export function setZoomWindow(start,end){
  if(!duration) return;
  const span = Math.max(0.0001, end - start);
  if(span >= duration){ zoomStart=null; zoomEnd=null; }
  else {
    zoomStart = Math.max(0, Math.min(duration - span, start));
    zoomEnd = Math.min(duration, zoomStart + span);
  }
  document.getElementById('waveCanvas')?.dispatchEvent(new Event('redraw'));
  drawOverview();
}

export async function renderWaveform(file, canvas){
  if(!file || !canvas) return;
  const dpr = window.devicePixelRatio || 1;
  const displayWidth = canvas.clientWidth || 600; const displayHeight = canvas.clientHeight || 80;
  canvas.width = Math.round(displayWidth * dpr); canvas.height = Math.round(displayHeight * dpr);
  const ctx = canvas.getContext('2d'); ctx.setTransform(1,0,0,1,0,0); ctx.clearRect(0,0,canvas.width,canvas.height);
  peaks=null; duration=0;
  try {
    const arrayBuffer = await file.arrayBuffer();
    const audioCtx = new (window.OfflineAudioContext || window.webkitOfflineAudioContext)(1, 44100 * 40, 44100);
  const audioBuffer = await audioCtx.decodeAudioData(arrayBuffer); duration = audioBuffer.duration; originalAudioBuffer = audioBuffer;
    const N = Math.min(canvas.width, 2000); const data = audioBuffer.getChannelData(0); const samplesPerPeak = Math.floor(data.length / N);
    peaks = new Float32Array(N);
    for(let i=0;i<N;i++){ let max=0; for(let j=0;j<samplesPerPeak;j++){ const v=Math.abs(data[i*samplesPerPeak + j]||0); if(v>max) max=v; } peaks[i]=max; }
    ctx.clearRect(0,0,canvas.width,canvas.height); ctx.fillStyle='#4fb5ff'; const mid=canvas.height/2;
    for(let i=0;i<N;i++){ const h=peaks[i]*mid; ctx.fillRect(i, mid-h, 1, h*2); }
    drawMarkersAndLoop(canvas);
    drawOverview();
  } catch(e){ ctx.fillStyle='#ff6f91'; ctx.fillText('Waveform error', 10*dpr, 20*dpr); console.error(e); }
}

function drawWaveform(canvas){
  if(!peaks) return;
  const ctx=canvas.getContext('2d');
  ctx.clearRect(0,0,canvas.width,canvas.height);
  ctx.fillStyle='#4fb5ff';
  const mid=canvas.height/2;
  // Determine visible time span
  const spanStart = (zoomStart != null ? zoomStart : 0);
  const spanEnd = (zoomEnd != null ? zoomEnd : duration);
  const span = Math.max(0.0001, spanEnd - spanStart);
  // Dynamic resolution: increase sample density as zoom narrows.
  const targetBars = canvas.width; // we can afford 1 column per px
  let source; let samplesPerColumn; let len;
  if(originalAudioBuffer && zoomStart!=null && zoomEnd!=null){
    source = originalAudioBuffer.getChannelData(0);
    const startSample = Math.max(0, Math.floor((spanStart/duration)*source.length));
    const endSample = Math.min(source.length-1, Math.ceil((spanEnd/duration)*source.length));
    const windowLength = Math.max(1, endSample - startSample + 1);
    samplesPerColumn = Math.max(1, Math.floor(windowLength / targetBars));
    len = Math.min(targetBars, Math.ceil(windowLength / samplesPerColumn));
    for(let i=0;i<len;i++){
      let max=0; const base = startSample + i*samplesPerColumn;
      for(let j=0;j<samplesPerColumn;j++){ const v=Math.abs(source[base+j]||0); if(v>max) max=v; }
      const x = (i/(len-1||1))*(canvas.width-1);
      const h = max * mid; ctx.fillRect(Math.round(x), mid-h, 1, h*2);
    }
  } else {
    // Fallback to precomputed peaks subset
    const totalPeaks = peaks.length;
    const startIndex = Math.max(0, Math.floor((spanStart / duration) * totalPeaks));
    const endIndex = Math.min(totalPeaks - 1, Math.ceil((spanEnd / duration) * totalPeaks));
    const visibleCount = Math.max(1, endIndex - startIndex + 1);
    for(let i=0;i<visibleCount;i++){
      const peakIdx = startIndex + i; const h=peaks[peakIdx]*mid; const x=(i/(visibleCount-1||1))*(canvas.width-1); ctx.fillRect(Math.round(x), mid-h, 1, h*2);
    }
  }
  drawTimeTicks(ctx, canvas, spanStart, spanEnd, mid);
  drawMarkersAndLoop(canvas);
  // Playback head respecting zoom
  const video=document.getElementById('video');
  if(video && !isNaN(video.currentTime) && duration>0){
    const headX = timeToPx(video.currentTime, canvas);
    if(headX >= 0 && headX <= canvas.width){
      ctx.save(); ctx.strokeStyle='#ffd27a'; ctx.lineWidth=2; ctx.beginPath(); ctx.moveTo(headX,0); ctx.lineTo(headX,canvas.height); ctx.stroke(); ctx.restore();
    }
  }
  drawOverview();
}

export function enableLoopSelection(canvas, onLoopChange, onAnnotationSelect, onLoopAnnotationsMove){
  let dragging=false, startX=null, endX=null;
  let draggingLoopEdge=null; // 'start' | 'end'
  // For shift+drag move: track if we're moving annotations within the loop
  let movingAnnotations=false;
  let moveStartTime=null; // original loop edge time when move started
  let originalLoopA=null, originalLoopB=null; // original loop bounds when move started
  let lastPreviewOffset=0; // track last offset to avoid redundant calls
  function getEventX(e){ if(e.touches && e.touches.length) return e.touches[0].clientX - canvas.getBoundingClientRect().left; return (e.offsetX !== undefined ? e.offsetX : e.layerX) * (window.devicePixelRatio||1); }
  canvas.addEventListener('contextmenu', e=> e.preventDefault());
  canvas.addEventListener('mousedown', e=>{ if(e.button===2){ dragging=true; startX=getEventX(e); endX=null; }});
  // Loop edge resize (left mouse near edge) OR shift+drag to move annotations within loop
  canvas.addEventListener('mousedown', e=>{
    if(e.button!==0) return;
    if(loopA!=null && loopB!=null){
      const x = getEventX(e);
      const xA = timeToPx(loopA, canvas); const xB = timeToPx(loopB, canvas);
      const tol = 6*(window.devicePixelRatio||1);
      // Check if clicking near loop edges
      const nearStart = Math.abs(x - xA) < tol;
      const nearEnd = Math.abs(x - xB) < tol;
      // Check if clicking inside loop area (for potential full loop drag)
      const insideLoop = x > Math.min(xA, xB) + tol && x < Math.max(xA, xB) - tol;
      if(e.shiftKey && (nearStart || nearEnd || insideLoop)){
        // Shift+drag mode: move annotations within the loop
        movingAnnotations = true;
        originalLoopA = loopA;
        originalLoopB = loopB;
        moveStartTime = pxToTime(x, canvas);
        lastPreviewOffset = 0;
        // Notify start of batch move (phase: 'start')
        if(typeof onLoopAnnotationsMove === 'function'){
          onLoopAnnotationsMove({
            phase: 'start',
            originalLoopA,
            originalLoopB,
            offset: 0,
            altKey: e.altKey
          });
        }
        e.preventDefault();
      } else if(nearStart){ 
        draggingLoopEdge='start'; 
        e.preventDefault(); 
      } else if(nearEnd){ 
        draggingLoopEdge='end'; 
        e.preventDefault(); 
      }
    }
  });
  canvas.addEventListener('mousemove', e=>{ if(!dragging) return; endX=getEventX(e); const a=pxToTime(startX,canvas), b=pxToTime(endX,canvas); loopA=Math.min(a,b); loopB=Math.max(a,b); canvas.dispatchEvent(new Event('redraw')); onLoopChange && onLoopChange(getLoop()); });
  canvas.addEventListener('mouseup', e=>{ if(e.button===2){ const wasDragging=dragging; dragging=false; endX=getEventX(e); const a=pxToTime(startX,canvas), b=pxToTime(endX,canvas); const span=Math.abs(b-a); if(wasDragging && span>0.025){ loopA=Math.min(a,b); loopB=Math.max(a,b);} else { loopA=null; loopB=null; } canvas.dispatchEvent(new Event('redraw')); onLoopChange && onLoopChange(getLoop()); }});
  // Handle annotation movement during shift+drag
  canvas.addEventListener('mousemove', e=>{
    if(movingAnnotations && originalLoopA!=null && originalLoopB!=null){
      const currentTime = pxToTime(getEventX(e), canvas);
      let offset = currentTime - moveStartTime;
      // Update loop position (move the whole loop)
      let newLoopA = originalLoopA + offset;
      let newLoopB = originalLoopB + offset;
      // Clamp to duration bounds
      if(newLoopA < 0){ 
        offset = -originalLoopA;
        newLoopA = 0; 
        newLoopB = originalLoopB - originalLoopA; 
      }
      if(newLoopB > duration){ 
        offset = duration - originalLoopB;
        newLoopB = duration; 
        newLoopA = duration - (originalLoopB - originalLoopA); 
      }
      loopA = newLoopA;
      loopB = newLoopB;
      // Notify preview update (phase: 'move') - only if offset changed meaningfully
      if(Math.abs(offset - lastPreviewOffset) > 0.001 && typeof onLoopAnnotationsMove === 'function'){
        lastPreviewOffset = offset;
        onLoopAnnotationsMove({
          phase: 'move',
          originalLoopA,
          originalLoopB,
          offset,
          newLoopA: loopA,
          newLoopB: loopB,
          altKey: e.altKey // Pass ALT key state for snap-to-grid
        });
      }
      canvas.dispatchEvent(new Event('redraw'));
      onLoopChange && onLoopChange(getLoop());
      return;
    }
    if(!draggingLoopEdge) return;
    const t = pxToTime(getEventX(e), canvas);
    if(draggingLoopEdge==='start'){ loopA = Math.min(t, loopB - 0.01); }
    else if(draggingLoopEdge==='end'){ loopB = Math.max(t, loopA + 0.01); }
    canvas.dispatchEvent(new Event('redraw')); onLoopChange && onLoopChange(getLoop());
  });
  // Handle mouseup for annotation move completion
  canvas.addEventListener('mouseup', e=>{ 
    if(movingAnnotations && originalLoopA!=null && originalLoopB!=null){
      const currentTime = pxToTime(getEventX(e), canvas);
      let offset = currentTime - moveStartTime;
      // Clamp offset to bounds
      if(originalLoopA + offset < 0) offset = -originalLoopA;
      if(originalLoopB + offset > duration) offset = duration - originalLoopB;
      // Notify commit (phase: 'commit') - only if there's a meaningful movement
      if(Math.abs(offset) > 0.01 && typeof onLoopAnnotationsMove === 'function'){
        onLoopAnnotationsMove({
          phase: 'commit',
          originalLoopA,
          originalLoopB,
          offset,
          newLoopA: loopA,
          newLoopB: loopB,
          altKey: e.altKey
        });
      } else if(typeof onLoopAnnotationsMove === 'function'){
        // Cancel if no meaningful move
        onLoopAnnotationsMove({ phase: 'cancel', originalLoopA, originalLoopB });
      }
      movingAnnotations = false;
      originalLoopA = null;
      originalLoopB = null;
      moveStartTime = null;
      lastPreviewOffset = 0;
      return;
    }
    if(draggingLoopEdge){ draggingLoopEdge=null; } 
  });
  canvas.addEventListener('mouseleave', ()=>{ 
    dragging=false; 
    // Also cancel any pending annotation move
    if(movingAnnotations){
      // Restore original loop position on cancel
      if(originalLoopA!=null) loopA = originalLoopA;
      if(originalLoopB!=null) loopB = originalLoopB;
      // Notify cancel
      if(typeof onLoopAnnotationsMove === 'function'){
        onLoopAnnotationsMove({ phase: 'cancel', originalLoopA, originalLoopB });
      }
      movingAnnotations = false;
      originalLoopA = null;
      originalLoopB = null;
      moveStartTime = null;
      lastPreviewOffset = 0;
      canvas.dispatchEvent(new Event('redraw'));
    }
  });
  canvas.addEventListener('click', e=>{ if(dragging || e.button!==0) return; const t=pxToTime(getEventX(e), canvas); const video=document.getElementById('video'); if(video && !isNaN(t)) video.currentTime=t; if(Array.isArray(annotationMarkers) && annotationMarkers.length && typeof onAnnotationSelect==='function'){ const tol=6*(window.devicePixelRatio||1); const xClick=timeToPx(t,canvas); let nearest=null, dist=Infinity; for(const a of annotationMarkers){ const x=timeToPx(a.time,canvas); const d=Math.abs(x-xClick); if(d<tol && d<dist){ nearest=a; dist=d; } } if(nearest) onAnnotationSelect(nearest); } });
  canvas.addEventListener('redraw', ()=> drawWaveform(canvas));
  const video=document.getElementById('video'); video && video.addEventListener('timeupdate', ()=> canvas.dispatchEvent(new Event('redraw')));
  // Scroll wheel zoom around cursor
  canvas.addEventListener('wheel', (e)=>{
    if(!duration){ return; }
    const deltaY = e.deltaY; // positive zoom out, negative zoom in
    const deltaX = e.deltaX; // horizontal pan when zoomed
    const rect = canvas.getBoundingClientRect();
    const x = (e.clientX - rect.left) * (canvas.width / rect.width);
    const focusTime = pxToTime(x, canvas);
    let spanStart = (zoomStart!=null? zoomStart : 0);
    let spanEnd = (zoomEnd!=null? zoomEnd : duration);
    let span = spanEnd - spanStart;
    let changed=false;
    if(Math.abs(deltaY) > 0){
      const factor = deltaY < 0 ? 0.85 : 1.15;
      let newSpan = span * factor;
      newSpan = Math.min(duration, Math.max(duration/2000, newSpan));
      const fRatio = (focusTime - spanStart)/span;
      let newStart = focusTime - fRatio*newSpan;
      let newEnd = newStart + newSpan;
      if(newStart < 0){ newStart = 0; newEnd = newSpan; }
      if(newEnd > duration){ newEnd = duration; newStart = duration - newSpan; }
      zoomStart = (newSpan >= duration*0.999)? null : newStart;
      zoomEnd = (zoomStart===null)? null : newEnd;
      changed=true;
    }
    if(zoomStart!=null && zoomEnd!=null && Math.abs(deltaX) > 0){
      spanStart = zoomStart; spanEnd = zoomEnd; span = spanEnd - spanStart;
      const shift = deltaX * (span / canvas.width); // pixel->time shift within zoom span
      let newStart = spanStart + shift;
      let newEnd = spanEnd + shift;
      if(newStart < 0){ newStart=0; newEnd=newStart+span; }
      if(newEnd > duration){ newEnd=duration; newStart=newEnd-span; }
      zoomStart=newStart; zoomEnd=newEnd; changed=true;
    }
    if(changed){ canvas.dispatchEvent(new Event('redraw')); drawOverview(); e.preventDefault(); }
  }, { passive:false });
}

export function zoomToLoop(){ if(loopA!=null && loopB!=null && loopB>loopA){ zoomStart=loopA; zoomEnd=loopB; const c=document.getElementById('waveCanvas'); c && c.dispatchEvent(new Event('redraw')); drawOverview(); }}
export function resetZoom(){ zoomStart=null; zoomEnd=null; const c=document.getElementById('waveCanvas'); c && c.dispatchEvent(new Event('redraw')); drawOverview(); }
export function isZoomActive(){ return zoomStart!=null && zoomEnd!=null; }
export function zoomAround(time, scaleFactor){
  if(!duration) return;
  let spanStart = (zoomStart!=null? zoomStart : 0);
  let spanEnd = (zoomEnd!=null? zoomEnd : duration);
  let span = spanEnd - spanStart;
  const newSpan = Math.min(duration, Math.max(duration/2000, span * scaleFactor));
  const rel = (time - spanStart)/span;
  let newStart = time - rel*newSpan; let newEnd = newStart + newSpan;
  if(newStart<0){ newStart=0; newEnd=newSpan; }
  if(newEnd>duration){ newEnd=duration; newStart=duration-newSpan; }
  if(newSpan >= duration*0.999){ zoomStart=null; zoomEnd=null; } else { zoomStart=newStart; zoomEnd=newEnd; }
  document.getElementById('waveCanvas')?.dispatchEvent(new Event('redraw'));
  drawOverview();
}

// Export zoom window info and coordinate conversion for external annotation drag logic
export function getZoomWindow(){ return { start: zoomStart, end: zoomEnd, duration }; }
export function canvasClientXToTime(canvas, clientX){
  const rect = canvas.getBoundingClientRect();
  const x = (clientX - rect.left) * (canvas.width / rect.width);
  return pxToTime(x, canvas);
}

function drawTimeTicks(ctx, canvas, spanStart, spanEnd, mid){
  const totalMs = (spanEnd - spanStart)*1000;
  // choose tick spacing (ms)
  const bases = [1,2,5,10,20,50,100,200,500,1000,2000,5000,10000,30000,60000];
  const targetPxPerTick = 70;
  const msPerPx = totalMs / canvas.width;
  let tickMs = bases[0];
  for(const b of bases){ if(b >= msPerPx * targetPxPerTick){ tickMs = b; break; } tickMs = b; }
  ctx.save();
  ctx.strokeStyle='rgba(255,255,255,0.15)';
  ctx.fillStyle='rgba(255,255,255,0.5)';
  ctx.lineWidth=1;
  ctx.font='10px system-ui';
  const firstTick = Math.ceil((spanStart*1000)/tickMs)*tickMs;
  for(let ms=firstTick; ms <= spanEnd*1000; ms+=tickMs){
    const t = ms/1000;
    const x = timeToPx(t, canvas);
    if(x < 0 || x > canvas.width) continue;
    ctx.beginPath();
    ctx.moveTo(x+0.5,0);
    ctx.lineTo(x+0.5, mid*0.15);
    ctx.stroke();
    // label every N ticks depending on density
    const label = formatTimeLabel(t);
    if(tickMs >= 500 || (ms / tickMs) % 2 === 0){
      ctx.fillText(label, x+3, 10);
    }
  }
  ctx.restore();
}

function formatTimeLabel(t){
  const m = Math.floor(t/60); const s = Math.floor(t%60); const ms = Math.floor((t*1000)%1000);
  if(m>0) return `${m}:${String(s).padStart(2,'0')}`;
  if(t < 10) return `${s}.${String(Math.floor(ms/100)).padStart(1,'0')}`;
  return `${s}`;
}
