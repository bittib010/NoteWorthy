
(function(){
  const STATE = {
    libsReady:false,
    libsLoading:false,
    annotations:[],
    lastGenerated:'',
    autoRender:true,
    context:'std-4-4',
    lastLibAttempt:0
  };

  function contextHeader(ctx){
    const map={
      'std-4-4':{tuning:'E/5,B/4,G/4,D/4,A/3,E/3',time:'4/4',key:'C'},
      'std-3-4':{tuning:'E/5,B/4,G/4,D/4,A/3,E/3',time:'3/4',key:'C'},
      'dropd-4-4':{tuning:'E/5,B/4,G/4,D/4,A/3,D/3',time:'4/4',key:'C'}
    }; const cfg=map[ctx]||map['std-4-4'];
    return 'tabstave notation=true key='+cfg.key+' time='+cfg.time+' tuning='+cfg.tuning;
  }

  function buildFromAnnotations(list, context){
    const userDirectiveEl = document.getElementById('vexStaveDirective');
    let directiveRaw = userDirectiveEl && userDirectiveEl.value ? userDirectiveEl.value : contextHeader(context);
    directiveRaw = directiveRaw.replace(/\\n/g,'\n');
    const allLines = directiveRaw.split(/\n+/).map(l=>l.trim()).filter(Boolean);
    const primaryLines = allLines.filter(l=>/^tabstave\b/i.test(l));
    const secondaryLines = allLines.filter(l=>!/^tabstave\b/i.test(l));
    const barsSel=document.getElementById('vexBarsCount');
    let groupSize=4; if(barsSel){ const v=parseInt(barsSel.value,10); if(!isNaN(v)&&v>=1&&v<=8) groupSize=v; }
    const tokens=[];
    list.sort((a,b)=> a.time - b.time);
    for(const ann of list){
      const raw=(ann.note||'').trim(); if(!raw) continue;
      if(/^\|$/.test(raw)){ tokens.push('|'); continue; }
      if(/^:(w|h|q|8|16|32|64)d?$/.test(raw)){ tokens.push(raw); continue; }
      if(/^\(([0-9XhptsVvbdu\-]{1,12}\/[1-6])(\.[0-9XhptsVvbdu\-]{1,12}\/[1-6])+\)$/.test(raw)){ tokens.push(raw); continue; }
      if(/^(X\/[1-6])$/.test(raw)){ tokens.push(raw); continue; }
      if(/^[0-9]{1,2}b[0-9]{1,2}[ud]?\/[1-6]$/.test(raw)){ tokens.push(raw); continue; }
      if(/^[0-9]{1,2}[hptsVv][ud]?\/[1-6]$/.test(raw)){ tokens.push(raw); continue; }
      if(/^[0-9]{1,2}[ud]\/[1-6]$/.test(raw)){ tokens.push(raw); continue; }
      if(/^[0-9]{1,2}\/[1-6]$/.test(raw)){ tokens.push(raw); continue; }
      if(/\$.Times-14-bold\.[^$]+\$/.test(raw)){ tokens.push(raw); continue; }
    }
    const out=[]; let haveDur=false; const DUR_RE=/^:(w|h|q|8|16|32|64)d?$/; const DEFAULT=':8';
    for(const t of tokens){
      if(t==='|'){ out.push('|'); haveDur=false; continue; }
      if(DUR_RE.test(t)){ out.push(t); haveDur=true; continue; }
      if(!haveDur) out.push(DEFAULT); out.push(t); haveDur=false;
    }
    let barCounter=0; const finalLines=[]; let currentNotes=[]; let groups=0; const MAX_GROUP=16; const DUR_OR=/^:(w|h|q|8|16|32|64)/;
    primaryLines.forEach(l=> finalLines.push(l)); secondaryLines.forEach(l=> finalLines.push(l));
    for(let i=0;i<out.length;i++){
      const tok=out[i];
      if(tok==='|'){ currentNotes.push('|'); barCounter++; if(barCounter===groupSize){ if(currentNotes.length){ finalLines.push('notes '+currentNotes.join(' ')); currentNotes=[]; groups=0; } primaryLines.forEach(l=> finalLines.push(l)); barCounter=0; } continue; }
      const isChordText=/\$.Times-14-bold\.[^$]+\$/.test(tok); if(isChordText){ currentNotes.push(tok); continue; }
      if(DUR_OR.test(tok)){ const nxt=out[i+1]; if(nxt && nxt!=='|' && !DUR_OR.test(nxt)){ if(groups>=MAX_GROUP){ finalLines.push('notes '+currentNotes.join(' ')); currentNotes=[]; groups=0; } currentNotes.push(tok); } continue; }
      currentNotes.push(tok); groups++;
    }
    if(currentNotes.length){ finalLines.push('notes '+currentNotes.join(' ')); }
    return finalLines.join('\n')+'\n';
  }

  function status(msg,isErr){ const el=document.getElementById('vexStatus'); if(el){ el.textContent=msg; el.classList.toggle('text-danger',!!isErr); el.classList.toggle('text-secondary',!isErr); } if(isErr) pushError('Status: '+msg); }
  const ERROR_STATE={ list:[] };
  function pushError(msg){ const ts=new Date().toISOString().split('T')[1].replace('Z',''); ERROR_STATE.list.push('['+ts+'] '+msg); const body=document.getElementById('vexErrorsBody'); if(body) body.textContent=ERROR_STATE.list.join('\n'); const summary=document.getElementById('vexErrorsSummary'); if(summary) summary.textContent=ERROR_STATE.list.length+' error(s) logged'; }

  function parseErrorEnhance(src,message){ const m=/line (\d+)/i.exec(message||''); if(!m) return null; const lineNum=parseInt(m[1],10); const lines=src.split(/\n/); if(lineNum>=1 && lineNum<=lines.length){ lines[lineNum-1]='>> '+lines[lineNum-1]; return lines.join('\n'); } return null; }
  function escapeHtml(s){ return s.replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c])); }

  function populateIfEmpty(){ const ta=document.getElementById('vexSourceInput'); if(!ta) return; if(ta.value.trim()) return; if(STATE.annotations.length){ regenerate(); } else { ta.value = contextHeader(STATE.context)+'\nnotes |'; status('Seeded empty source'); } }

  function openModal(){ const m=document.getElementById('vextabModal'); if(!m) return; if(!m.classList.contains('d-none')) return; m.classList.remove('d-none'); document.body.classList.add('overflow-hidden'); ensureLibs();
    // Always regenerate from annotations on open for fresh sync
    if(STATE.annotations.length){ regenerateReplace(); } else { populateIfEmpty(); }
    // Immediate render to show hidden token after caret
    if(STATE.autoRender) render();
  }
  function closeModal(){ const m=document.getElementById('vextabModal'); if(m){ m.classList.add('d-none'); document.body.classList.remove('overflow-hidden'); } }

  function regenerate(){ const src=buildFromAnnotations(STATE.annotations, STATE.context); STATE.lastGenerated=src; const ta=document.getElementById('vexSourceInput'); if(ta) ta.value=src; status('Generated from annotations'); if(STATE.autoRender) render(); }
  function regenerateReplace(){ const src=buildFromAnnotations(STATE.annotations, STATE.context); STATE.lastGenerated=src; const ta=document.getElementById('vexSourceInput'); if(ta) ta.value=src; status('Regenerated (full replace)'); if(STATE.autoRender) render(); }

  function detectLibs(){ if(window.__VEXTAB_ADAPTER__) return true; const g=window; if(g.vextab && g.vextab.VexTab && g.vextab.Artist){ window.__VEXTAB_ADAPTER__={ VexTab:g.vextab.VexTab, Artist:g.vextab.Artist, Vex:g.vextab.Vex || g.Vex }; return true; } if(typeof g.VexTab==='function' && typeof g.Artist==='function'){ window.__VEXTAB_ADAPTER__={ VexTab:g.VexTab, Artist:g.Artist, Vex:g.Vex }; return true; } return false; }
  function validateLibs(skip){ if(!skip) detectLibs(); return !!window.__VEXTAB_ADAPTER__; }
  function waitForGlobals(){ return new Promise(res=>{ let attempts=0; (function tick(){ if(validateLibs(false)){ res(true); return; } if(++attempts>=6){ res(false); return; } setTimeout(tick, attempts<3?30:60); })(); }); }

  async function ensureLibs(){ const now=Date.now(); if(STATE.libsLoading && (now-STATE.lastLibAttempt)<400){ return new Promise(r=>{ const id=setInterval(()=>{ if(!STATE.libsLoading){ clearInterval(id); r(STATE.libsReady); } },80); }); } STATE.lastLibAttempt=now; if(STATE.libsReady) return true; if(STATE.libsLoading) return new Promise(r=>{ const id=setInterval(()=>{ if(!STATE.libsLoading){ clearInterval(id); r(STATE.libsReady); } },60); }); STATE.libsLoading=true; status('Loading libraries…');
    const seq=[
      'https://unpkg.com/vextab/releases/vextab-div.js',
      'https://cdn.jsdelivr.net/gh/0xfe/vextab/releases/vextab-div.js',
      'https://unpkg.com/vextab@latest/dist/div.prod.js',
      'https://unpkg.com/vextab@3.0.6/dist/div.prod.js',
      'https://unpkg.com/vextab@3.0.6/releases/vextab-div.js'
    ];
    async function loadScript(src){ return new Promise((res,rej)=>{ const s=document.createElement('script'); s.src=src; s.async=true; s.onload=()=>res(true); s.onerror=()=>rej(new Error('fail '+src)); document.head.appendChild(s); }); }
    for(const url of seq){ try { await loadScript(url); const ok=await waitForGlobals(); if(ok){ status('Libraries ready'); STATE.libsReady=true; STATE.libsLoading=false; return true; } else { pushError('Constructors missing after '+url); } } catch(e){ pushError(e.message); } }
    status('All load attempts failed',true); STATE.libsReady=false; STATE.libsLoading=false; return false;
  }

  function render(){ const ta=document.getElementById('vexSourceInput'); const target=document.getElementById('vexRenderTarget'); if(!ta||!target) return; const src=ta.value; if(!src.trim()){ target.innerHTML='<em class="text-secondary">(empty source)</em>'; return; }
    ensureLibs().then(ok=>{ if(!ok){ target.innerHTML='<span class="text-danger">Libraries not ready</span>'; pushError('Render aborted: libs not ready'); return; } detectLibs(); const adapter=window.__VEXTAB_ADAPTER__||{}; const VexTab=adapter.VexTab; const Artist=adapter.Artist; const Vex=adapter.Vex || window.Vex || {}; const Renderer=(Vex.Flow && Vex.Flow.Renderer) || (Vex.Flow?.Renderer); if(!(VexTab&&Artist&&Renderer)){ target.innerHTML='<span class="text-danger">Missing constructors</span>'; pushError('Missing constructors at render time'); return; }
      target.innerHTML=''; try { const renderer=new Renderer(target, Renderer.Backends.SVG); const artist=new Artist(10,10,680,{scale:1}); const tab=new VexTab(artist); tab.parse(src); artist.render(renderer); const svg=target.querySelector('svg'); if(svg){ svg.style.maxWidth='100%'; svg.setAttribute('preserveAspectRatio','xMinYMin'); applyThemeToSvg(svg); } status('Rendered'); const metrics=document.getElementById('vexMetrics'); if(metrics) metrics.textContent='Lines: '+src.split(/\n/).length+' • Chars: '+src.length; } catch(err){ status('Error: '+err.message,true); pushError('Parse/Render: '+err.message); const enhanced=parseErrorEnhance(src,err.message); if(enhanced){ target.innerHTML='<pre class="text-danger small mb-0" style="white-space:pre;">'+escapeHtml(enhanced)+'</pre>'; } else { target.innerHTML='<span class="text-danger">'+escapeHtml(err.message)+'</span>'; } }
    }); }

  function applyThemeToSvg(svg){ const modal=document.getElementById('vextabModal'); if(!modal||!svg) return; const dark=modal.classList.contains('theme-dark'); if(dark){ svg.querySelectorAll('*').forEach(el=>{ if(['path','text','rect','g'].includes(el.tagName)){ const stroke=el.getAttribute('stroke'); const fill=el.getAttribute('fill'); if(!stroke || /#000/.test(stroke)) el.setAttribute('stroke','#f5f7fa'); if(!fill || /#000|black/i.test(fill)) el.setAttribute('fill','#f5f7fa'); } }); } else { svg.querySelectorAll('*').forEach(el=>{ if(['path','text'].includes(el.tagName)){ const stroke=el.getAttribute('stroke'); const fill=el.getAttribute('fill'); if(stroke && /f5f7fa|ffffff|eef2f5/i.test(stroke)) el.setAttribute('stroke','#000'); if(fill && /f5f7fa|ffffff|eef2f5/i.test(fill)) el.setAttribute('fill','#000'); } }); } }

  function exportSource(){ const ta=document.getElementById('vexSourceInput'); if(!ta) return; const src=ta.value; if(!src.trim()){ status('Nothing to export',true); return; } const base=(window.__VIDEO_FILENAME__||'chart').replace(/\.[^/.]+$/,''); try { const blob=new Blob([src],{type:'text/plain'}); const url=URL.createObjectURL(blob); const a=document.createElement('a'); a.href=url; a.download=base+'.vextab.txt'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(()=>URL.revokeObjectURL(url),1200); status('Exported'); } catch(e){ status('Export failed: '+e.message,true); } }
  function exportSvg(){ const target=document.getElementById('vexRenderTarget'); if(!target){ status('No target',true); return; } const svg=target.querySelector('svg'); if(!svg){ status('Nothing rendered',true); return; } try { const clone=svg.cloneNode(true); if(!clone.getAttribute('xmlns')) clone.setAttribute('xmlns','http://www.w3.org/2000/svg'); const xml=new XMLSerializer().serializeToString(clone); const blob=new Blob([xml],{type:'image/svg+xml'}); const url=URL.createObjectURL(blob); const base=(window.__VIDEO_FILENAME__||'chart').replace(/\.[^/.]+$/,''); const a=document.createElement('a'); a.href=url; a.download=base+'.svg'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(()=>URL.revokeObjectURL(url),1500); status('SVG saved'); } catch(e){ status('SVG export err: '+e.message,true); } }
  function svgToPng(){ const target=document.getElementById('vexRenderTarget'); if(!target){ status('No target',true); return; } const svg=target.querySelector('svg'); if(!svg){ status('Nothing rendered',true); return; } const base=(window.__VIDEO_FILENAME__||'chart').replace(/\.[^/.]+$/,''); try { const clone=svg.cloneNode(true); if(!clone.getAttribute('xmlns')) clone.setAttribute('xmlns','http://www.w3.org/2000/svg'); const xml=new XMLSerializer().serializeToString(clone); const svgBlob=new Blob([xml],{type:'image/svg+xml'}); const url=URL.createObjectURL(svgBlob); const img=new Image(); img.onload=()=>{ try { const canvas=document.createElement('canvas'); const rect=clone.viewBox && clone.viewBox.baseVal && clone.viewBox.baseVal.width ? {width:clone.viewBox.baseVal.width,height:clone.viewBox.baseVal.height} : {width:svg.clientWidth||800,height:svg.clientHeight||300}; canvas.width=rect.width; canvas.height=rect.height; const ctx=canvas.getContext('2d'); ctx.fillStyle='#ffffff'; ctx.fillRect(0,0,canvas.width,canvas.height); ctx.drawImage(img,0,0); canvas.toBlob(b=>{ if(!b){ status('PNG encode failed',true); return; } const dl=URL.createObjectURL(b); const a=document.createElement('a'); a.href=dl; a.download=base+'.png'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(()=>{ URL.revokeObjectURL(dl); URL.revokeObjectURL(url); },1600); status('PNG saved'); }); } catch(err){ status('Raster err: '+err.message,true); URL.revokeObjectURL(url); } }; img.onerror=()=>{ status('Image load failed',true); URL.revokeObjectURL(url); }; img.src=url; } catch(e){ status('PNG export err: '+e.message,true); } }

  async function ensurePdfLibs(){ if(window.jspdf && window.jspdf.jsPDF) return true; await loadScriptDynamic('https://cdn.jsdelivr.net/npm/jspdf@2.5.1/dist/jspdf.umd.min.js'); return !!(window.jspdf && window.jspdf.jsPDF); }
  function loadScriptDynamic(src){ return new Promise((res,rej)=>{ const s=document.createElement('script'); s.src=src; s.async=true; s.onload=()=>res(); s.onerror=()=>rej(new Error('Script load failed '+src)); document.head.appendChild(s); }); }
  async function exportPdf(){ const target=document.getElementById('vexRenderTarget'); if(!target){ status('No target',true); return; } const svg=target.querySelector('svg'); if(!svg){ status('Nothing rendered',true); return; } status('Preparing PDF…'); try { const ok=await ensurePdfLibs(); if(!ok){ status('jsPDF load failed',true); return; } const { jsPDF }=window.jspdf; const base=(window.__VIDEO_FILENAME__||'chart').replace(/\.[^/.]+$/,''); const clone=svg.cloneNode(true); if(!clone.getAttribute('xmlns')) clone.setAttribute('xmlns','http://www.w3.org/2000/svg'); const vb=clone.viewBox && clone.viewBox.baseVal ? clone.viewBox.baseVal : null; const width=vb?vb.width:(svg.clientWidth||800); const height=vb?vb.height:(svg.clientHeight||400); const xml=new XMLSerializer().serializeToString(clone); const blob=new Blob([xml],{type:'image/svg+xml'}); const url=URL.createObjectURL(blob); const img=new Image(); img.onload=()=>{ try { const pdf=new jsPDF('p','pt','a4'); const pageW=pdf.internal.pageSize.getWidth(); const pageH=pdf.internal.pageSize.getHeight(); const margin=28; const usableW=pageW-margin*2; const scale=usableW/width; const sliceCanvas=document.createElement('canvas'); sliceCanvas.width=Math.ceil(width); const ctx=sliceCanvas.getContext('2d'); let offsetY=0; let pageIndex=0; while(offsetY < height){ const sliceHeightSrc=Math.min(height-offsetY, pageH/scale - margin*2/scale); sliceCanvas.height=Math.ceil(sliceHeightSrc); ctx.fillStyle='#fff'; ctx.fillRect(0,0,sliceCanvas.width,sliceCanvas.height); ctx.drawImage(img,0,offsetY,width,sliceHeightSrc,0,0,width,sliceHeightSrc); const renderH=sliceHeightSrc*scale; const dataUrl=sliceCanvas.toDataURL('image/png'); if(pageIndex>0) pdf.addPage(); pdf.addImage(dataUrl,'PNG',margin,margin,usableW,renderH); offsetY += sliceHeightSrc; pageIndex++; } pdf.save(base+'.pdf'); status('PDF saved ('+pageIndex+' page'+(pageIndex>1?'s':'')+')'); URL.revokeObjectURL(url); } catch(err){ status('PDF err: '+err.message,true); URL.revokeObjectURL(url); } }; img.onerror=()=>{ status('SVG raster load failed',true); URL.revokeObjectURL(url); }; img.src=url; } catch(e){ status('PDF export error: '+e.message,true); } }

  function reinsertDirectivesEvery4Bars(){ const ta=document.getElementById('vexSourceInput'); const dirEl=document.getElementById('vexStaveDirective'); if(!ta||!dirEl) return; let directiveRaw=dirEl.value?dirEl.value:contextHeader(STATE.context); directiveRaw=directiveRaw.replace(/\\n/g,'\n'); const allLines=directiveRaw.split(/\n+/).map(l=>l.trim()).filter(Boolean); const primaryLines=allLines.filter(l=>/^tabstave\b/i.test(l)); const secondaryLines=allLines.filter(l=>!/^tabstave\b/i.test(l)); const barsSel=document.getElementById('vexBarsCount'); let groupSize=4; if(barsSel){ const v=parseInt(barsSel.value,10); if(!isNaN(v)&&v>=1&&v<=8) groupSize=v; } let src=ta.value; if(!src.trim()) return; const lines=src.split(/\n/); const directiveRegex=/^tabstave\s+notation=/i; const gatheredTokens=[]; let firstDirective=false; for(const line of lines){ if(directiveRegex.test(line)){ if(!firstDirective){ firstDirective=true; } continue; } const rawTokens=line.split(/\s+/).filter(Boolean); for(const t of rawTokens) gatheredTokens.push(t); } if(!gatheredTokens.length){ ta.value=allLines.join('\n')+'\n'; return; } const outLines=[]; primaryLines.forEach(l=>outLines.push(l)); secondaryLines.forEach(l=>outLines.push(l)); let barCount=0; let currentLineTokens=[]; function flush(){ if(currentLineTokens.length){ outLines.push(currentLineTokens.join(' ')); currentLineTokens=[]; } } for(const tok of gatheredTokens){ currentLineTokens.push(tok); if(tok==='|'){ barCount++; if(barCount===groupSize){ flush(); primaryLines.forEach(l=>outLines.push(l)); barCount=0; } } } flush(); ta.value=outLines.join('\n'); }

  function wire(){
    document.getElementById('openVexModal')?.addEventListener('click',()=>{ openModal(); const ta=document.getElementById('vexSourceInput'); if(ta && !ta.value.trim()) regenerate(); });
    document.getElementById('vexCloseBtn')?.addEventListener('click', closeModal);
    document.getElementById('vexErrorsBtn')?.addEventListener('click',()=>{ const em=document.getElementById('vexErrorModal'); if(em) em.classList.remove('d-none'); });
    document.getElementById('vexErrorsClose')?.addEventListener('click',()=>{ const em=document.getElementById('vexErrorModal'); if(em) em.classList.add('d-none'); });
    document.getElementById('vexErrorsClear')?.addEventListener('click',()=>{ ERROR_STATE.list=[]; pushError('Log cleared'); });
    document.getElementById('vexRegenerateBtn')?.addEventListener('click',()=>{ const ta=document.getElementById('vexSourceInput'); if(ta) ta.value=''; regenerate(); });
  document.getElementById('vexRenderBtn')?.addEventListener('click', render);
    document.getElementById('vexExportBtn')?.addEventListener('click', exportSource);
    document.getElementById('vexExportSvgBtn')?.addEventListener('click', exportSvg);
    document.getElementById('vexExportPngBtn')?.addEventListener('click', svgToPng);
    document.getElementById('vexExportPdfBtn')?.addEventListener('click', exportPdf);
    const ctxSel=document.getElementById('vexContextSelect'); ctxSel?.addEventListener('change',()=>{ STATE.context=ctxSel.value; status('Context changed'); });
    const directiveInput=document.getElementById('vexStaveDirective'); if(directiveInput){ const saved=localStorage.getItem('vex.staveDirective'); if(saved && !directiveInput.value.startsWith('tabstave')) directiveInput.value=saved; directiveInput.addEventListener('input',()=>{ localStorage.setItem('vex.staveDirective', directiveInput.value.trim()); const ta=document.getElementById('vexSourceInput'); if(ta && ta.value.trim()){ reinsertDirectivesEvery4Bars(); if(STATE.autoRender) render(); } else { regenerateReplace(); } }); }
    const barsSelect=document.getElementById('vexBarsCount'); if(barsSelect){ const savedBars=parseInt(localStorage.getItem('vex.barsCount')||'4',10); if(!isNaN(savedBars)&&savedBars>=1&&savedBars<=8) barsSelect.value=String(savedBars); barsSelect.addEventListener('change',()=>{ localStorage.setItem('vex.barsCount', barsSelect.value); }); }
    document.getElementById('vexApplySectioningBtn')?.addEventListener('click',()=>{ const ta=document.getElementById('vexSourceInput'); if(ta && ta.value.trim()){ reinsertDirectivesEvery4Bars(); if(STATE.autoRender) render(); } else { regenerateReplace(); } });
    const auto=document.getElementById('vexAutoRender'); auto?.addEventListener('change',()=>{ STATE.autoRender=auto.checked; if(auto.checked) render(); });
  const ta=document.getElementById('vexSourceInput');
  ta?.addEventListener('input',()=>{ if(STATE.autoRender) debounceRender(); });
  // Re-render on caret navigation to update transient hidden token
  ['click','keyup','focus','blur'].forEach(evt=> ta?.addEventListener(evt, ()=>{ if(STATE.autoRender) render(); }));
    const modal=document.getElementById('vextabModal');
    // Only close when clicking true backdrop (not any child). Using pointerdown to avoid focus artifacts.
    modal?.addEventListener('pointerdown',(e)=>{
      // If click target is the modal itself (backdrop), close. Otherwise keep open.
      if(e.target === modal){ closeModal(); }
    });
    window.addEventListener('keydown',(e)=>{ if(e.key==='Escape'){ const em=document.getElementById('vexErrorModal'); if(em && !em.classList.contains('d-none')){ em.classList.add('d-none'); return; } const m=document.getElementById('vextabModal'); if(m && !m.classList.contains('d-none')){ closeModal(); } }
      else if(e.key==='Enter' && (e.ctrlKey||e.metaKey)){ if(!document.getElementById('vextabModal').classList.contains('d-none')){ render(); e.preventDefault(); } }
      else if((e.key==='r'||e.key==='R') && (e.ctrlKey||e.metaKey)){ if(!document.getElementById('vextabModal').classList.contains('d-none')){ const ta=document.getElementById('vexSourceInput'); if(ta) ta.value=''; regenerate(); e.preventDefault(); } }
      else if(e.key.toLowerCase()==='t' && !e.metaKey && !e.ctrlKey){ if(['INPUT','TEXTAREA'].includes(document.activeElement?.tagName)) return; const m=document.getElementById('vextabModal'); if(m && m.classList.contains('d-none')){ e.preventDefault(); openModal(); } }
    });
  }

  let renderTimer=null; function debounceRender(){ clearTimeout(renderTimer); renderTimer=setTimeout(render,350); }
  // Hidden token for transient highlight (not persisted in textarea)
  const HIDDEN_TOKEN='$.Times-10-bold.YOUAREHERE$';
  function caretInfo(ta){ const pos=ta.selectionStart||0; const src=ta.value; const lines=src.split(/\n/); let offset=0; for(let i=0;i<lines.length;i++){ const lineLen=lines[i].length+1; if(pos < offset + lineLen){ return { lineIndex:i, col: pos - offset, lines }; } offset += lineLen; } return { lineIndex:lines.length-1, col:0, lines }; }
  function computeRenderSource(){
    const ta=document.getElementById('vexSourceInput'); if(!ta) return '';
    const base=ta.value.replace(new RegExp(HIDDEN_TOKEN,'g'),'');
    if(document.activeElement !== ta) return base;
    const info=caretInfo(ta);
    const line=info.lines[info.lineIndex]||'';
    const lineTrim=line.trim();
    // Only inject marker on lines beginning with 'notes'
    if(!/^notes\b/i.test(lineTrim)) return base;
    const tokenRe=/(\([0-9XhptsVvbdu\-]{1,12}\/[1-6](\.[0-9XhptsVvbdu\-]{1,12}\/[1-6])+\)|[0-9]{1,2}b[0-9]{1,2}[ud]?\/[1-6]|[0-9]{1,2}[hptsVv][ud]?\/[1-6]|[0-9]{1,2}[ud]\/[1-6]|X\/[1-6]|[0-9]{1,2}\/[1-6]|\$.Times-14-bold\.[^$]+\$)/g;
    let match, candidate=null;
    while((match=tokenRe.exec(line))){
      const start=match.index; const end=start+match[0].length;
      if(info.col >= start && info.col <= end){ candidate=match[0]; break; }
      if(candidate==null) candidate=match[0];
    }
    if(!candidate) return base;
    const newLines = info.lines.map((ln,i)=>{
      let cleaned=ln.replace(new RegExp(HIDDEN_TOKEN,'g'),'').replace(/\s{2,}/g,' ');
      if(i===info.lineIndex){ cleaned=cleaned.replace(candidate, candidate+' '+HIDDEN_TOKEN); }
      return cleaned;
    });
    return newLines.join('\n');
  }
  // Patch render to use computed source
  const _origRender = render; render = function(){ const ta=document.getElementById('vexSourceInput'); if(!ta){ _origRender(); return; } const original=ta.value; const transient=computeRenderSource(); // Temporarily feed transient source
    const adapter=window.__VEXTAB_ADAPTER__||{}; // ensure libs before delegating
    // Inline copy of original render core using transient source
    const target=document.getElementById('vexRenderTarget'); if(!target) return; const src=transient; if(!src.trim()){ target.innerHTML='<em class="text-secondary">(empty source)</em>'; return; }
    ensureLibs().then(ok=>{ if(!ok){ target.innerHTML='<span class="text-danger">Libraries not ready</span>'; pushError('Render aborted: libs not ready'); return; } detectLibs(); const adapter=window.__VEXTAB_ADAPTER__||{}; const VexTab=adapter.VexTab; const Artist=adapter.Artist; const Vex=adapter.Vex || window.Vex || {}; const Renderer=(Vex.Flow && Vex.Flow.Renderer) || (Vex.Flow?.Renderer); if(!(VexTab&&Artist&&Renderer)){ target.innerHTML='<span class="text-danger">Missing constructors</span>'; pushError('Missing constructors at render time'); return; }
      target.innerHTML=''; try { const renderer=new Renderer(target, Renderer.Backends.SVG); const artist=new Artist(10,10,680,{scale:1}); const tab=new VexTab(artist); tab.parse(src); artist.render(renderer); const svg=target.querySelector('svg'); if(svg){ svg.style.maxWidth='100%'; svg.setAttribute('preserveAspectRatio','xMinYMin'); applyThemeToSvg(svg); } status('Rendered'); const metrics=document.getElementById('vexMetrics'); if(metrics) metrics.textContent='Lines: '+src.split(/\n/).length+' • Chars: '+src.length; } catch(err){ status('Error: '+err.message,true); pushError('Parse/Render: '+err.message); const enhanced=parseErrorEnhance(src,err.message); if(enhanced){ target.innerHTML='<pre class="text-danger small mb-0" style="white-space:pre;">'+escapeHtml(enhanced)+'</pre>'; } else { target.innerHTML='<span class="text-danger">'+escapeHtml(err.message)+'</span>'; } }
    }); };

  window.__VEXTAB_REDO__ = {
    setAnnotations(list){ STATE.annotations = Array.isArray(list)? list.slice(): []; const modal=document.getElementById('vextabModal'); if(modal && !modal.classList.contains('d-none')){ regenerateReplace(); if(STATE.autoRender) render(); }
    }, regenerate, open: openModal, debug(){}
  };

  wire();
})();
