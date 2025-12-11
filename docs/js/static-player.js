// ===== Auto Bar Generation: average interval of first 10 bars with tolerance =====
let barIntervalToleranceSeconds = 0.20; // default ±0.20s (adjustable via context menu)
function computeBarIntervals(bars){ const out=[]; for(let i=1;i<bars.length;i++){ out.push(bars[i].time - bars[i-1].time); } return out; }
function intervalsMean(arr){ return arr.reduce((a,b)=> a+b,0)/arr.length; }
function intervalsConsistent(intervals, tol){ if(!intervals.length) return false; const mean=intervalsMean(intervals); return intervals.every(iv=> Math.abs(iv-mean) <= tol); }
async function autoGenerateBarAnnotations(){
  const hash = window.__VIDEO_HASH__; if(!hash) return;
  const bars = currentAnnotations.filter(a=> a.note==='|' || a.note==='||').sort((a,b)=> a.time - b.time);
  try{ phLog('autoGenerateBarAnnotations.start', { barsCount: bars.length }); }catch(_){ }
  if(bars.length < 10){ alert('Need at least 10 bar annotations first.'); return; }
  const firstTen = bars.slice(0,10);
  const intervals = computeBarIntervals(firstTen);
  if(!intervalsConsistent(intervals, barIntervalToleranceSeconds)){
    alert('First 10 bar intervals not within ±'+barIntervalToleranceSeconds.toFixed(2)+'s of their mean. Adjust tolerance in context menu.');
    return;
  }
  const avg = intervalsMean(intervals);
  let lastBarTime = firstTen[9].time; const duration = getVideoDuration();
  const existingTimes = new Set(bars.map(b=> b.time)); let added=0;
  while(lastBarTime + avg < duration - 0.05){
    lastBarTime += avg;
    // Skip if near existing bar (within half tolerance)
    let dup=false; for(const t of existingTimes){ if(Math.abs(t - lastBarTime) <= barIntervalToleranceSeconds*0.5){ dup=true; break; } }
    if(dup) continue;
    await addAnnotation(hash, lastBarTime, '|'); existingTimes.add(lastBarTime); added++;
  }
  refreshAnnotations();
  try{ phLog('autoGenerateBarAnnotations.done', { added, avg: avg }); }catch(_){ }
  alert('Auto Bars added: '+added+' (avg '+avg.toFixed(2)+'s).');
}
function updateAutoBarButtonState(){
  const btn=document.getElementById('autoBarBtn'); if(!btn) return;
  const bars = currentAnnotations.filter(a=> a.note==='|' || a.note==='||').sort((a,b)=> a.time - b.time);
  if(bars.length < 10){ btn.disabled=true; btn.title='Need at least 10 bars to enable'; return; }
  const intervals = computeBarIntervals(bars.slice(0,10));
  const ok = intervalsConsistent(intervals, barIntervalToleranceSeconds);
  btn.disabled = !ok;
  btn.title = ok ? 'Auto-generate remaining bars (avg '+intervalsMean(intervals).toFixed(2)+'s)' : 'Intervals not within ±'+barIntervalToleranceSeconds.toFixed(2)+'s';
  // Debug: surface why auto-bar is disabled
  try{ console.debug('AutoBarState', { barsCount: bars.length, intervalsSample: intervals.slice(0,5), tol: barIntervalToleranceSeconds, ok }); }catch(_){}
}
// ===== Restored Annotation State & Refresh =====
let currentAnnotations=[]; let selectedAnnotationId=null;
function getFilters(){ const out={}; document.querySelectorAll('[data-annfilter]').forEach(el=>{ const k=el.getAttribute('data-annfilter'); if(!k) return; out[k]= el.checked!==false; }); return out; }
async function refreshAnnotations(){
  const hash=window.__VIDEO_HASH__;
  if(!hash){ currentAnnotations=[]; return; }
  try { const list = await dbLoadAnnotations(hash); currentAnnotations = Array.isArray(list)? list.slice().sort((a,b)=> a.time-b.time): []; } catch { currentAnnotations=[]; }
  updateAutoBarButtonState();
  const listEl=document.getElementById('annotationList'); if(listEl){
    const fn = window.renderAnnotationList || renderAnnotationList;
    fn(listEl, currentAnnotations, getFilters(), selectedAnnotationId);
  }
  try { setWaveformMarkers(currentAnnotations, getFilters(), selectedAnnotationId); if(typeof redrawWaveform==='function') redrawWaveform(); } catch {}
  // Sync to Tab editor if loaded
  if(window.__VEXTAB_REDO__ && typeof window.__VEXTAB_REDO__.setAnnotations==='function'){
    window.__VEXTAB_REDO__.setAnnotations(currentAnnotations);
  }
}

// Filter change handler - updates both annotation list and waveform
function handleFilterChange(){
  const listEl = document.getElementById('annotationList');
  const filters = getFilters();
  if(listEl){ renderAnnotationList(listEl, currentAnnotations, filters, selectedAnnotationId); }
  try { 
    setWaveformMarkers(currentAnnotations, filters, selectedAnnotationId);
    redrawWaveform();
  } catch(err) { console.warn('Filter update waveform error:', err); }
}

document.addEventListener('change', (e)=>{ 
  if(e.target && e.target.matches('[data-annfilter]')){ 
    handleFilterChange();
  } 
});

// All/None filter buttons
document.getElementById('annFilterAllBtn')?.addEventListener('click', ()=>{
  document.querySelectorAll('[data-annfilter]').forEach(el => { el.checked = true; });
  handleFilterChange();
});
document.getElementById('annFilterNoneBtn')?.addEventListener('click', ()=>{
  document.querySelectorAll('[data-annfilter]').forEach(el => { el.checked = false; });
  handleFilterChange();
});

// Static player script: media load, waveform, IndexedDB annotations.
// Hash fragment supports: name, hash, mode(=handle|fallback|library), optional media (blob URL) or src (fetchable URL).
function parseMediaFragment(){
  const hash = window.location.hash.startsWith('#') ? window.location.hash.slice(1) : window.location.hash;
  const out = { media:null, name:null, hash:null, mode:null, src:null };
  if(!hash) return out;
  const pairs = hash.split('&');
  for(const p of pairs){
    const [k,v] = p.split('=');
    if(!k) continue;
    const dec = v? decodeURIComponent(v):'';
    if(k==='media') out.media=dec;
    else if(k==='name') out.name=dec;
    else if(k==='hash') out.hash=dec;
    else if(k==='mode') out.mode=dec;
    else if(k==='src') out.src=dec;
  }
  return out;
}

function phLog(evt, payload){ try{ console.info('[PH]', new Date().toISOString(), evt, payload || {}); }catch(_){}}

// ========= Fretboard Geometry Helpers =========
// Compute relative widths for fret spaces (between successive frets) using 12-TET scale length ratios.
// We model the segment between fret n and n+1 as proportional to 2^(-n/12).
function computeFretWeights(maxFret){
  const weights=[]; // space 0 is nut -> fret1, etc., final space is fretN -> fretN+1 (virtual)
  for(let n=0; n<=maxFret; n++){ // we need maxFret+1 spaces so last fret has a sliver
    weights.push(Math.pow(2, -n/12));
  }
  return weights;
}

const MARKER_FRETS = new Set([3,5,7,9,12,15,17,19,21,24]);
// Unified orientation: string 1 = top (highest pitch), string 6 = bottom (lowest pitch).
// Legacy data (pre-unification) may have stored inverted numbering (top=6). We migrate once.
const ORIENTATION_FLAG_KEY_PREFIX = 'ph.static.orientation.migrated.'; // per hash flag
function migrateLegacyAnnotationOrientation(annotations){
  // Heuristic: assume legacy if any token contains a '6' but none contain '1'. If both present, skip.
  let has1=false, has6=false;
  const tokenRegex = /(\(|^)([^)]*)(\)|$)/;
  for(const a of annotations){
    if(!a.note) continue;
    const raw=a.note;
    const tokens = raw.startsWith('(')? raw.slice(1,-1).split('.') : (/^\d+\/\d+$/.test(raw)? [raw] : []);
    for(const t of tokens){
      const m=t.match(/^(\d+)\/(\d+)$/); if(!m) continue;
      const s=Number(m[2]); if(s===1) has1=true; if(s===6) has6=true;
    }
  }
  if(has1 && has6){ return false; } // mixed or already migrated
  if(has1 && !has6){ return false; } // already correct orientation
  if(!has6){ return false; } // no tokens to migrate
  // Perform migration: flip all note/chord tokens string numbers s -> 7 - s
  const updates=[];
  for(const a of annotations){
    if(!a.note) continue;
    if(/^\d+\/\d+$/.test(a.note)){
      const m=a.note.match(/^(\d+)\/(\d+)$/); if(m){ const fret=m[1]; const s=Number(m[2]); const newS=7 - s; updates.push({ id:a.id, note:`${fret}/${newS}` }); }
    } else if(/^\(.*\)$/.test(a.note)){
      const inner=a.note.slice(1,-1); const parts=inner.split('.'); const newParts=parts.map(p=>{ const m=p.match(/^(\d+)\/(\d+)$/); if(!m) return p; const fret=m[1]; const s=Number(m[2]); return `${fret}/${7 - s}`; });
      updates.push({ id:a.id, note:`(${newParts.join('.')})` });
    }
  }
  return updates;
}
// Place dot markers centered vertically between strings 3 & 4 and horizontally within the fret cell.
function placeFretMarkers(root, maxFret){
  if(!root) return;
  // Defer to next frame to ensure layout calculations are correct.
  requestAnimationFrame(()=>{
    root.querySelectorAll('.fret-marker').forEach(m=> m.remove());
    MARKER_FRETS.forEach(f=>{
      if(f>maxFret) return;
      const cell3 = root.querySelector(`.fret[data-string="3"][data-fret="${f}"]`);
      const cell4 = root.querySelector(`.fret[data-string="4"][data-fret="${f}"]`);
      if(!cell3 || !cell4) return;
      const r3 = cell3.getBoundingClientRect();
      const r4 = cell4.getBoundingClientRect();
      const hostRect = root.getBoundingClientRect();
      const top = ((r3.bottom + r4.top) / 2) - hostRect.top;
      const left = (r3.left + r3.width/2) - hostRect.left;
      const mk=document.createElement('div');
      mk.className='fret-marker centered' + (f===12 ? ' octave' : '');
      mk.style.position='absolute';
      mk.style.left=left+'px';
      mk.style.top=top+'px';
      mk.setAttribute('data-fret-marker', String(f));
      root.appendChild(mk);
    });
  });
}

// Install a ResizeObserver so markers follow size changes (drag resize, window resize, orientation changes).
function attachFretboardMarkerAutoFollow(root, maxFret){
  if(!root) return;
  // Ensure positioning context
  if(getComputedStyle(root).position === 'static'){
    root.style.position='relative';
  }
  // Avoid duplicating observers
  if(root.__markerResizeObs){
    root.__markerResizeObs.disconnect();
  }
  const ro = new ResizeObserver(()=> placeFretMarkers(root, maxFret));
  ro.observe(root);
  root.__markerResizeObs = ro;
  // Also re-place immediately (first layout pass already handled in builder but safe)
  placeFretMarkers(root, maxFret);
}

function stubFretboardInteractive() {
  const root = document.getElementById('fretboardInteractive');
  if (!root) return;
  root.innerHTML = '';
  const STRINGS = 6;
  const maxFret = parseInt(document.getElementById('fretCountSelect').value, 10);
  // Progressive fret widths using geometric weights
  const weights = computeFretWeights(maxFret); // length maxFret+1
  const gridTemplate = weights.map(w=> w.toFixed(5)+'fr').join(' ');
  const rows = [];
  for (let visual = 1; visual <= STRINGS; visual++) {
    const displayString = visual; // top=1 bottom=6
    const row = document.createElement('div');
    row.className = 'fret-row';
    row.dataset.string = String(displayString);
    row.style.display = 'grid';
    row.style.gridTemplateColumns = gridTemplate;
    for (let f = 0; f <= maxFret; f++) {
      const cell = document.createElement('div');
      cell.className = 'fret' + (f === 0 ? ' zero' : '');
      cell.dataset.string = String(displayString);
      cell.dataset.fret = String(f);
  // No explicit fret number label; just interactive cell
      cell.addEventListener('click', (e) => {
        e.stopPropagation();
        const string = cell.dataset.string;
        const isSelected = cell.classList.contains('selected');
        const fretRow = cell.parentElement;
        // Ctrl+click: add to selection (chord), but only one per string
        if (e.ctrlKey || e.metaKey) {
          // Deselect any other selected fret on this string
          for (const sib of fretRow.children) {
            if (sib !== cell) sib.classList.remove('selected');
          }
          // Toggle this cell
          if (isSelected) {
            cell.classList.remove('selected');
          } else {
            cell.classList.add('selected');
          }
        } else {
          // Normal click: clear all selections, select only this cell
          const root = cell.closest('.fretboard-pane');
          if (root) root.querySelectorAll('.fret.selected').forEach(f => f.classList.remove('selected'));
          cell.classList.add('selected');
        }
        // Reset manual override and update preview immediately when selection changes
        try{ previewManualOverride = false; if(typeof updatePreview === 'function') updatePreview(); }catch(_){}
        // Direct annotation insert (single note) when not chord-building (i.e., no ctrl/meta)
        if(!(e.ctrlKey || e.metaKey)){
          (async ()=>{
            const hash = window.__VIDEO_HASH__;
            if(!hash) return;
            let t = currentTimestamp(true);
            // Snap-to-grid if enabled and grid lines present
            try {
              if(typeof SnapGridController !== 'undefined' && SnapGridController.enabled && SnapGridController.gridLines && SnapGridController.gridLines.length){
                const snapped = SnapGridController.nearestGridTime(t);
                if(snapped != null) t = snapped;
              }
            } catch(_){ }
            const note = `${cell.dataset.fret}/${cell.dataset.string}`;
            try {
              await addAnnotation(hash, t, note);
              // Visual feedback flash
              cell.classList.add('flash');
              setTimeout(()=> cell.classList.remove('flash'), 320);
              try{ phLog('ui.fretboard.directAdd', { fret:Number(cell.dataset.fret), string:Number(cell.dataset.string), time:t, snapped: t!==currentTimestamp(true) }); }catch(_){ }
              refreshAnnotations();
            } catch(err){ console.warn('Direct annotation add failed', err); }
          })();
        }
      });
      row.appendChild(cell);
    }
    rows.push(row);
  }
  // Append rows in order: display string 1 (top) to 6 (bottom)
  for (const r of rows) root.appendChild(r);
  // Place markers with progressive spacing
  attachFretboardMarkerAutoFollow(root, maxFret);
}

// Build non-interactive playback fretboard (for highlighting notes as they play)
function buildPlaybackFretboard(){
  const root = document.getElementById('fretboardPlayback');
  if(!root) return;
  root.innerHTML='';
  const STRINGS=6;
  const maxFret = parseInt(document.getElementById('fretCountSelect').value, 10);
  const weights = computeFretWeights(maxFret);
  const gridTemplate = weights.map(w=> w.toFixed(5)+'fr').join(' ');
  // We build same grid but no click handlers; cells get data attributes
  for(let visual=1; visual<=STRINGS; visual++){
    const displayString = visual; // top=1 bottom=6
    const row=document.createElement('div');
    row.className='fret-row';
    row.dataset.string=String(displayString);
    row.style.display='grid';
    row.style.gridTemplateColumns=gridTemplate;
    for(let f=0; f<=maxFret; f++){
      const cell=document.createElement('div');
      cell.className='fret'+(f===0?' zero':'');
      cell.dataset.string=String(displayString);
      cell.dataset.fret=String(f);
      // Playback highlight layering: we add an inner span for glow & duration
      const inner=document.createElement('span'); inner.className='pb-fret-inner'; inner.style.display='block'; inner.style.width='100%'; inner.style.height='100%';
      cell.appendChild(inner);
      row.appendChild(cell);
    }
    root.appendChild(row);
  }
  placeFretMarkers(root, maxFret);
  attachFretboardMarkerAutoFollow(root, maxFret);
}

function initVideo(name){
  const videoEl = document.getElementById('video');
    // Set the navigation title for the video
    const navTitle = document.querySelector('[data-bind="filename"]');
  if(navTitle) navTitle.textContent = name || '(no file loaded)';
  if(!videoEl) return;
  if(name){
    // In true static context we can't auto load local arbitrary path; user will be prompted.
    // Provide a file picker to associate actual Blob URL.
    videoEl.removeAttribute('src');
  }
}

function attachControls(){
  const playBtn = document.getElementById('playPauseToggle');
  const stopBtn = document.getElementById('stopBtn');
  const speedSlider = document.getElementById('speedSlider');
  const speedVal = document.getElementById('speedVal');
  const videoEl = document.getElementById('video');

  playBtn?.addEventListener('click',()=>{
    if(!videoEl.src){ alert('No video source. Use picker below.'); return; }
    if(videoEl.paused) videoEl.play(); else videoEl.pause();
    playBtn.innerHTML = videoEl.paused ? '<i class="bi bi-play-fill"></i>' : '<i class="bi bi-pause-fill"></i>';
    try{ phLog('ui.playToggle', { paused: videoEl.paused }); }catch(_){ }
  });
  stopBtn?.addEventListener('click',()=>{ videoEl.pause(); videoEl.currentTime=0; playBtn.innerHTML='<i class="bi bi-play-fill"></i>'; });
  speedSlider?.addEventListener('input',()=>{ const v=parseFloat(speedSlider.value); if(videoEl) videoEl.playbackRate=v; speedVal.textContent=v.toFixed(2); });

  // Left click toggles play/pause; right click inserts PLACEHOLDER annotation
  if(videoEl){
    videoEl.addEventListener('click', ()=>{
      if(!videoEl.src) return;
      if(videoEl.paused){ videoEl.play().catch(()=>{}); playBtn && (playBtn.innerHTML='<i class="bi bi-pause-fill"></i>'); }
      else { videoEl.pause(); playBtn && (playBtn.innerHTML='<i class="bi bi-play-fill"></i>'); }
    });
    videoEl.addEventListener('contextmenu', e=> e.preventDefault());
    videoEl.addEventListener('mousedown', async (e)=>{
      if(e.button === 2){ // right click
        e.preventDefault();
        const hash=window.__VIDEO_HASH__;
        if(hash){ await addAnnotation(hash, videoEl.currentTime, 'PLACEHOLDER'); }
        try{ phLog('ui.video.rightClickPlaceholder', { time: videoEl.currentTime }); }catch(_){ }
      }
    });
  }
}

// ================= Help / Overview Modal & Context Menu =================
function setupHelpSystem(){
  const helpModal = document.getElementById('helpModal');
  const body = document.getElementById('helpModalBody');
  const sectionSelect = document.getElementById('helpSectionSelect');
  const contextMenu = document.getElementById('appContextMenu');
  function showHelp(section){
    if(!helpModal) return;
    helpModal.classList.remove('d-none');
    if(section){ activateSection(section); }
    trapFocus();
  }
  function hideHelp(){ if(helpModal) helpModal.classList.add('d-none'); releaseFocus(); }
  function activateSection(section){
    body?.querySelectorAll('[data-help-section]')?.forEach(sec=>{
      sec.classList.toggle('d-none', sec.getAttribute('data-help-section') !== section);
    });
    if(sectionSelect) sectionSelect.value = section;
  }
  function toggleHelp(){ if(helpModal?.classList.contains('d-none')) showHelp(sectionSelect?.value||'overview'); else hideHelp(); }
  // Focus trapping (lightweight)
  let prevActive=null;
  function trapFocus(){ prevActive=document.activeElement; const firstBtn=helpModal.querySelector('button,select'); firstBtn && firstBtn.focus(); }
  function releaseFocus(){ if(prevActive) try{ prevActive.focus(); }catch(_){} }
  sectionSelect?.addEventListener('change', e=> activateSection(e.target.value));
  document.getElementById('helpCloseBtn')?.addEventListener('click', hideHelp);
  document.getElementById('helpNavLink')?.addEventListener('click', (e)=>{ e.preventDefault(); showHelp('overview'); });
  document.getElementById('mHelpBtn')?.addEventListener('click', ()=> showHelp('overview'));
  // ESC closes
  window.addEventListener('keydown', e=>{ if(e.key==='Escape' && !helpModal.classList.contains('d-none')){ hideHelp(); }});
  // Keyboard: ? or h opens help (global)
  window.addEventListener('keydown', e=>{
    if(['INPUT','TEXTAREA'].includes(document.activeElement?.tagName)) return;
    if(e.key==='?' || e.key.toLowerCase()==='h'){ if(e.shiftKey || e.key.toLowerCase()==='h'){ e.preventDefault(); toggleHelp(); }}
  });
  // Backdrop click close
  helpModal?.addEventListener('mousedown', e=>{ if(e.target===helpModal){ hideHelp(); }});
  // Settings menu toggle (from toolbar button instead of right-click)
  const settingsBtn = document.getElementById('settingsMenuBtn');
  function showSettingsMenu(){
    if(!contextMenu || !settingsBtn) return;
    const btnRect = settingsBtn.getBoundingClientRect();
    contextMenu.classList.remove('d-none');
    // Position above the button (since it's in the footer)
    const menuHeight = contextMenu.offsetHeight || 300;
    const left = Math.max(4, Math.min(window.innerWidth - 230, btnRect.left));
    const top = Math.max(4, btnRect.top - menuHeight - 4);
    contextMenu.style.left = left + 'px';
    contextMenu.style.top = top + 'px';
  }
  function hideContext(){ contextMenu && contextMenu.classList.add('d-none'); }
  function toggleSettingsMenu(){
    if(contextMenu?.classList.contains('d-none')){
      showSettingsMenu();
    } else {
      hideContext();
    }
  }
  settingsBtn?.addEventListener('click', e=>{
    e.stopPropagation();
    toggleSettingsMenu();
  });
  window.addEventListener('mousedown', e=>{ if(contextMenu && !contextMenu.classList.contains('d-none')){ if(!contextMenu.contains(e.target)){ hideContext(); }} });
  window.addEventListener('blur', hideContext);
  window.addEventListener('scroll', hideContext, true);
  contextMenu?.querySelectorAll('[data-help-open]')?.forEach(item=>{
    item.addEventListener('click', ()=>{ const sec=item.getAttribute('data-help-open'); hideContext(); showHelp(sec); });
  });
  contextMenu?.querySelectorAll('[data-help-close]')?.forEach(item=> item.addEventListener('click', hideContext));
  // Initial default
  activateSection('overview');
}

// ========== Split Divider Drag Resize (definition) ==========
function initSplitDrag(){
  const divider = document.getElementById('splitDivider');
  const container = document.getElementById('playerSplit');
  if(!divider || !container) return;
  let dragging=false, startX=0, startLeftWidth=0;
  function currentLeftWidth(){
    const cs = getComputedStyle(container);
    const raw = cs.getPropertyValue('--left-width').trim();
    if(/px$/.test(raw)) return parseFloat(raw);
    if(/%$/.test(raw)){ const pct=parseFloat(raw); return (container.getBoundingClientRect().width * pct/100); }
    return container.querySelector('.player-left')?.getBoundingClientRect().width || 300;
  }
  divider.addEventListener('mousedown', (e)=>{
    e.preventDefault(); dragging=true; startX=e.clientX; startLeftWidth=currentLeftWidth(); document.body.classList.add('ph-noselect');
  });
  window.addEventListener('mousemove', (e)=>{
    if(!dragging) return;
    const dx=e.clientX - startX;
    const total=container.getBoundingClientRect().width;
    const newLeft = Math.max(140, Math.min(total-240, startLeftWidth + dx));
    container.style.setProperty('--left-width', newLeft + 'px');
  });
  window.addEventListener('mouseup', ()=>{ if(dragging){ dragging=false; document.body.classList.remove('ph-noselect'); } });
  divider.addEventListener('keydown',(e)=>{
    if(['ArrowLeft','ArrowRight'].includes(e.key)){
      e.preventDefault(); const total=container.getBoundingClientRect().width; const cur=currentLeftWidth(); const delta=e.key==='ArrowLeft'? -20:20; const newLeft=Math.max(140, Math.min(total-240, cur+delta)); container.style.setProperty('--left-width', newLeft + 'px');
    }
  });
  divider.addEventListener('dblclick',()=>{ const total=container.getBoundingClientRect().width; const half=Math.round(total*0.5); container.style.setProperty('--left-width', half + 'px'); });
}

// Import library DB helpers (used when mode=handle)
import { openLibraryDB, getHandleByName } from './static-library.js';
// Waveform module imported via versioned filename to avoid stale caching of prior exports.
import { renderWaveform, enableLoopSelection, getLoop, setWaveformMarkers, zoomToLoop, resetZoom, isZoomActive, getZoomWindow, canvasClientXToTime, attachOverviewCanvas, setBatchMovePreview, clearBatchMovePreview } from './static-waveform.js';
import { initAnnotationDB, computeVideoHashStreaming, registerVideo, loadAnnotations as dbLoadAnnotations, addAnnotation, updateAnnotation, deleteAnnotation, renderAnnotationList, subscribe as annSubscribe, filterAnnotations, batchUpdateAnnotations } from './static-annotations.js';

// Helper to trigger waveform canvas redraw
function redrawWaveform(){
  const canvas = document.getElementById('waveCanvas');
  if(canvas) canvas.dispatchEvent(new Event('redraw'));
}

// ========== Modal Fretboard Editing Logic ==========
// State for current modal edit/create
let modalState = { annotation: null, createTimestamp: null };
let resumeOnModalClose = false; // tracks if playback should resume after closing creation/edit modals
function pauseForModal(){
  const video = document.getElementById('video');
  if(video && !video.paused){
    resumeOnModalClose = true;
    video.pause();
  } else {
    resumeOnModalClose = false;
  }
}
function showFretboardModal(annotation, create=true) {
  modalState.annotation = annotation || null;
  if(!annotation && create){ modalState.createTimestamp = currentTimestamp(true); } else { modalState.createTimestamp = null; }
  const modal = document.getElementById('fretboardModal');
  const fb = document.getElementById('fretboardModalInteractive');
  if (!modal || !fb) return;
  fb.innerHTML = '';
  const STRINGS = 6;
  const maxFret = parseInt(document.getElementById('fretCountSelect').value, 10);
  const weights = computeFretWeights(maxFret);
  const gridTemplate = weights.map(w=> w.toFixed(5)+'fr').join(' ');
  const rows = [];
  for (let visual = 1; visual <= STRINGS; visual++) {
    const displayString = visual; // top=1 bottom=6
    const row = document.createElement('div');
    row.className = 'fret-row';
    row.dataset.string = String(displayString);
    row.style.display = 'grid';
    row.style.gridTemplateColumns = gridTemplate;
    for (let f = 0; f <= maxFret; f++) {
      const cell = document.createElement('div');
      cell.className = 'fret' + (f === 0 ? ' zero' : '');
      cell.dataset.string = String(displayString);
      cell.dataset.fret = String(f);
      cell.addEventListener('click', (e) => {
        e.stopPropagation();
        const isSelected = cell.classList.contains('selected');
        const fretRow = cell.parentElement;
        if (e.ctrlKey || e.metaKey) {
          for (const sib of fretRow.children) {
            if (sib !== cell) sib.classList.remove('selected');
          }
          if (isSelected) {
            cell.classList.remove('selected');
          } else {
            cell.classList.add('selected');
          }
        } else {
          const root = cell.closest('.fretboard-pane');
          if (root) root.querySelectorAll('.fret.selected').forEach(f => f.classList.remove('selected'));
          cell.classList.add('selected');
        }
        // Update preview immediately when selection changes
        try{ if(typeof updatePreview === 'function') updatePreview(); }catch(_){}
      });
      // Double-click: immediately save this single note (creation or edit) and close modal
      cell.addEventListener('dblclick', async (e) => {
        e.stopPropagation();
        // Ensure only this cell is selected
        const rootPane = cell.closest('.fretboard-pane');
        if (rootPane) rootPane.querySelectorAll('.fret.selected').forEach(el => { if (el !== cell) el.classList.remove('selected'); });
        cell.classList.add('selected');
  const fret = cell.dataset.fret;
  const displayString = Number(cell.dataset.string); // same numbering stored directly
  const note = `${fret}/${displayString}`;
        if (!modalState.annotation) {
          // Creation flow
          const t = modalState.createTimestamp != null ? modalState.createTimestamp : currentTimestamp(true);
          const hash = window.__VIDEO_HASH__;
          if (hash) {
            try {
              // Combine duration (if any) with note into single token
              const durationVal=(document.querySelector('#nbDurationGroup input[type=radio]:checked')||{}).value||'';
              const dottedOn = (document.getElementById('nbDurDotted') && document.getElementById('nbDurDotted').checked) || false;
              const durationTok = durationVal? ':'+durationVal+(dottedOn?'d':'') : '';
              const combined = durationTok ? (durationTok + ' ' + note) : note;
              await addAnnotation(hash, t, combined);
            } catch(err){ console.warn('Add annotation failed (dblclick)', err); }
          }
        } else {
          // Editing existing annotation
          try {
            const durationVal=(document.querySelector('#nbDurationGroup input[type=radio]:checked')||{}).value||'';
            const dottedOn = (document.getElementById('nbDurDotted') && document.getElementById('nbDurDotted').checked) || false;
            const durationTok = durationVal? ':'+durationVal+(dottedOn?'d':'') : '';
            const combined = durationTok ? (durationTok + ' ' + note) : note;
            await updateAnnotation(modalState.annotation.id, { note: combined });
          } catch(err){ console.warn('Update annotation failed (dblclick)', err); }
        }
        hideFretboardModal();
        try { await refreshAnnotations(); } catch(err){ console.warn('Refresh failed after dblclick save', err); }
      });
      row.appendChild(cell);
    }
    rows.push(row);
  }
  for (const r of rows) fb.appendChild(r);
  attachFretboardMarkerAutoFollow(fb, maxFret);
  // Reset articulation builder UI
  const bendWrap = document.getElementById('nbBendTargetWrap'); if(bendWrap) bendWrap.style.display='none';
  const bendTarget = document.getElementById('nbBendTarget'); if(bendTarget) bendTarget.value='';
  const mutedCb = document.getElementById('nbMuted'); if(mutedCb) mutedCb.checked=false;
  document.querySelectorAll('#nbDurationGroup input[type=radio]').forEach(r=>{ if(r.value==='') r.checked=true; });
  const dotted = document.getElementById('nbDurDotted'); if(dotted) dotted.checked=false;
  document.querySelectorAll('#nbArticGroup input[type=radio]').forEach(r=>{ if(r.value==='') r.checked=true; });
  document.querySelectorAll('#nbAttackGroup input[type=radio]').forEach(r=>{ if(r.value==='') r.checked=true; });
  const previewInput = document.getElementById('nbPreviewInput'); if(previewInput) previewInput.value='';
  let previewManualOverride=false; let lastAutoToken='';
  function currentSelection(){ const sel=fb.querySelectorAll('.fret.selected'); return Array.from(sel).map(c=>({ fret:Number(c.dataset.fret), string:Number(c.dataset.string) })); }
  function buildNoteToken(){
    const sel=currentSelection(); if(!sel.length) return '';
    if(sel.length>1){ // chord group (ignore articulations for now)
      return '('+sel.map(s=> s.fret+'/'+s.string).join('.')+')';
    }
    const {fret,string} = sel[0];
    const muted=mutedCb && mutedCb.checked;
    if(muted) return 'X/'+string;
    const artic = (document.querySelector('#nbArticGroup input[type=radio]:checked')||{}).value || '';
    const attack = (document.querySelector('#nbAttackGroup input[type=radio]:checked')||{}).value || '';
    let token='';
    if(artic==='b'){ const tgt = bendTarget && bendTarget.value? bendTarget.value.trim():''; if(tgt){ token = fret+'b'+tgt + attack + '/' + string; } else { token = fret + attack + '/' + string; } }
    else { token = fret + artic + attack + '/' + string; }
    return token;
  }
  function updatePreview(){
    if(!previewInput) return;
    const auto=buildNoteToken(); lastAutoToken=auto;
    // Prepend selected duration if present
    const durationVal=(document.querySelector('#nbDurationGroup input[type=radio]:checked')||{}).value||'';
    const dottedOn = (document.getElementById('nbDurDotted') && document.getElementById('nbDurDotted').checked) || false;
    const durationTok = durationVal? ':'+durationVal+(dottedOn?'d':'') : '';
    const composed = durationTok ? (durationTok + ' ' + (auto || '(select a fret)')) : (auto || '(select a fret)');
    if(!previewManualOverride || !previewInput.value.trim() || previewInput.value===lastAutoToken || previewInput.value==='(select a fret)'){
      previewInput.value = composed;
    }
  }
  fb.addEventListener('click', updatePreview);
  fb.addEventListener('dblclick', updatePreview);
  previewInput?.addEventListener('input',()=>{ previewManualOverride=true; });
  document.getElementById('nbArticGroup')?.addEventListener('change', (e)=>{ const v=(e.target&&e.target.value)||''; if(bendWrap) bendWrap.style.display= v==='b' ? 'flex':'none'; updatePreview(); });
  document.getElementById('nbAttackGroup')?.addEventListener('change', updatePreview);
  document.getElementById('nbDurationGroup')?.addEventListener('change', updatePreview);
  dotted?.addEventListener('change', updatePreview);
  bendTarget?.addEventListener('input', updatePreview);
  mutedCb?.addEventListener('change', updatePreview);
  // Initial preview update
  try{ updatePreview(); }catch(_){}
  const insertBtn=document.getElementById('nbInsertBtn');
  if(insertBtn){ insertBtn.onclick= async ()=>{
      const autoToken=buildNoteToken(); const manual=(previewInput? previewInput.value.trim(): '');
      const noteToken = (previewManualOverride && manual && manual!=='(select a fret)') ? manual : autoToken;
      if(!noteToken) return;
      const durationVal=(document.querySelector('#nbDurationGroup input[type=radio]:checked')||{}).value||'';
      const dottedOn = (document.getElementById('nbDurDotted') && document.getElementById('nbDurDotted').checked) || false;
      const durationTok = durationVal? ':'+durationVal+(dottedOn?'d':'') : '';
      const combined = durationTok ? (durationTok + ' ' + noteToken) : noteToken;
      if(!modalState.annotation){
        const t = modalState.createTimestamp != null ? modalState.createTimestamp : currentTimestamp(true);
        const hash=window.__VIDEO_HASH__;
        if(hash){ await addAnnotation(hash, t, combined); }
      } else {
        // Editing existing: replace with combined token
        await updateAnnotation(modalState.annotation.id, { note: combined });
      }
      try{ phLog('ui.fretboard.insert', { created: !modalState.annotation, note: combined }); }catch(_){ }
      hideFretboardModal(); refreshAnnotations();
    };
  }
  if (annotation && annotation.note) {
    let notes = [];
    if (/^\(.*\)$/.test(annotation.note)) {
      notes = annotation.note.slice(1, -1).split('.');
    } else if (/^\d+\/\d+$/.test(annotation.note)) {
      notes = [annotation.note];
    }
    for (const n of notes) {
      const [fret, stringNum] = n.split('/').map(Number);
      const sel = fb.querySelector(`.fret[data-string="${stringNum}"][data-fret="${fret}"]`);
      if (sel) sel.classList.add('selected');
    }
    try{ previewManualOverride = false; if(typeof updatePreview === 'function') updatePreview(); }catch(_){}
  }
  modal.classList.remove('d-none');
  pauseForModal();
}
function hideFretboardModal() {
  modalState.annotation = null; modalState.createTimestamp=null;
  const modal = document.getElementById('fretboardModal');
  if (modal) modal.classList.add('d-none');
  if(resumeOnModalClose){ const video=document.getElementById('video'); video && video.play().catch(()=>{}); }
  resumeOnModalClose = false;
}

// Outside click & ESC dismissal for fretboard modal
function installFretboardModalDismiss(){
  const modal = document.getElementById('fretboardModal');
  if(!modal) return;
  // Avoid duplicate listeners
  if(!modal.__dismissInstalled){
    document.addEventListener('mousedown', (e)=>{
      if(modal.classList.contains('d-none')) return; // hidden
      // Ignore clicks inside card content only; backdrop closes
      const card = modal.querySelector('.card');
      if(card && card.contains(e.target)) return;
      hideFretboardModal();
    });
    window.addEventListener('keydown', (e)=>{
      if(e.key === 'Escape'){ if(!modal.classList.contains('d-none')){ hideFretboardModal(); } }
    });
    modal.__dismissInstalled = true;
  }
}

// Chord Text Modal (global)
function openChordTextModal(){
  const modal=document.getElementById('chordTextModal'); if(!modal) return;
  modal.classList.remove('d-none');
  const inp=document.getElementById('chordTextInput'); if(inp){ inp.value=''; setTimeout(()=> inp.focus(),50); }
  pauseForModal();
}
function closeChordTextModal(){
  const modal=document.getElementById('chordTextModal'); if(modal) modal.classList.add('d-none');
  if(resumeOnModalClose){ const video=document.getElementById('video'); video && video.play().catch(()=>{}); }
  resumeOnModalClose=false;
}
document.getElementById('chordTextModalClose')?.addEventListener('click', closeChordTextModal);
document.getElementById('chordTextCancel')?.addEventListener('click', closeChordTextModal);
document.getElementById('chordTextSave')?.addEventListener('click', async ()=>{
  const inp=document.getElementById('chordTextInput'); if(!inp) return; const raw=inp.value.trim(); if(!raw){ closeChordTextModal(); return; }
  const template='$.Times-14-bold.<CHORD>$'; const note=template.replace('<CHORD>', raw);
  const hash=window.__VIDEO_HASH__; if(hash){ const t=currentTimestamp(true); try { await addAnnotation(hash, t, note); } catch(err){ console.warn('Chord text add failed', err); } }
  closeChordTextModal();
  try { await refreshAnnotations(); } catch(err){ console.warn('Refresh failed after chord text save', err); }
});

function getModalFretboardSelection() {
  const fb = document.getElementById('fretboardModalInteractive');
  if (!fb) return [];
  const selected = fb.querySelectorAll('.fret.selected');
  // Return array of {string, fret}
  return Array.from(selected).map(cell => ({
    string: Number(cell.dataset.string), // display numbering (top=1)
    fret: Number(cell.dataset.fret)
  }));
}

// Modal event handlers
document.getElementById('fretboardModalClose')?.addEventListener('click', hideFretboardModal);
document.getElementById('fretboardModalCancel')?.addEventListener('click', hideFretboardModal);
document.getElementById('fretboardModalSave')?.addEventListener('click', async () => {
  const sel = getModalFretboardSelection();
  let note = '';
  if (sel.length === 1) {
    // Use builder token if present
    const previewInput = document.getElementById('nbPreviewInput');
    if(previewInput){
      const built = previewInput.value.trim();
      if(built && built!=='(select a fret)') note=built; else note=`${sel[0].fret}/${sel[0].string}`;
    } else { note = `${sel[0].fret}/${sel[0].string}`; }
  }
  else if (sel.length > 1) { note = '(' + sel.map(n => `${n.fret}/${n.string}`).join('.') + ')'; }
  if (!modalState.annotation) {
    // Creation flow
    if(note){ const t = modalState.createTimestamp != null ? modalState.createTimestamp : currentTimestamp(true); const hash=window.__VIDEO_HASH__; if(hash){ await addAnnotation(hash, t, note); } }
  } else {
    // Editing existing
    if(note){ await updateAnnotation(modalState.annotation.id, { note }); }
  }
  hideFretboardModal();
});

// Patch annotation list after render to add double-click for modal
const origRenderAnnotationList = renderAnnotationList;
function renderAnnotationListWithModal(listEl, annotations, filters, selectedId) {
  origRenderAnnotationList(listEl, annotations, filters, selectedId);
  // Add double-click handler for modal editing
  if (!listEl) return;
  listEl.querySelectorAll('li').forEach(li => {
    li.addEventListener('dblclick', () => {
      const id = li.dataset.id;
      const ann = (currentAnnotations || []).find(a => String(a.id) === String(id));
      if (ann) showFretboardModal(ann);
    });
  });
}
// Override global
window.renderAnnotationList = renderAnnotationListWithModal;


// Loader: prefer stored FileSystemFileHandle (mode=handle); library URL (mode=library); fallback to blob URL (mode=fallback)
async function loadVideo(meta){
  const { media, name, hash: preHash, mode, src } = meta;
  const videoEl = document.getElementById('video');
  const waveCanvas = document.getElementById('waveCanvas');
  const navTitle = document.querySelector('[data-bind="filename"]');
  if(navTitle) navTitle.textContent = name || '(no file loaded)';
  if(!videoEl || (!name && !media && !src)) return;
  const statusEl=document.getElementById('status');
  try {
    try{ phLog('loadVideo.start', { meta }); }catch(_){ }
    let fileLike = null;
    if(mode === 'handle' && name){
      statusEl && (statusEl.textContent='Opening handle…');
      await openLibraryDB();
      const handle = await getHandleByName(name);
      if(handle){
        try {
          // Passive context: DO NOT call requestPermission directly (requires user activation).
          let perm = 'unknown';
          if(handle.queryPermission){
            try { perm = await handle.queryPermission({ mode:'read' }); } catch(_){ perm='unknown'; }
          }
          // If already granted, proceed normally.
          if(perm === 'granted'){
            fileLike = await handle.getFile();
          } else {
            // Try direct getFile (may succeed if implicitly allowed). If it fails, provide interactive button.
            try {
              fileLike = await handle.getFile();
            } catch(errImmediate){
              console.warn('Direct getFile without activation failed', errImmediate);
              if(statusEl){
                statusEl.textContent = 'Permission required';
              }
              showPermissionAccessModal(handle, { media, name, preHash, mode });
              return; // Defer remainder until user clicks button.
            }
          }
        } catch(e){
          console.warn('Handle access sequence failed', e);
          statusEl && (statusEl.innerHTML='Access blocked. <a href="./index.html" class="link-light">Re-pick file</a>');
          return; // abort load flow
        }
      } else {
        statusEl && (statusEl.textContent='Handle not found; pick again');
      }
    }
    // Library mode: fetch from source URL
    if(!fileLike && mode === 'library' && src){
      statusEl && (statusEl.textContent='Loading from library…');
      const response = await fetch(src);
      if(!response.ok) throw new Error('Failed to fetch library file');
      const blob = await response.blob();
      fileLike = new File([blob], name || 'media', { type: blob.type || 'video/mp4' });
    }
    if(!fileLike && media){
      statusEl && (statusEl.textContent='Fetching blob…');
      const blob = await fetch(media).then(r=> r.blob());
      fileLike = new File([blob], name || 'media', { type: blob.type || 'video/mp4' });
    }
    if(!fileLike){ return; }
    const objectUrl = URL.createObjectURL(fileLike);
    videoEl.autoplay = false;
    videoEl.src = objectUrl;
    videoEl.pause();
    videoEl.currentTime = 0;
    const playBtn=document.getElementById('playPauseToggle');
    playBtn && (playBtn.innerHTML='<i class="bi bi-play-fill"></i>');
  if(waveCanvas) await renderWaveform(fileLike, waveCanvas);
  // Attach overview canvas once waveform peaks & duration are available
  const overview = document.getElementById('waveOverviewCanvas');
  if(overview){ attachOverviewCanvas(overview); }
    if(preHash){
      try{ phLog('loadVideo.registerExistingHash', { preHash }); }catch(_){ }
      window.__VIDEO_HASH__ = preHash;
      statusEl && (statusEl.textContent='Loading annotations…');
      try { await registerVideo(fileLike, preHash); } catch(_){}
      await refreshAnnotations();
      statusEl && (statusEl.textContent='Ready');
      setTimeout(async ()=>{
        try { const verify = await computeVideoHashStreaming(fileLike, ()=>{}); if(verify !== preHash){ console.warn('Hash mismatch (pre vs recomputed)', preHash, verify); } } catch(e){ console.warn('Background hash verify failed', e); }
      }, 300);
    } else {
      statusEl && (statusEl.textContent='Hashing…');
      const hash = await computeVideoHashStreaming(fileLike, p=>{ statusEl && (statusEl.textContent=`Hash ${(p*100).toFixed(0)}%`); });
      window.__VIDEO_HASH__ = hash;
      await registerVideo(fileLike, hash);
      statusEl && (statusEl.textContent='Annotations loaded');
      await refreshAnnotations();
      try{ phLog('loadVideo.done', { hash }); }catch(_){ }
    }
  } catch(err){
    console.warn('Failed to load media', err);
    try{ phLog('loadVideo.error', { err: String(err) }); }catch(_){ }
    statusEl && (statusEl.textContent='Load failed');
  }
}


// Legacy picker fallback removed. If no fragment media, show guidance.
function ensurePickerFallback(meta){
  if(meta.media || meta.mode==='handle') return;
  const statusEl=document.getElementById('status');
  if(statusEl) statusEl.innerHTML = 'No media. <a href="./index.html" class="link-light">Pick a file</a>';
}

// ================= Batch Move Confirmation Modal =================
// Shows a modal after batch move allowing user to keep or undo the change
function showBatchMoveConfirmModal(count, offset){
  // Remove existing modal if any
  const existing = document.getElementById('batchMoveConfirmModal');
  if(existing) existing.remove();
  
  const direction = offset >= 0 ? 'forward' : 'backward';
  const absOffset = Math.abs(offset).toFixed(3);
  
  // Get waveform region position to create cutout
  const waveRegion = document.getElementById('waveRegion');
  const waveRect = waveRegion ? waveRegion.getBoundingClientRect() : null;
  
  // Create modal
  const modal = document.createElement('div');
  modal.id = 'batchMoveConfirmModal';
  modal.className = 'batch-move-modal';
  modal.innerHTML = `
    <div class="batch-move-modal-backdrop">
      <div class="batch-move-blur-top"></div>
      <div class="batch-move-blur-left"></div>
      <div class="batch-move-blur-right"></div>
      <div class="batch-move-blur-bottom"></div>
      <div class="batch-move-waveform-highlight"></div>
    </div>
    <div class="batch-move-modal-content">
      <h4>Batch Move Complete</h4>
      <p>Moved <strong>${count}</strong> annotation${count !== 1 ? 's' : ''} <strong>${absOffset}s</strong> ${direction}.</p>
      <div class="batch-move-modal-actions">
        <button id="batchMoveKeepBtn" class="btn-soft" data-accent="emerald">Keep Changes</button>
        <button id="batchMoveUndoBtn" class="btn-soft" data-accent="rose">Undo</button>
      </div>
      <p class="batch-move-hint">Press <kbd>Escape</kbd> to keep, <kbd>Ctrl+Z</kbd> to undo</p>
    </div>
  `;
  document.body.appendChild(modal);
  
  // Position the blur regions around the waveform (leaving waveform unblurred)
  if(waveRect){
    const pad = 4; // small padding around waveform
    const top = Math.max(0, waveRect.top - pad);
    const left = Math.max(0, waveRect.left - pad);
    const right = waveRect.right + pad;
    const bottom = waveRect.bottom + pad;
    const winW = window.innerWidth;
    const winH = window.innerHeight;
    
    const blurTop = modal.querySelector('.batch-move-blur-top');
    const blurLeft = modal.querySelector('.batch-move-blur-left');
    const blurRight = modal.querySelector('.batch-move-blur-right');
    const blurBottom = modal.querySelector('.batch-move-blur-bottom');
    const highlight = modal.querySelector('.batch-move-waveform-highlight');
    
    // Top blur: from top of screen to top of waveform
    blurTop.style.cssText = `position:absolute; top:0; left:0; right:0; height:${top}px; background:rgba(0,0,0,0.5); backdrop-filter:blur(3px);`;
    // Left blur: from waveform top to bottom, left side
    blurLeft.style.cssText = `position:absolute; top:${top}px; left:0; width:${left}px; height:${bottom - top}px; background:rgba(0,0,0,0.5); backdrop-filter:blur(3px);`;
    // Right blur: from waveform top to bottom, right side
    blurRight.style.cssText = `position:absolute; top:${top}px; left:${right}px; right:0; height:${bottom - top}px; background:rgba(0,0,0,0.5); backdrop-filter:blur(3px);`;
    // Bottom blur: from bottom of waveform to bottom of screen
    blurBottom.style.cssText = `position:absolute; top:${bottom}px; left:0; right:0; bottom:0; background:rgba(0,0,0,0.5); backdrop-filter:blur(3px);`;
    // Highlight border around waveform
    highlight.style.cssText = `position:absolute; top:${top}px; left:${left}px; width:${right - left}px; height:${bottom - top}px; border:2px solid rgba(255,223,124,0.6); border-radius:4px; pointer-events:none;`;
  }
  
  // Add styles if not already present
  if(!document.getElementById('batchMoveModalStyles')){
    const style = document.createElement('style');
    style.id = 'batchMoveModalStyles';
    style.textContent = `
      .batch-move-modal {
        position: fixed;
        top: 0;
        left: 0;
        right: 0;
        bottom: 0;
        z-index: 10000;
        display: flex;
        align-items: flex-start;
        justify-content: center;
        padding-top: 120px;
      }
      .batch-move-modal-backdrop {
        position: absolute;
        top: 0;
        left: 0;
        right: 0;
        bottom: 0;
        pointer-events: all;
      }
      .batch-move-modal-content {
        position: relative;
        background: linear-gradient(145deg, #1a2b36 0%, #0f1a22 100%);
        border: 1px solid rgba(255,255,255,0.1);
        border-radius: 12px;
        padding: 24px 32px;
        box-shadow: 0 8px 32px rgba(0,0,0,0.4);
        text-align: center;
        min-width: 320px;
        animation: batchMoveModalIn 0.2s ease-out;
      }
      @keyframes batchMoveModalIn {
        from { opacity: 0; transform: translateY(-20px) scale(0.95); }
        to { opacity: 1; transform: translateY(0) scale(1); }
      }
      .batch-move-modal-content h4 {
        margin: 0 0 12px 0;
        color: #ffdf7c;
        font-size: 18px;
      }
      .batch-move-modal-content p {
        margin: 0 0 16px 0;
        color: #b8c5cc;
        font-size: 14px;
      }
      .batch-move-modal-actions {
        display: flex;
        gap: 12px;
        justify-content: center;
        margin-bottom: 12px;
      }
      .batch-move-modal-actions button {
        min-width: 120px;
        padding: 10px 20px;
        font-weight: 500;
      }
      .batch-move-hint {
        font-size: 12px !important;
        color: #6b7c85 !important;
        margin-bottom: 0 !important;
      }
      .batch-move-hint kbd {
        background: rgba(255,255,255,0.1);
        border: 1px solid rgba(255,255,255,0.2);
        border-radius: 4px;
        padding: 2px 6px;
        font-family: inherit;
        font-size: 11px;
      }
    `;
    document.head.appendChild(style);
  }
  
  // Focus keep button
  const keepBtn = document.getElementById('batchMoveKeepBtn');
  const undoBtn = document.getElementById('batchMoveUndoBtn');
  keepBtn?.focus();
  
  // Auto-dismiss after 8 seconds
  const autoDismissTimeout = setTimeout(()=> closeBatchMoveModal(false), 8000);
  
  function closeBatchMoveModal(doUndo){
    clearTimeout(autoDismissTimeout);
    modal.remove();
    if(doUndo){
      undoLastBatchMove();
    }
  }
  
  keepBtn?.addEventListener('click', ()=> closeBatchMoveModal(false));
  undoBtn?.addEventListener('click', ()=> closeBatchMoveModal(true));
  
  // Keyboard handlers
  function handleKeydown(e){
    if(e.key === 'Escape'){
      e.preventDefault();
      closeBatchMoveModal(false);
      document.removeEventListener('keydown', handleKeydown);
    } else if((e.ctrlKey || e.metaKey) && e.key === 'z'){
      e.preventDefault();
      closeBatchMoveModal(true);
      document.removeEventListener('keydown', handleKeydown);
    }
  }
  document.addEventListener('keydown', handleKeydown);
  
  // Click on backdrop to keep
  modal.querySelector('.batch-move-modal-backdrop')?.addEventListener('click', ()=> closeBatchMoveModal(false));
}

// Undo the last batch move
async function undoLastBatchMove(){
  const data = window.__LAST_BATCH_MOVE__;
  if(!data || !data.annotations || !data.annotations.length){
    console.warn('[PH] No batch move to undo');
    return;
  }
  
  // Restore original times
  const updates = data.annotations.map(a => ({
    id: a.id,
    fields: { time: a.originalTime }
  }));
  
  try {
    console.info('[PH] Undoing batch move: restoring ' + updates.length + ' annotations', {
      updates: updates.map(u => ({ id: u.id, restoreTo: u.fields.time }))
    });
    await batchUpdateAnnotations(updates);
    window.__LAST_BATCH_MOVE__ = null;
    await refreshAnnotations();
    // Force immediate visual update of waveform
    setWaveformMarkers(currentAnnotations, getFilters(), selectedAnnotationId);
    redrawWaveform();
    console.info('[PH] Undo complete');
  } catch(err) {
    console.error('[PH] Failed to undo batch move:', err);
  }
}

// ================= Snap Grid Controller (ALT snapping during drag) =================
// Bar lead & grid offset defaults (hoisted so SnapGrid can reference them during init)
let barLeadSeconds = 0.05; // default
let gridFirstOffsetSeconds = 0.02; // default first subdivision offset after bar

const SnapGridController = {
  enabled:false,
  mode:'manual', // 'manual' | 'adaptive'
  manualSubdivision:4,
  subdivision:4,
  bars:[],
  avgBarDuration:null,
  gridLines:[],
  init(){ this.syncUI(); window.addEventListener('resize', ()=>{ this.computeGridLines(); this.render(); }); },
  syncUI(){
    const toggleBtn=document.getElementById('snapGridToggleBtn');
    if(toggleBtn){ 
      toggleBtn.innerHTML = '<i class="bi bi-grid-3x3"></i>';
      toggleBtn.classList.toggle('active', this.enabled);
    }
    const modeBtn=document.getElementById('snapModeToggleBtn');
    if(modeBtn){ 
      modeBtn.innerHTML = '<i class="bi bi-sliders"></i>';
      modeBtn.title = 'Mode: ' + (this.mode==='adaptive'? 'Adaptive':'Manual') + ' (click to toggle)';
    }
    const select=document.getElementById('snapSubdivisionSelect');
    if(select){ select.disabled = this.mode==='adaptive'; if(this.mode==='manual'){ select.value=String(this.manualSubdivision); } }
    const status=document.getElementById('snapGridStatus');
    if(status){
      if(!this.enabled){ status.textContent=''; }
      else if(this.avgBarDuration==null){ status.textContent='Grid inactive (need consistent bars)'; }
      else { status.textContent=`${this.subdivision}/bar (${this.mode})`; }
      // Debug: show bar count when enabled
      try{ if(this.enabled){ status.textContent += ` • bars:${this.bars.length}`; } }catch(_){}
    }
    const overlay=document.getElementById('snapGridOverlay');
    if(overlay){ overlay.dataset.disabled= String(!this.enabled || this.avgBarDuration==null); overlay.dataset.mode=this.mode; }
  },
  updateBars(annotations){
    const bars = annotations.filter(a=> a.note==='|' || a.note==='||').map(a=> ({ time:a.time, note:a.note })).sort((a,b)=> a.time - b.time);
    this.bars = bars;
    if(bars.length < 2){ this.avgBarDuration=null; return; }
    const intervals=[]; for(let i=1;i<Math.min(11,bars.length);i++){ intervals.push(bars[i].time - bars[i-1].time); }
    if(!intervals.length){ this.avgBarDuration=null; return; }
    const mean=intervals.reduce((a,b)=> a+b,0)/intervals.length;
    const consistent = intervals.every(iv=> Math.abs(iv-mean) <= barIntervalToleranceSeconds);
    this.avgBarDuration = consistent ? mean : null;
    try{ console.debug('SnapGrid.updateBars', { barsCount: bars.length, avg: this.avgBarDuration, mean, intervalsSample: intervals.slice(0,6), consistent }); }catch(_){}
  },
  applyAdaptiveSubdivision(){
    if(this.mode!=='adaptive' || this.avgBarDuration==null){ this.subdivision=this.manualSubdivision; return; }
    // Visible span (zoom aware)
    let span = getVideoDuration();
    const { start, end, duration } = getZoomWindow();
    if(duration && start!=null && end!=null){ span = end - start; }
    const canvas=document.getElementById('waveCanvas');
    const width = canvas? canvas.getBoundingClientRect().width : 800;
    const candidates=[2,3,4,6,8,12,16,24,32];
    let best=this.manualSubdivision; let bestScore=Infinity;
    for(const sub of candidates){
      const beatsPerSecond = sub / this.avgBarDuration;
      const pixelsPerBeat = width / (span * beatsPerSecond);
      let penalty=0; if(pixelsPerBeat < 12 || pixelsPerBeat > 110){ penalty = 500 + Math.abs(pixelsPerBeat-60); }
      const score = penalty + Math.abs(pixelsPerBeat - 54);
      if(score < bestScore){ bestScore=score; best=sub; }
    }
    this.subdivision = best;
  },
  computeGridLines(){
    if(!this.enabled || this.avgBarDuration==null){ this.gridLines=[]; this.syncUI(); return; }
    if(this.mode==='adaptive'){ this.applyAdaptiveSubdivision(); } else { this.subdivision=this.manualSubdivision; }
    const lines=[];
    for(let i=0;i<this.bars.length-1;i++){
      const a=this.bars[i]; const b=this.bars[i+1];
      // Correct annotated bar times to musical downbeat positions (they were inserted early by barLeadSeconds)
      const correctedA = a.time + barLeadSeconds;
      const correctedB = b.time + barLeadSeconds;
      const rawSpan = correctedB - correctedA;
      // Use measured span if within tolerance otherwise fall back to average duration
      const span = (this.avgBarDuration!=null && Math.abs(rawSpan - this.avgBarDuration) <= barIntervalToleranceSeconds*2)
        ? rawSpan : this.avgBarDuration;
      if(span <= 0){ continue; }
      // Optional user offset shifts entire grid forward but we still include the first position as index 0
      const start = correctedA + gridFirstOffsetSeconds;
      const step = span / this.subdivision;
      for(let k=0;k<this.subdivision;k++){
        const t = start + k*step;
        // Exclude next bar line itself; keep all internal subdivision points
        if(t < correctedB - 0.0001){ lines.push(t); }
      }
    }
    // Deduplicate
    const uniq=[]; let last=-1;
    for(const t of lines.sort((x,y)=> x-y)){
      if(last<0 || Math.abs(t-last) > 0.0002){ uniq.push(t); last=t; }
    }
    const duration = getVideoDuration();
    this.gridLines = uniq.filter(t=> t>=0 && t<= duration + 0.0005);
    this.syncUI();
    try{ console.debug('SnapGrid.computeGridLines', { enabled: this.enabled, mode: this.mode, subdivision: this.subdivision, lines: this.gridLines.length }); }catch(_){}
  },
  render(){
    const overlay=document.getElementById('snapGridOverlay'); if(!overlay) return;
    overlay.innerHTML='';
    if(!this.enabled || this.avgBarDuration==null || !this.gridLines.length) return;
    const canvas=document.getElementById('waveCanvas');
    const width = canvas? canvas.getBoundingClientRect().width : overlay.clientWidth;
    const duration=getVideoDuration();
    const { start, end, duration:zoomDuration } = getZoomWindow();
    const spanStart = (zoomDuration && start!=null && end!=null)? start:0;
    const spanEnd = (zoomDuration && start!=null && end!=null)? end:duration;
    const span = spanEnd - spanStart;
    this.gridLines.forEach(t=>{
      if(t < spanStart - 0.0001 || t > spanEnd + 0.0001) return;
      const ratio=(t - spanStart)/span; const x=ratio * width;
      const div=document.createElement('div'); div.className='snap-grid-line'; div.style.left=x+'px'; overlay.appendChild(div);
    });
    try{ console.debug('SnapGrid.rendered', { visibleLines: this.gridLines.length }); }catch(_){}
  },
  nearestGridTime(t){ if(!this.gridLines.length) return null; let best=null, dist=Infinity; for(const g of this.gridLines){ const d=Math.abs(g - t); if(d < dist){ dist=d; best=g; } } return best; }
};

(async function init(){
  const meta = parseMediaFragment();
    // Initialize video with parsed metadata
    initVideo(meta.name);
  stubFretboardInteractive();
  buildPlaybackFretboard();
  installFretboardModalDismiss();
  // Rebuild fretboard on fret count change
  document.getElementById('fretCountSelect')?.addEventListener('change', ()=>{ stubFretboardInteractive(); buildPlaybackFretboard(); });
  // Annotation system init
  await initAnnotationDB();
  attachControls();
  setupHelpSystem();
  // Enable loop selection on waveform
  const waveCanvas = document.getElementById('waveCanvas');
  if(waveCanvas) enableLoopSelection(waveCanvas, loop => {
      // Update loop badges/UI
      document.getElementById('loopA').textContent = loop.a != null ? loop.a.toFixed(2) : '-';
      document.getElementById('loopB').textContent = loop.b != null ? loop.b.toFixed(2) : '-';
    }, ann => {
      // Annotation select from waveform markers
      selectedAnnotationId = ann.id; refreshAnnotations(); const video=document.getElementById('video'); video && (video.currentTime = ann.time);
    }, async (moveData) => {
      // Shift+drag loop: move all visible (filtered) annotations within the original loop bounds
      // Phased callback: 'start' -> 'move' (multiple) -> 'commit' or 'cancel'
      const { phase, originalLoopA, originalLoopB, offset, altKey } = moveData;
      const filters = getFilters();
      
      if(phase === 'start'){
        // Find annotations within the original loop bounds that are visible (not filtered out)
        const toMove = currentAnnotations.filter(a => {
          if(a.time < originalLoopA || a.time > originalLoopB) return false;
          if(filters && filters[a.type] === false) return false;
          return true;
        });
        if(toMove.length){
          // Store the IDs and original times for the entire move operation
          window.__BATCH_MOVE_SESSION__ = {
            annotationIds: toMove.map(a => a.id),
            originalTimes: Object.fromEntries(toMove.map(a => [a.id, a.time]))
          };
          setBatchMovePreview(toMove.map(a => a.id), 0, originalLoopA, originalLoopB);
          console.info('[PH] Batch move started: ' + toMove.length + ' annotations', {
            ids: window.__BATCH_MOVE_SESSION__.annotationIds,
            originalTimes: { ...window.__BATCH_MOVE_SESSION__.originalTimes }
          });
        } else {
          window.__BATCH_MOVE_SESSION__ = null;
        }
        return;
      }
      
      if(phase === 'move'){
        // Update preview during drag - use the session data, not re-filtering
        const session = window.__BATCH_MOVE_SESSION__;
        if(!session || !session.annotationIds.length) return;
        
        let finalOffset = offset;
        // Snap to grid if ALT is held and grid is enabled
        if(altKey && SnapGridController.enabled && SnapGridController.gridLines.length){
          // Snap the offset to align the first annotation to the nearest grid line
          const firstId = session.annotationIds[0];
          const firstOriginalTime = session.originalTimes[firstId];
          const targetTime = firstOriginalTime + offset;
          const snappedTime = SnapGridController.nearestGridTime(targetTime);
          if(snappedTime != null){
            finalOffset = snappedTime - firstOriginalTime;
          }
        }
        setBatchMovePreview(session.annotationIds, finalOffset, originalLoopA, originalLoopB);
        return;
      }
      
      if(phase === 'cancel'){
        // Clear preview and restore
        clearBatchMovePreview();
        window.__BATCH_MOVE_SESSION__ = null;
        console.info('[PH] Batch move cancelled');
        return;
      }
      
      if(phase === 'commit'){
        const session = window.__BATCH_MOVE_SESSION__;
        if(!session || !session.annotationIds.length){
          clearBatchMovePreview();
          window.__BATCH_MOVE_SESSION__ = null;
          console.info('[PH] No visible annotations to move in loop section');
          return;
        }
        
        let finalOffset = offset;
        // Snap to grid if ALT is held and grid is enabled
        if(altKey && SnapGridController.enabled && SnapGridController.gridLines.length){
          const firstId = session.annotationIds[0];
          const firstOriginalTime = session.originalTimes[firstId];
          const targetTime = firstOriginalTime + offset;
          const snappedTime = SnapGridController.nearestGridTime(targetTime);
          if(snappedTime != null){
            finalOffset = snappedTime - firstOriginalTime;
          }
        }
        
        // Store data for undo - use the session's original times
        const moveUndoData = {
          annotations: session.annotationIds.map(id => ({ 
            id, 
            originalTime: session.originalTimes[id] 
          })),
          offset: finalOffset,
          originalLoopA,
          originalLoopB
        };
        window.__LAST_BATCH_MOVE__ = moveUndoData;
        console.info('[PH] Undo data stored:', {
          annotationCount: moveUndoData.annotations.length,
          annotations: moveUndoData.annotations,
          offset: finalOffset
        });
        
        // Prepare batch updates using original times from session
        const updates = session.annotationIds.map(id => ({
          id,
          fields: { time: Math.max(0, session.originalTimes[id] + finalOffset) }
        }));
        
        try {
          console.info('[PH] Committing batch move: ' + updates.length + ' annotations by offset ' + finalOffset.toFixed(3) + 's', {
            updates: updates.map(u => ({ id: u.id, newTime: u.fields.time }))
          });
          await batchUpdateAnnotations(updates);
          clearBatchMovePreview();
          window.__BATCH_MOVE_SESSION__ = null;
          await refreshAnnotations();
          // Show confirmation modal
          showBatchMoveConfirmModal(updates.length, finalOffset);
        } catch(err) {
          console.error('[PH] Failed to batch move annotations:', err);
          clearBatchMovePreview();
          window.__BATCH_MOVE_SESSION__ = null;
        }
      }
    });
  if(meta.media || meta.mode==='handle' || meta.mode==='library'){
    await loadVideo(meta);
  }
  ensurePickerFallback(meta);
    // Boot: async initialization of player pieces
    setupToolbarExtensions();
    setupMobileNavigation();
    setupAnnotationShortcuts();
    initSplitDrag();
  setupAnnotationDrag();
  // Auto Bars button wiring & initial disabled state
  document.getElementById('autoBarBtn')?.addEventListener('click', autoGenerateBarAnnotations);
  updateAutoBarButtonState();
  // Poll for VexTab readiness to push initial annotations (handles early refresh before vextab script loads)
  let __vexSyncAttempts=0; const __vexSyncMax=40; const __vexSyncInterval=setInterval(()=>{
    if(window.__VEXTAB_REDO__ && typeof window.__VEXTAB_REDO__.setAnnotations==='function'){
      window.__VEXTAB_REDO__.setAnnotations(currentAnnotations);
      clearInterval(__vexSyncInterval);
    } else if(++__vexSyncAttempts >= __vexSyncMax){ clearInterval(__vexSyncInterval); }
  },250);
})();

// ================= Annotation Logic =================
// Horizontal zoom window panning slider
function initWaveScroll(){
  const slider = document.getElementById('waveScroll');
  const container = document.getElementById('waveScrollContainer');
  if(!slider || !container) return;
  function sync(){
    const { start, end, duration } = getZoomWindow();
    if(!duration || start==null || end==null || (end - start) >= duration*0.999){
      container.style.visibility='hidden';
      return;
    }
    container.style.visibility='visible';
    const span = end - start;
    const maxStart = duration - span;
    const ratio = maxStart>0 ? start / maxStart : 0;
    slider.value = String(Math.round(ratio * 1000));
  }
  slider.addEventListener('input', ()=>{
    const { start, end, duration } = getZoomWindow();
    if(!duration || start==null || end==null) return;
    const span = end - start;
    const maxStart = duration - span;
    const ratio = parseInt(slider.value,10)/1000;
    const newStart = maxStart * ratio;
    const newEnd = newStart + span;
    setZoomWindow(newStart, newEnd);
    SnapGridController.render();
    sync();
  });
  document.getElementById('waveCanvas')?.addEventListener('redraw', sync);
  sync();
}

// ================= Annotation Drag Move (SHIFT or one-time isMovable) =================
function setupAnnotationDrag(){
  const canvas = document.getElementById('waveCanvas');
  if(!canvas) return;
  let dragAnn=null; let startedMovable=false;
  function zoomAwareInternalXForTime(t){
    const { start, end, duration } = getZoomWindow();
    if(!duration) return 0;
    const spanStart = start!=null? start:0;
    const spanEnd = end!=null? end:duration;
    const span = spanEnd - spanStart;
    return ((t - spanStart)/span) * canvas.width;
  }
  function timeForClientX(clientX){
    const { start, end, duration } = getZoomWindow();
    if(!duration) return 0;
    const rect = canvas.getBoundingClientRect();
    const internalX = (clientX - rect.left) * (canvas.width / rect.width);
    const spanStart = start!=null? start:0;
    const spanEnd = end!=null? end:duration;
    const span = spanEnd - spanStart;
    return spanStart + (internalX / canvas.width) * span;
  }
  function nearestAnnotation(clientX){
    if(!currentAnnotations.length) return null;
    const internalX = zoomAwareInternalXForTime(timeForClientX(clientX)); // returns internal mapping time->x then x->time, simplified
    let nearest=null; let best=Infinity; const tol=8*(window.devicePixelRatio||1);
    currentAnnotations.forEach(a=>{
      const ax = zoomAwareInternalXForTime(a.time);
      const d = Math.abs(ax - internalX);
      if(d < tol && d < best){ nearest=a; best=d; }
    });
    return nearest;
  }
  canvas.addEventListener('mousedown', (e)=>{
    if(e.button!==0) return;
    // Don't start single annotation drag if a batch move session is active
    if(window.__BATCH_MOVE_SESSION__) return;
    // Don't start single annotation drag if shift is held and we're in/near a loop (batch move takes over)
    const loop = getLoop();
    if(e.shiftKey && loop.a != null && loop.b != null){
      const clickTime = timeForClientX(e.clientX);
      // If clicking within or near the loop bounds, let batch move handle it
      const tolerance = 0.5; // seconds of tolerance around loop edges
      if(clickTime >= loop.a - tolerance && clickTime <= loop.b + tolerance){
        return; // Let batch move handle this
      }
    }
    const cand = nearestAnnotation(e.clientX);
    if(!cand) return;
    // Additional guard: if SHIFT is held and annotation is inside the loop, don't start single drag
    // This prevents single-drag from interfering with batch move even if annotation is exactly at loop edge
    if(e.shiftKey && loop.a != null && loop.b != null){
      if(cand.time >= loop.a && cand.time <= loop.b){
        return; // Let batch move handle this annotation
      }
    }
    if(e.shiftKey || cand.isMovable){ dragAnn=cand; startedMovable=!!cand.isMovable; e.preventDefault(); }
  });
  window.addEventListener('mousemove', (e)=>{
    if(!dragAnn) return;
    // Stop single drag if batch move started
    if(window.__BATCH_MOVE_SESSION__){ dragAnn=null; startedMovable=false; return; }
    let newTime = timeForClientX(e.clientX);
    if(e.altKey && SnapGridController.enabled && SnapGridController.gridLines.length){
      const snapped = SnapGridController.nearestGridTime(newTime);
      if(snapped != null){ newTime = snapped; }
    }
    const { duration } = getZoomWindow();
    dragAnn.time = Math.max(0, Math.min(duration||getVideoDuration(), newTime));
    setWaveformMarkers(currentAnnotations, getFilters(), selectedAnnotationId);
    redrawWaveform();
  });
  window.addEventListener('mouseup', async ()=>{
    if(!dragAnn) return;
    await updateAnnotation(dragAnn.id, { time: dragAnn.time, isMovable: startedMovable ? false : dragAnn.isMovable });
    try{ phLog('annotation.drag.done', { id: dragAnn.id, time: dragAnn.time }); }catch(_){ }
    dragAnn=null; startedMovable=false;
    refreshAnnotations();
  });
}

// ================= Playback Fretboard Highlight Logic =================
let playbackActiveNotes = []; // [{string,fret,expires}]

function updatePlaybackHighlights(currentTime){
  // Remove expired
  playbackActiveNotes = playbackActiveNotes.filter(n => currentTime <= n.expires + 0.0005);
  const root = document.getElementById('fretboardPlayback'); if(!root) return;
  // Clear previous highlight classes
  root.querySelectorAll('.fret.playing').forEach(el=>{ el.classList.remove('playing'); el.style.boxShadow=''; });
  // Apply highlights
  playbackActiveNotes.forEach(n=>{
    const sel = root.querySelector(`.fret[data-string="${n.string}"][data-fret="${n.fret}"]`);
    if(sel){
      sel.classList.add('playing');
      sel.style.boxShadow='0 0 4px 2px rgba(255,184,80,.55), inset 0 0 0 1px rgba(255,184,80,.4)';
    }
  });
}

function deriveEventsFromAnnotations(list){
  // Simple conversion: each annotation with a note/chord becomes duration until next annotation
  const playable = list.filter(a=> a.note && (/^\d+\/\d+$/.test(a.note) || /^\(.*\)$/.test(a.note))); // single or chord
  playable.sort((a,b)=> a.time - b.time);
  const events=[];
  for(let i=0;i<playable.length;i++){
    const ann = playable[i];
    const next = playable[i+1];
    const endTime = next ? next.time : ann.time + 2.5; // fallback length
    let tokens=[];
    if(/^\(.*\)$/.test(ann.note)){
      tokens = ann.note.slice(1,-1).split('.');
    } else {
      tokens = [ann.note];
    }
  const notes = tokens.map(t=>{ const m=t.match(/^(\d+)\/(\d+)$/); return m? { fret:Number(m[1]), string:Number(m[2]) } : null; }).filter(Boolean); // unified orientation
    if(notes.length){ events.push({ start: ann.time, end: endTime, notes }); }
  }
  return events;
}

let playbackEvents=[];
function refreshPlaybackEvents(){ playbackEvents = deriveEventsFromAnnotations(currentAnnotations); }

// Hook into existing refreshAnnotations to rebuild events
const _origRefreshAnnotations = refreshAnnotations;
refreshAnnotations = async function(){
  await _origRefreshAnnotations();
  refreshPlaybackEvents();
  // Snap grid refresh (bars & lines)
  SnapGridController.updateBars(currentAnnotations);
  SnapGridController.computeGridLines();
  SnapGridController.render();
  // Expose annotations for MIDI player
  window.__MIDI_PLAYER_ANNOTATIONS__ = currentAnnotations.slice();
  try{ phLog('refreshAnnotations', { count: currentAnnotations.length }); }catch(_){ }
};

// Video timeupdate driver
document.getElementById('video')?.addEventListener('timeupdate', (e)=>{
  const v = e.target;
  const t = v.currentTime;
  // Determine active events producing highlights
  playbackActiveNotes = [];
  for(const ev of playbackEvents){
    if(t >= ev.start && t < ev.end){
      ev.notes.forEach(n=> playbackActiveNotes.push({ ...n, expires: ev.end }));
    }
  }
  updatePlaybackHighlights(t);
});

// Tab switching logic (Interactive vs Playback)
document.getElementById('tabInteractive')?.addEventListener('click',()=>{
  document.getElementById('fretboardInteractive')?.classList.remove('d-none');
  document.getElementById('fretboardPlayback')?.classList.add('d-none');
  document.getElementById('tabInteractive')?.setAttribute('data-active','true');
  document.getElementById('tabPlayback')?.setAttribute('data-active','false');
  document.getElementById('fretboardInteractiveHint')?.classList.remove('d-none');
  document.getElementById('fretboardPlaybackHint')?.classList.add('d-none');
});
document.getElementById('tabPlayback')?.addEventListener('click',()=>{
  document.getElementById('fretboardInteractive')?.classList.add('d-none');
  document.getElementById('fretboardPlayback')?.classList.remove('d-none');
  document.getElementById('tabInteractive')?.setAttribute('data-active','false');
  document.getElementById('tabPlayback')?.setAttribute('data-active','true');
  document.getElementById('fretboardInteractiveHint')?.classList.add('d-none');
  document.getElementById('fretboardPlaybackHint')?.classList.remove('d-none');
  updatePlaybackHighlights(document.getElementById('video')?.currentTime || 0);
});

// Minimal redraw hook: keep snap grid in sync when waveform redraws (zoom/pan/resize)
document.getElementById('waveCanvas')?.addEventListener('redraw', ()=>{
  try{ SnapGridController.computeGridLines(); SnapGridController.render(); }catch(e){ /* ignore if not ready */ }
});

function getVideoDuration(){ const v=document.getElementById('video'); return v? v.duration || 0 : 0; }
function annotationColor(type){
  const map={
    bar:{line:'#ffd27a',diamond:'#ffb347'}, placeholder:{line:'#ff9de6',diamond:'#ff6fd6'}, note:{line:'#8ad2ff',diamond:'#65c0ff'}, chordplaceholder:{line:'#d7b3ff',diamond:'#c69bff'}, fret:{line:'#b3f7df',diamond:'#8fe9c9'}, chordgroup:{line:'#ffc9a9',diamond:'#ffb189'}, chordtext:{line:'#f7b3d9',diamond:'#f08fc4'}, other:{line:'#5fb3ff',diamond:'#3997e0'}
  }; return map[type]||map.other; }

// Selection handling from list
annSubscribe((evt,payload)=>{
  if(evt==='select' && payload){ selectedAnnotationId=payload.id; refreshAnnotations(); const video=document.getElementById('video'); video && (video.currentTime = payload.time); }
  if(evt==='refresh'){ refreshAnnotations(); }
  if(evt==='insert'){ selectedAnnotationId=payload.id; refreshAnnotations(); }
  if(evt==='delete' && selectedAnnotationId===payload){ selectedAnnotationId=null; refreshAnnotations(); }
  if(evt==='update'){ refreshAnnotations(); }
});

async function createAnnotation(note, forcePlayhead=false){
  const hash=window.__VIDEO_HASH__; if(!hash) return; const t=currentTimestamp(!forcePlayhead); await addAnnotation(hash, t, note); }

// ================= Bar Lead Offset Configuration =================
// Bars (| or ||) inserted via 'b' key will be placed a small lead time BEFORE the base timestamp.
// Configurable 0–25 hundredths of a second (0–0.25s). Default 0.05s (5 hundredths).
function loadBarLeadOffset(){
  try {
    const stored = localStorage.getItem('ph.static.barLeadHundredths');
    if(stored!=null){ const hn = parseInt(stored,10); if(!isNaN(hn)){ barLeadSeconds = Math.min(0.25, Math.max(0, hn/100)); } }
  } catch(_){}
  const r = document.getElementById('barLeadOffsetRange');
  if(r) r.value = String(Math.round(barLeadSeconds*100));
  const d = document.getElementById('barLeadOffsetDisplay');
  if(d) d.textContent = barLeadSeconds.toFixed(2)+'s';
}
function setupOptionsUI(){
  loadBarLeadOffset();
  const range = document.getElementById('barLeadOffsetRange');
  const display = document.getElementById('barLeadOffsetDisplay');
  const tolRange = document.getElementById('barIntervalToleranceRange');
  const tolDisplay = document.getElementById('barIntervalToleranceDisplay');
  const gridOffsetRange = document.getElementById('gridFirstOffsetRange');
  const gridOffsetDisplay = document.getElementById('gridFirstOffsetDisplay');
  // Load persisted grid offset
  try {
    const storedG = localStorage.getItem('ph.static.gridFirstOffsetHundredths');
    if(storedG!=null){ const gv=parseInt(storedG,10); if(!isNaN(gv)){ gridFirstOffsetSeconds = Math.min(0.25, Math.max(0, gv/100)); } }
  } catch(_){ }
  if(gridOffsetRange){ gridOffsetRange.value = String(Math.round(gridFirstOffsetSeconds*100)); }
  if(gridOffsetDisplay){ gridOffsetDisplay.textContent = gridFirstOffsetSeconds.toFixed(2)+'s'; }
  if(range){
    range.addEventListener('input', ()=>{
      const v = parseInt(range.value,10); // hundredths
      const secs = Math.min(25, Math.max(0, v))/100;
      barLeadSeconds = secs;
      if(display) display.textContent = secs.toFixed(2)+'s';
      try { localStorage.setItem('ph.static.barLeadHundredths', String(v)); } catch(_){}
    });
  }
  if(tolRange){
    // Load persisted tolerance (10–100 hundredths => 0.10–1.00s)
    try { const saved = localStorage.getItem('ph.static.barIntervalTolHundredths'); if(saved!=null){ const hv=parseInt(saved,10); if(!isNaN(hv)){ barIntervalToleranceSeconds = Math.min(1, Math.max(0.1, hv/100)); } } } catch(_){ }
    tolRange.value = String(Math.round(barIntervalToleranceSeconds*100));
    if(tolDisplay) tolDisplay.textContent = barIntervalToleranceSeconds.toFixed(2)+'s';
    tolRange.addEventListener('input', ()=>{
      const hv = parseInt(tolRange.value,10); const secs = Math.min(100, Math.max(10, hv))/100; barIntervalToleranceSeconds = secs;
      if(tolDisplay) tolDisplay.textContent = secs.toFixed(2)+'s';
      try { localStorage.setItem('ph.static.barIntervalTolHundredths', String(hv)); } catch(_){ }
      updateAutoBarButtonState();
    });
  }
  if(gridOffsetRange){
    gridOffsetRange.addEventListener('input', ()=>{
      const gv = parseInt(gridOffsetRange.value,10); const secs = Math.min(25, Math.max(0, gv))/100;
      gridFirstOffsetSeconds = secs;
      if(gridOffsetDisplay) gridOffsetDisplay.textContent = secs.toFixed(2)+'s';
      try { localStorage.setItem('ph.static.gridFirstOffsetHundredths', String(gv)); } catch(_){ }
      // Recompute grid immediately if active
      SnapGridController.computeGridLines(); SnapGridController.render();
    });
  }
}

let shortcutsEnabled = true;
function setupAnnotationShortcuts(){
  window.addEventListener('keydown', async (e)=>{
    if(!shortcutsEnabled) return;
    if(['INPUT','TEXTAREA'].includes(document.activeElement?.tagName)) return;
    const k=e.key.toLowerCase();
    // Spacebar play/pause toggle
    if(e.code==='Space' || k===' '){
      const video=document.getElementById('video');
      const playBtn=document.getElementById('playPauseToggle');
      if(video && video.src){
        e.preventDefault();
        if(video.paused){ video.play().catch(()=>{}); playBtn && (playBtn.innerHTML='<i class="bi bi-pause-fill"></i>'); }
        else { video.pause(); playBtn && (playBtn.innerHTML='<i class="bi bi-play-fill"></i>'); }
      }
      return; // do not process space further
    }
    if(k==='b'){ // bar or double bar with lead offset before base timestamp
      e.preventDefault();
      const hash = window.__VIDEO_HASH__;
      if(hash){
        const baseT = currentTimestamp(true);
        const t = Math.max(0, baseT - barLeadSeconds);
        const note = e.shiftKey ? '||' : '|';
        await addAnnotation(hash, t, note);
        refreshAnnotations();
      }
      return;
    }
    else if(k==='p'){ e.preventDefault(); if(e.shiftKey){ await createAnnotation('||', true); } else { await createAnnotation('PLACEHOLDER'); } }
    else if(k==='n'){ e.preventDefault(); showFretboardModal(null,true); }
    else if(k==='c'){ e.preventDefault(); openChordTextModal(); }
    else if(k==='t'){ // Open Tab Editor
      const modal=document.getElementById('vextabModal'); if(modal && modal.classList.contains('d-none')){ e.preventDefault(); if(window.__VEXTAB_REDO__){ window.__VEXTAB_REDO__.open(); } }
    }
    else if(k==='delete' || k==='backspace'){ if(selectedAnnotationId!=null){ await deleteAnnotation(selectedAnnotationId); } }
  });
}

// ================= Toolbar Extensions =================
var anchorMode=false, anchorTime=0, loopInterval=null; // var ensures availability for early timers
function setupToolbarExtensions(){
  const video=document.getElementById('video');
  // Continuous loop enforcement if loop boundaries exist
  loopInterval = setInterval(()=>{
    if(!video) return;
    const {a,b}=getLoop(); if(a==null || b==null) return;
    if(video.currentTime > b || video.currentTime < a){ video.currentTime = a; }
  }, 200);
  // Anchor mode via Direct Ann button reuse (or separate future button)
  const directBtn=document.getElementById('directAnnotBtn');
  directBtn?.addEventListener('click',()=>{
    anchorMode = !anchorMode; if(anchorMode){ anchorTime = video?.currentTime || 0; }
    directBtn.dataset.active=String(anchorMode); directBtn.textContent = anchorMode ? 'Direct Ann: On' : 'Direct Ann: Off';
  });

  // Zoom buttons
  const zoomToggle=document.getElementById('zoomToggleBtn');
  zoomToggle?.addEventListener('click',()=>{
    if(isZoomActive()){ resetZoom(); zoomToggle.innerHTML='<i class="bi bi-zoom-in"></i>'; const status=document.getElementById('status'); status && (status.textContent='Zoom reset'); }
    else { zoomToLoop(); zoomToggle.innerHTML='<i class="bi bi-zoom-out"></i>'; const status=document.getElementById('status'); status && (status.textContent='Zoomed to loop'); }
  });

  // Toolbar buttons for note/chord & shortcuts toggle
  document.getElementById('noteCreateBtn')?.addEventListener('click',()=> showFretboardModal(null,true));
  document.getElementById('chordCreateBtn')?.addEventListener('click',()=> openChordTextModal());
  document.getElementById('shortcutsToggleBtn')?.addEventListener('click',()=>{
    shortcutsEnabled = !shortcutsEnabled;
    const btn=document.getElementById('shortcutsToggleBtn'); 
    if(btn){ 
      btn.classList.toggle('active', shortcutsEnabled);
      btn.title = `Keyboard Shortcuts: ${shortcutsEnabled? 'On':'Off'} (click to toggle)`;
    }
  });
  // Mobile quick buttons
  document.getElementById('mNoteBtn')?.addEventListener('click',()=> showFretboardModal(null,true));
  document.getElementById('mChordBtn')?.addEventListener('click',()=> openChordTextModal());
  document.getElementById('mTabBtn')?.addEventListener('click',()=>{ if(window.__VEXTAB_REDO__){ window.__VEXTAB_REDO__.open(); } });
  // Options UI (bar lead offset, etc.)
  setupOptionsUI();
  // Global enable move for selected annotation
  document.getElementById('moveEnableBtn')?.addEventListener('click', async ()=>{
    if(selectedAnnotationId==null){ const status=document.getElementById('status'); status && (status.textContent='No annotation selected'); return; }
    const ann = currentAnnotations.find(a=> a.id===selectedAnnotationId);
    if(!ann){ const status=document.getElementById('status'); status && (status.textContent='Annotation not found'); return; }
    await updateAnnotation(ann.id, { isMovable:true });
    const status=document.getElementById('status'); status && (status.textContent='Move enabled (drag or SHIFT+drag)');
    // Local flag until refresh triggers re-render
    ann.isMovable=true; refreshAnnotations();
  });

  // Snap Grid UI wiring
  SnapGridController.init();
  document.getElementById('snapGridToggleBtn')?.addEventListener('click',()=>{
    SnapGridController.enabled = !SnapGridController.enabled;
    SnapGridController.computeGridLines();
    SnapGridController.render();
    SnapGridController.syncUI();
    try{ phLog('ui.snap.toggle', { enabled: SnapGridController.enabled }); }catch(_){ }
  });
  document.getElementById('snapSubdivisionSelect')?.addEventListener('change',(e)=>{
    const v=parseInt(e.target.value,10); if(!isNaN(v)){ SnapGridController.manualSubdivision=v; if(SnapGridController.mode==='manual'){ SnapGridController.subdivision=v; } }
    SnapGridController.computeGridLines(); SnapGridController.render();
    try{ phLog('ui.snap.subdivision', { manualSubdivision: SnapGridController.manualSubdivision }); }catch(_){ }
  });
  document.getElementById('snapModeToggleBtn')?.addEventListener('click',()=>{
    SnapGridController.mode = SnapGridController.mode==='manual' ? 'adaptive' : 'manual';
    SnapGridController.computeGridLines(); SnapGridController.render(); SnapGridController.syncUI();
    try{ phLog('ui.snap.mode', { mode: SnapGridController.mode }); }catch(_){ }
  });
}

function setupMobileNavigation(){
  const nav = document.getElementById('mobileSectionNav');
  if(!nav) return;
  const buttons = Array.from(nav.querySelectorAll('.mobile-section-nav-btn[data-target]'));
  const panels = Array.from(document.querySelectorAll('[data-mobile-panel]'));
  if(!buttons.length || !panels.length){ nav.hidden = true; return; }
  const mq = window.matchMedia('(max-width: 768px)');
  function activate(target, opts){
    if(!target) return;
    const scroll = opts?.scroll ?? false;
    panels.forEach(panel=>{
      const isMatch = panel.dataset.mobilePanel === target;
      if(isMatch){ panel.dataset.mobileActive = 'true'; }
      else { panel.dataset.mobileActive = 'false'; }
    });
    buttons.forEach(btn=>{
      const isMatch = btn.dataset.target === target;
      btn.classList.toggle('active', isMatch);
      btn.setAttribute('aria-selected', String(isMatch));
    });
    if(scroll && mq.matches){
      const activePanel = panels.find(panel=> panel.dataset.mobilePanel === target && panel.dataset.mobileActive === 'true');
      activePanel?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }
  buttons.forEach(btn=>{
    btn.addEventListener('click', ()=> activate(btn.dataset.target, { scroll:true }));
  });
  function syncNav(){
    if(mq.matches){
      nav.hidden = false;
      const activePanel = panels.find(panel=> panel.dataset.mobileActive === 'true');
      activate(activePanel?.dataset.mobilePanel || buttons[0]?.dataset.target, { scroll:false });
    } else {
      nav.hidden = true;
      panels.forEach(panel=> panel.removeAttribute('data-mobile-active'));
      buttons.forEach(btn=> btn.setAttribute('aria-selected','false'));
    }
  }
  mq.addEventListener('change', syncNav);
  syncNav();
}

function currentTimestamp(anchorPreferred=false){
  const video=document.getElementById('video'); if(!video) return 0;
  if(anchorPreferred && anchorMode){ return anchorTime; }
  return video.currentTime;
}

// ================= Permission Access Modal =================
// Provides a high-visibility overlay when file handle permission isn't yet granted.
function ensurePermissionModal(){
  let modal = document.getElementById('permissionAccessModal');
  if(modal) return modal;
  modal = document.createElement('div');
  modal.id = 'permissionAccessModal';
  modal.className = 'd-none position-fixed top-0 start-0 w-100 h-100';
  modal.style.cssText = 'background:rgba(0,0,0,.65); z-index:1400; backdrop-filter:blur(4px);';
  modal.innerHTML = `
    <div class="position-absolute top-50 start-50 translate-middle" style="width:min(520px,95%);">
      <div class="card shadow-lg" style="background:#1f272f; border:1px solid #2d3642;">
        <div class="card-header d-flex justify-content-between align-items-center">
          <h6 class="m-0">File Permission Needed</h6>
          <button type="button" class="btn-soft btn-compact" data-accent="rose" id="permModalCloseBtn">✕</button>
        </div>
        <div class="card-body small d-flex flex-column gap-3">
          <p class="m-0">To load <strong id="permFileName"></strong> we need read access to the file handle you picked earlier. Browsers require a user gesture to grant this. Click <em>Grant Access</em> below; if the browser prompts, choose <strong>Allow</strong>.</p>
          <ul class="m-0 ps-3">
            <li>If access was already granted this will finish silently.</li>
            <li>No data leaves your machine; access is local only.</li>
            <li>If permission fails you can re-pick the file.</li>
          </ul>
          <div id="permModalStatus" class="text-secondary">Waiting for action…</div>
        </div>
        <div class="card-footer d-flex justify-content-end gap-2">
          <a href="./index.html" class="btn-soft btn-compact" data-accent="lav" id="permRepickBtn">Re-pick File</a>
          <button id="permGrantBtn" class="btn-soft btn-compact" data-accent="mint" type="button">Grant Access</button>
        </div>
      </div>
    </div>`;
  document.body.appendChild(modal);
  return modal;
}

function showPermissionAccessModal(handle, meta){
  const modal = ensurePermissionModal();
  const fileNameEl = modal.querySelector('#permFileName');
  if(fileNameEl) fileNameEl.textContent = meta.name || '(unknown)';
  const statusEl = modal.querySelector('#permModalStatus');
  const grantBtn = modal.querySelector('#permGrantBtn');
  const closeBtn = modal.querySelector('#permModalCloseBtn');
  modal.classList.remove('d-none');
  function hide(){ modal.classList.add('d-none'); }
  closeBtn?.addEventListener('click', hide, { once:true });
  grantBtn?.addEventListener('click', async ()=>{
    if(!handle){ statusEl.textContent = 'Missing handle.'; return; }
    grantBtn.disabled = true; grantBtn.textContent = 'Requesting…';
    try {
      let result='unknown';
      if(handle.requestPermission){ result = await handle.requestPermission({ mode:'read' }); }
      if(result==='granted'){
        statusEl.textContent='Permission granted. Loading…';
        hide();
        await loadVideo({ media: meta.media, name: meta.name, hash: meta.preHash, mode: meta.mode });
      } else if(result==='denied'){
        statusEl.textContent='User denied permission.'; grantBtn.disabled=false; grantBtn.textContent='Grant Access';
      } else {
        statusEl.textContent='Browser returned: '+result; grantBtn.disabled=false; grantBtn.textContent='Grant Access';
      }
    } catch(err){
      console.warn('Permission request error', err);
      statusEl.textContent='Error requesting permission.'; grantBtn.disabled=false; grantBtn.textContent='Grant Access';
    }
  }, { once:true });
}
