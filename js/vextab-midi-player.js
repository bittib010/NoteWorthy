// Web Component: <vextab-midi-player>
// Self–contained VexTab paste + parse + MIDI style playback.
// No external framework dependencies. Uses Web Audio API.
// Usage: programmatically create or place <vextab-midi-player></vextab-midi-player> in DOM
// Call element.show() to open modal (or set attribute open).
(function(){
  class VextabMidiPlayer extends HTMLElement {
    constructor(){
      super();
      this.attachShadow({mode:'open'});
      this._state = {
        code: `tabstave notation=true
notes :q 5/2 7h9/2 5s7/3 | :8 5/1 7/1 9/1 11/1 | :h 3/2 :q 5/3`,
        notes: [],
        playing:false,
        tempo:120,
        instrument:'electric-guitar',
        currentIndex:-1
      };
      this._els={};
      this._audioCtx=null;
      this._timer=null;
      this._activeOscillators=[];
      this._bindedEscHandler = (e)=>{ if(e.key==='Escape'){ this.hide(); }};
      this._init();
    }

    connectedCallback(){
      if(this.hasAttribute('open')) this._showInternal();
    }
    disconnectedCallback(){ this._cleanupAudio(); window.removeEventListener('keydown', this._bindedEscHandler); }

    static get observedAttributes(){ return ['open']; }
    attributeChangedCallback(name, oldV, newV){ if(name==='open'){ if(this.hasAttribute('open')) this._showInternal(); else this._hideInternal(); } }

    show(){ if(!this.hasAttribute('open')) this.setAttribute('open',''); }
    hide(){ if(this.hasAttribute('open')) this.removeAttribute('open'); }

    // Public method to set VexTab code from external source
    setCode(code){
      this._state.code = code || '';
      if(this._els.input){
        this._els.input.value = this._state.code;
      }
    }

    _init(){
      this.shadowRoot.innerHTML = this._template();
      this._cacheElements();
      this._wire();
      this._createAudio();
      this._renderPreview();
    }

    _template(){
      return `
        <style>
          :host{ --accent:#4fb5ff; --accent-alt:#76e5c5; }
          .backdrop{ position:fixed; inset:0; display:none; align-items:center; justify-content:center; background:rgba(0,0,0,.65); backdrop-filter:blur(6px); z-index:5000; padding:2rem; }
          :host([open]) .backdrop{ display:flex; }
          .modal{ width:100%; max-width:980px; background:var(--color-surface, #1d242b); color:var(--color-text,#e6ebef); border:1px solid var(--color-border-alt,#27323b); border-radius:var(--radius,10px); box-shadow:0 12px 42px -10px rgba(0,0,0,.65); display:flex; flex-direction:column; max-height:90vh; }
          header{ display:flex; align-items:center; justify-content:space-between; padding:.75rem 1rem; background:var(--color-surface-alt,#242e38); border-bottom:1px solid var(--color-border-alt,#27323b); }
          header h2{ font-size:1rem; margin:0; letter-spacing:.5px; font-weight:600; background:linear-gradient(90deg,#4fb5ff,#76e5c5); -webkit-background-clip:text; color:transparent; }
          button{ cursor:pointer; font-family:inherit; }
          .close-btn{ background:transparent; border:1px solid var(--color-border,#36434f); color:var(--color-text-dim,#96a3b0); padding:.4rem .65rem; font-size:.75rem; border-radius:6px; }
          .close-btn:hover{ background:var(--color-surface,#1d242b); color:var(--color-text,#e6ebef); }
          main{ display:grid; grid-template-columns:1fr 1fr; gap:1rem; padding:1rem; overflow:auto; }
          @media (max-width:900px){ main{ grid-template-columns:1fr; } }
          .pane{ display:flex; flex-direction:column; gap:.75rem; background:var(--color-surface-alt,#242e38); border:1px solid var(--color-border-alt,#27323b); padding:.75rem .85rem; border-radius:10px; }
          textarea{ width:100%; min-height:210px; resize:vertical; background:var(--color-surface,#1d242b); color:var(--color-text,#e6ebef); border:1px solid var(--color-border,#36434f); font-family:var(--font-mono,ui-monospace,Consolas,monospace); font-size:.75rem; padding:.6rem .65rem; border-radius:8px; line-height:1.3; }
          textarea:focus-visible{ outline:2px solid var(--color-focus-ring, rgba(79,181,255,.55)); }
          .actions{ display:flex; flex-wrap:wrap; gap:.5rem; }
          .btn{ background:#173246; border:1px solid #21475e; color:#4fb5ff; padding:.55rem .9rem; font-size:.7rem; font-weight:600; letter-spacing:.5px; border-radius:6px; display:inline-flex; align-items:center; gap:.4rem; }
          .btn[data-variant="accent-alt"]{ background:#153a34; border-color:#1f5249; color:#76e5c5; }
          .btn[data-variant="danger"]{ background:#422331; border-color:#5a3244; color:#ff6f91; }
          .btn:disabled{ opacity:.45; cursor:not-allowed; }
          .btn:hover:not(:disabled){ filter:brightness(1.12); }
          label{ font-size:.65rem; font-weight:600; letter-spacing:.4px; text-transform:uppercase; color:var(--color-text-dim,#96a3b0); }
          select, input[type=range]{ width:100%; }
          select{ background:var(--color-surface,#1d242b); color:var(--color-text,#e6ebef); border:1px solid var(--color-border,#36434f); font-size:.75rem; padding:.45rem .55rem; border-radius:6px; }
          .tempo-row{ display:flex; align-items:center; gap:.75rem; }
          .tempo-row output{ font-family:var(--font-mono,monospace); font-size:.75rem; background:#173246; padding:.25rem .55rem; border-radius:4px; border:1px solid #21475e; }
          .preview{ background:#fff; color:#222; border:1px solid #d0d7dd; border-radius:6px; padding:.6rem .7rem; font-size:.65rem; line-height:1.25; max-height:260px; overflow:auto; }
          .status{ font-size:.65rem; font-weight:600; letter-spacing:.5px; }
          footer{ padding:.65rem .85rem; border-top:1px solid var(--color-border-alt,#27323b); display:flex; align-items:center; justify-content:space-between; gap:.75rem; flex-wrap:wrap; }
          .note-help{ font-size:.6rem; line-height:1.3; opacity:.8; }
          .playing-indicator{ animation:pulse 1s ease-in-out infinite; color:#76e5c5; font-weight:700; }
          @keyframes pulse{ from{opacity:.55;} to{opacity:1;} }
        </style>
        <div class="backdrop" part="backdrop" data-backdrop>
          <div class="modal" role="dialog" aria-modal="true" aria-label="VexTab MIDI Player">
            <header>
              <h2>VexTab MIDI Player</h2>
              <button class="close-btn" data-close title="Close (Esc)">✕</button>
            </header>
            <main>
              <div class="pane" data-pane="editor">
                <label for="vextabInput">VexTab Source</label>
                <textarea id="vextabInput" placeholder="Paste VexTab notation here..."></textarea>
                <div class="actions">
                  <button class="btn" data-action="parse">Parse & Preview</button>
                  <button class="btn" data-action="play" disabled>▶ Play</button>
                  <button class="btn" data-action="stop" disabled>⏹ Stop</button>
                  <button class="btn" data-action="reset" disabled>↺ Reset</button>
                </div>
                <div class="tempo-row">
                  <div style="flex:1;">
                    <label for="tempoRange">Tempo</label>
                    <input type="range" id="tempoRange" min="40" max="200" step="5" value="120" />
                  </div>
                  <output id="tempoOut">120 BPM</output>
                </div>
                <div>
                  <label for="instrumentSelect">Instrument</label>
                  <select id="instrumentSelect">
                    <option value="electric-guitar">🎸 Electric Guitar</option>
                    <option value="acoustic-guitar">🎵 Acoustic Guitar</option>
                    <option value="bass">🔊 Bass</option>
                    <option value="piano">🎹 Piano</option>
                    <option value="synth-lead">⚡ Synth Lead</option>
                  </select>
                </div>
                <div class="status" id="playerStatus">Paste and Parse to start.</div>
                <div class="note-help">
                  Durations: :w :h :q :8 :16 :32 • Dotted: :qd :8d<br />Techniques: h (hammer), p (pull), s (slide), b (bend), v/V (vibrato), t (tap)<br />Chords: (fret/string.fret/string...) e.g. (0/6.2/5.2/4.0/3.0/2.0/1)
                </div>
              </div>
              <div class="pane" data-pane="preview">
                <label>Parsed / Techniques</label>
                <div class="preview" id="previewRegion"></div>
              </div>
            </main>
            <footer>
              <div id="playMetrics" class="small" style="opacity:.85;">–</div>
              <div class="small" style="opacity:.65;">Esc to close</div>
            </footer>
          </div>
        </div>
      `;
    }

    _cacheElements(){
      const sr=this.shadowRoot;
      this._els.backdrop = sr.querySelector('[data-backdrop]');
      this._els.input = sr.getElementById('vextabInput');
      this._els.parseBtn = sr.querySelector('[data-action="parse"]');
      this._els.playBtn = sr.querySelector('[data-action="play"]');
      this._els.stopBtn = sr.querySelector('[data-action="stop"]');
      this._els.resetBtn = sr.querySelector('[data-action="reset"]');
      this._els.preview = sr.getElementById('previewRegion');
      this._els.tempoRange = sr.getElementById('tempoRange');
      this._els.tempoOut = sr.getElementById('tempoOut');
      this._els.instrumentSelect = sr.getElementById('instrumentSelect');
      this._els.status = sr.getElementById('playerStatus');
      this._els.metrics = sr.getElementById('playMetrics');
      this._els.close = sr.querySelector('[data-close]');
    }

    _wire(){
      this._els.input.value = this._state.code;
      this._els.parseBtn.addEventListener('click',()=>{ this._parseAndRender(); });
      this._els.playBtn.addEventListener('click',()=>{ if(!this._state.playing) this._startPlayback(); });
      this._els.stopBtn.addEventListener('click',()=>{ this._stopPlayback(); });
      this._els.resetBtn.addEventListener('click',()=>{ this._resetPlayback(); });
      this._els.tempoRange.addEventListener('input',()=>{ this._state.tempo=parseInt(this._els.tempoRange.value,10); this._els.tempoOut.textContent = this._state.tempo+' BPM'; });
      this._els.instrumentSelect.addEventListener('change',()=>{ this._state.instrument=this._els.instrumentSelect.value; });
      this._els.close.addEventListener('click',()=> this.hide());
      this._els.backdrop.addEventListener('pointerdown',(e)=>{ if(e.target===this._els.backdrop) this.hide(); });
    }

    _createAudio(){
      const AC = window.AudioContext || window.webkitAudioContext; if(AC){ this._audioCtx = new AC(); }
    }
    _cleanupAudio(){ if(this._audioCtx && this._audioCtx.state!=='closed'){ try{ this._audioCtx.close(); }catch{} } }

    _showInternal(){ window.addEventListener('keydown', this._bindedEscHandler); }
    _hideInternal(){ this._stopPlayback(); window.removeEventListener('keydown', this._bindedEscHandler); this.dispatchEvent(new CustomEvent('vextab-midi:close')); }

    // ===== Parsing =====
    _parseAndRender(){
      this._state.code = this._els.input.value||''; try { const notes=this._parseVexTab(this._state.code); this._state.notes=notes; this._renderPreview(); this._els.playBtn.disabled = notes.length===0; this._els.resetBtn.disabled = notes.length===0; this._els.status.textContent = notes.length? `Ready: ${notes.length} note(s)/chord(s)` : 'Nothing parsed.'; this._els.metrics.textContent = `Chars: ${this._state.code.length} • Lines: ${this._state.code.split(/\n/).length}`; } catch(err){ this._els.preview.innerHTML = `<div style="color:#ff6f91;font-weight:600;">Error: ${err.message}</div>`; this._els.status.textContent='Parse error'; }
    }

    _parseVexTab(code){
      const notes=[]; const lines=code.split('\n'); for(const line of lines){ if(line.includes('notes')){ const stringTuning=[64,59,55,50,45,40]; const bars=line.split('|'); for(const bar of bars){ if(!bar.trim()) continue; let currentDuration=1; const content=bar.replace(/notes\s*/g,'').trim(); const tokens=content.split(/\s+/); for(const token of tokens){ if(!token) continue; if(token.startsWith(':') && !token.includes('::')){ currentDuration = this._parseDuration(token.substring(1)); continue; } if(token.includes('::')){ const parts=token.split('::'); if(parts.length===2){ currentDuration = this._parseDuration(parts[0].substring(1)); const parsed=this._parseNoteString(parts[1], stringTuning, currentDuration); if(parsed){ if(parsed.type==='chord') notes.push(parsed); else notes.push({...parsed,type:'note'}); } continue; } }
          if(token.startsWith('(')){ const chordNotes=token.slice(1,-1).split('.'); const chord=[]; for(const cn of chordNotes){ const parsed=this._parseNoteString(cn,stringTuning,currentDuration); if(parsed && parsed.type!=='chord') chord.push(parsed); } if(chord.length){ notes.push({type:'chord',notes:chord,duration:currentDuration}); } } else if(/\d+[a-z]*\d*\/\d+/.test(token)){ const parsed=this._parseNoteString(token,stringTuning,currentDuration); if(parsed && parsed.type!=='chord') notes.push({type:'note',...parsed}); }
        } } } }
      return notes;
    }
    _parseDuration(dc){ const isDotted=dc.endsWith('d'); const base=isDotted? dc.slice(0,-1): dc; const map={w:4,h:2,q:1,'8':0.5,'16':0.25,'32':0.125,'64':0.0625}; let d=map[base]||1; if(isDotted) d*=1.5; return d; }
    _parseNoteString(noteStr, stringTuning, duration){ const sm=noteStr.match(/\/(\d+)$/); if(!sm) return null; const string=parseInt(sm[1]); if(string<1||string>6) return null; const before=noteStr.substring(0, sm.index); let fret=0, technique=null, targetFret=null, bendAmount=0; if(before.includes('b')){ const m=before.match(/(\d+)b(\d+)/); if(m){ fret=parseInt(m[1]); targetFret=parseInt(m[2]); bendAmount=targetFret-fret; technique='bend'; } } else if(before.includes('h')){ const m=before.match(/(\d+)h(\d+)/); if(m){ fret=parseInt(m[1]); targetFret=parseInt(m[2]); technique='hammer-on'; } } else if(before.includes('p')){ const m=before.match(/(\d+)p(\d+)/); if(m){ fret=parseInt(m[1]); targetFret=parseInt(m[2]); technique='pull-off'; } } else if(before.includes('s')){ const m=before.match(/(\d+)s[l]?(\d+)/); if(m){ fret=parseInt(m[1]); targetFret=parseInt(m[2]); technique='slide'; } } else if(/\d+[vV]/.test(before)){ const m=before.match(/(\d+)[vV]/); if(m){ fret=parseInt(m[1]); technique= before.includes('V') ? 'harsh-vibrato':'vibrato'; } } else if(before.includes('t')){ const m=before.match(/(\d+)t/); if(m){ fret=parseInt(m[1]); technique='tap'; } } else { const fm=before.match(/(\d+)/); if(fm){ fret=parseInt(fm[1]); } }
      const midi=stringTuning[string-1] + fret; const targetMidi= targetFret!==null ? stringTuning[string-1]+targetFret : null; return { midi,targetMidi,duration,fret,string,technique,bendAmount };
    }

    // ===== Preview Rendering =====
    _renderPreview(){ const notes=this._state.notes; if(!notes.length){ this._els.preview.innerHTML = '<em style="opacity:.6;">(No notes parsed)</em>'; return; } let html='<div style="display:grid; gap:.35rem;">'; notes.forEach((note,i)=>{ const dur=this._durationDisplay(note.duration); if(note.type==='chord'){ const chordDisp=note.notes.map(n=>`${n.fret}/${n.string}`).join(' '); html+=`<div style="background:#f5f7fa;border:1px solid #c8d1d9;border-radius:4px;padding:.35rem .45rem;font-size:.6rem;">${i+1}. Chord [${chordDisp}] <span style="color:#173246;font-weight:600;">${dur}</span></div>`; } else { const technique=note.technique? `<span style="color:#422331;font-weight:600;">${note.technique}</span>`:'regular'; let details=`${note.fret}/${note.string}`; if(note.targetMidi!==null){ const targetFret = note.targetMidi - (note.midi - note.fret); details += ` → ${targetFret}/${note.string}`; } html+=`<div style="background:#eef3f7;border:1px solid #c8d1d9;border-radius:4px;padding:.35rem .45rem;font-size:.6rem;">${i+1}. ${details} (${technique}) <span style="color:#173246;font-weight:600;">${dur}</span></div>`; } }); html+=`<div style="margin-top:.4rem;font-weight:600;font-size:.6rem;">Total: ${notes.length}</div></div>`; this._els.preview.innerHTML = html; }
    _durationDisplay(d){ return d===4?'whole':d===2?'half':d===1?'quarter':d===0.5?'eighth':d===0.25?'16th':d===0.125?'32nd':d===1.5?'dotted quarter':d===0.75?'dotted eighth': d+' beats'; }

    // ===== Playback =====
    _startPlayback(){ if(!this._state.notes.length) return; this._stopPlayback(); this._state.playing=true; this._state.currentIndex=-1; this._els.playBtn.disabled=true; this._els.stopBtn.disabled=false; this._els.resetBtn.disabled=false; this._els.status.innerHTML = `Playing <span class="playing-indicator">♪</span>`; let idx=0; const schedule=()=>{ if(idx>=this._state.notes.length){ this._stopPlayback(); return; } const note=this._state.notes[idx]; this._state.currentIndex=idx; const durationSec = note.duration * (60/this._state.tempo); this._playNote(note, durationSec, this._audioCtx.currentTime); idx++; this._timer = setTimeout(schedule, note.duration * (60000/ this._state.tempo)); this._els.metrics.textContent = `${this._state.currentIndex+1} / ${this._state.notes.length}`; }; schedule(); }
    _stopPlayback(){ this._state.playing=false; this._state.currentIndex=-1; clearTimeout(this._timer); this._timer=null; this._els.playBtn.disabled = !this._state.notes.length; this._els.stopBtn.disabled=true; this._els.status.textContent = this._state.notes.length? `Ready: ${this._state.notes.length} note(s)/chord(s)` : 'Idle'; this._activeOscillators.forEach(obj=>{ try{ obj.oscillator.stop(); }catch{} }); this._activeOscillators=[]; }
    _resetPlayback(){ this._stopPlayback(); this._state.currentIndex=-1; this._els.metrics.textContent='–'; }

    _playNote(noteData, noteDuration){ if(!this._audioCtx) return; const ctx=this._audioCtx; if(ctx.state==='suspended') ctx.resume(); const startTime=ctx.currentTime; if(noteData.type==='chord'){ noteData.notes.forEach(n=> this._playIndividual(n, noteDuration, startTime)); } else { this._playIndividual(noteData, noteDuration, startTime); } }
    _playIndividual(note, noteDuration, startTime){ const ctx=this._audioCtx; const freq=440*Math.pow(2,(note.midi-69)/12); const targetFreq = note.targetMidi? 440*Math.pow(2,(note.targetMidi-69)/12): null; let primary=null; switch(this._state.instrument){
        case 'electric-guitar': primary=this._createElectricGuitar(ctx,freq,startTime,noteDuration,note.technique,targetFreq); break;
        case 'acoustic-guitar': primary=this._createAcousticGuitar(ctx,freq,startTime,noteDuration,note.technique,targetFreq); break;
        case 'bass': primary=this._createBass(ctx,freq,startTime,noteDuration,note.technique,targetFreq); break;
        case 'piano': this._createPiano(ctx,freq,startTime,noteDuration,note.technique,targetFreq); return; // piano handles internally
        case 'synth-lead': primary=this._createSynthLead(ctx,freq,startTime,noteDuration,note.technique,targetFreq); break;
        default: primary=this._createElectricGuitar(ctx,freq,startTime,noteDuration,note.technique,targetFreq);
      }
      if(primary && primary.oscillator){ primary.oscillator.start(startTime); primary.oscillator.stop(startTime+noteDuration); this._activeOscillators.push(primary); }
    }

    _applyTechnique(osc,gain,frequency,targetFreq,startTime,noteDuration,technique,baseVol){ osc.frequency.setValueAtTime(frequency,startTime); const ctx=this._audioCtx; switch(technique){
        case 'bend': if(targetFreq) osc.frequency.exponentialRampToValueAtTime(targetFreq, startTime+noteDuration*0.6); gain.gain.setValueAtTime(0,startTime); gain.gain.linearRampToValueAtTime(baseVol,startTime+0.01); gain.gain.exponentialRampToValueAtTime(0.01,startTime+noteDuration); break;
        case 'hammer-on':
        case 'pull-off': if(targetFreq) osc.frequency.exponentialRampToValueAtTime(targetFreq, startTime+noteDuration*0.3); gain.gain.setValueAtTime(0,startTime); gain.gain.linearRampToValueAtTime(baseVol*0.8,startTime+0.005); gain.gain.exponentialRampToValueAtTime(0.01,startTime+noteDuration); break;
        case 'slide': if(targetFreq) osc.frequency.exponentialRampToValueAtTime(targetFreq, startTime+noteDuration*0.8); gain.gain.setValueAtTime(0,startTime); gain.gain.linearRampToValueAtTime(baseVol,startTime+0.01); gain.gain.exponentialRampToValueAtTime(0.01,startTime+noteDuration); break;
        case 'vibrato':
        case 'harsh-vibrato': { const lfo=ctx.createOscillator(); const lfoGain=ctx.createGain(); lfo.frequency.setValueAtTime(technique==='harsh-vibrato'?7:5,startTime); lfoGain.gain.setValueAtTime(technique==='harsh-vibrato'?25:15,startTime); lfo.connect(lfoGain); lfoGain.connect(osc.frequency); lfo.start(startTime); lfo.stop(startTime+noteDuration); this._activeOscillators.push({oscillator:lfo,gainNode:lfoGain}); gain.gain.setValueAtTime(0,startTime); gain.gain.linearRampToValueAtTime(baseVol,startTime+0.01); gain.gain.exponentialRampToValueAtTime(0.01,startTime+noteDuration); break; }
        case 'tap': gain.gain.setValueAtTime(0,startTime); gain.gain.linearRampToValueAtTime(baseVol*1.2,startTime+0.001); gain.gain.exponentialRampToValueAtTime(0.01,startTime+noteDuration*0.8); break;
        default: gain.gain.setValueAtTime(0,startTime); gain.gain.linearRampToValueAtTime(baseVol,startTime+0.01); gain.gain.exponentialRampToValueAtTime(0.01,startTime+noteDuration*0.9); break;
      }
    }
    _createElectricGuitar(ctx,frequency,startTime,dur,tech,targetFreq){ const osc=ctx.createOscillator(); const gain=ctx.createGain(); const filt=ctx.createBiquadFilter(); osc.type='sawtooth'; filt.type='lowpass'; filt.frequency.value=2000; this._applyTechnique(osc,gain,frequency,targetFreq,startTime,dur,tech,0.3); osc.connect(filt); filt.connect(gain); gain.connect(ctx.destination); return {oscillator:osc,gainNode:gain}; }
    _createAcousticGuitar(ctx,frequency,startTime,dur,tech,targetFreq){ const osc1=ctx.createOscillator(); const osc2=ctx.createOscillator(); const gainMain=ctx.createGain(); const master=ctx.createGain(); osc1.type='triangle'; osc2.type='sine'; osc2.detune.value=3; const g1=ctx.createGain(); const g2=ctx.createGain(); g1.gain.value=0.6; g2.gain.value=0.4; this._applyTechnique(osc1,gainMain,frequency,targetFreq,startTime,dur,tech,0.25); osc2.frequency.setValueAtTime(frequency,startTime); if(targetFreq) osc2.frequency.exponentialRampToValueAtTime(targetFreq,startTime+dur*0.6); osc1.connect(g1); osc2.connect(g2); g1.connect(gainMain); g2.connect(gainMain); gainMain.connect(master); master.connect(ctx.destination); osc2.start(startTime); osc2.stop(startTime+dur); this._activeOscillators.push({oscillator:osc2,gainNode:g2}); return {oscillator:osc1,gainNode:master}; }
    _createBass(ctx,frequency,startTime,dur,tech,targetFreq){ const osc=ctx.createOscillator(); const sub=ctx.createOscillator(); const g=ctx.createGain(); const subG=ctx.createGain(); const master=ctx.createGain(); const filt=ctx.createBiquadFilter(); osc.type='sine'; sub.type='sine'; filt.type='lowpass'; filt.frequency.value=800; filt.Q.value=1; g.gain.value=0.7; subG.gain.value=0.3; this._applyTechnique(osc,master,frequency,targetFreq,startTime,dur,tech,0.4); sub.frequency.setValueAtTime(frequency*0.5,startTime); if(targetFreq) sub.frequency.exponentialRampToValueAtTime(targetFreq*0.5,startTime+dur*0.6); osc.connect(g); sub.connect(subG); g.connect(filt); subG.connect(filt); filt.connect(master); master.connect(ctx.destination); sub.start(startTime); sub.stop(startTime+dur); this._activeOscillators.push({oscillator:sub,gainNode:subG}); return {oscillator:osc,gainNode:master}; }
    _createPiano(ctx,frequency,startTime,dur,tech,targetFreq){ const master=ctx.createGain(); const harmonics=[1,2,3,4]; const amps=[1.0,0.5,0.25,0.125]; harmonics.forEach((h,i)=>{ const o=ctx.createOscillator(); const g=ctx.createGain(); o.type='sine'; o.frequency.setValueAtTime(frequency*h,startTime); if(targetFreq) o.frequency.exponentialRampToValueAtTime(targetFreq*h,startTime+dur*0.6); g.gain.setValueAtTime(0,startTime); g.gain.linearRampToValueAtTime(0.15*amps[i],startTime+0.002); g.gain.exponentialRampToValueAtTime(0.01,startTime+dur*0.7); g.gain.linearRampToValueAtTime(0,startTime+dur); o.connect(g); g.connect(master); o.start(startTime); o.stop(startTime+dur); this._activeOscillators.push({oscillator:o,gainNode:g}); }); master.connect(ctx.destination); }
    _createSynthLead(ctx,frequency,startTime,dur,tech,targetFreq){ const osc=ctx.createOscillator(); const gain=ctx.createGain(); const filt=ctx.createBiquadFilter(); osc.type='triangle'; filt.type='lowpass'; filt.frequency.setValueAtTime(frequency*4,startTime); filt.frequency.exponentialRampToValueAtTime(frequency*2,startTime+dur*0.3); filt.Q.value=5; this._applyTechnique(osc,gain,frequency,targetFreq,startTime,dur,tech,0.35); osc.connect(filt); filt.connect(gain); gain.connect(ctx.destination); return {oscillator:osc,gainNode:gain}; }
  }

  if(!customElements.get('vextab-midi-player')){
    customElements.define('vextab-midi-player', VextabMidiPlayer);
  }

  // Convenience global opener if a button with id openMidiPlayer exists
  function wireOpener(){ const btn=document.getElementById('openMidiPlayer'); if(!btn) return; btn.addEventListener('click',()=>{ let el=document.querySelector('vextab-midi-player'); if(!el){ el=document.createElement('vextab-midi-player'); document.body.appendChild(el); }
    // Load current annotations into MIDI player each time button is clicked
    const vexCode = buildVexTabFromAnnotations();
    if(vexCode){ el.setCode(vexCode); }
    el.show();
  }); }

  // Build VexTab source from current annotations (mirrors static-vextab.js logic)
  function buildVexTabFromAnnotations(){
    // Access annotations from global state (set by static-player.js)
    const annotations = window.__MIDI_PLAYER_ANNOTATIONS__ || [];
    if(!annotations.length) return '';
    
    const list = annotations.slice().sort((a,b)=> a.time - b.time);
    const tokens=[];
    
    for(const ann of list){
      const raw=(ann.note||'').trim(); if(!raw) continue;
      if(/^\|$/.test(raw)){ tokens.push('|'); continue; }
      if(/^:(w|h|q|8|16|32|64)d?$/.test(raw)){ tokens.push(raw); continue; }
      // Duration with note: e.g. ":q 5/2"
      const durNoteMatch = raw.match(/^(:(w|h|q|8|16|32|64)d?)\s+(.+)$/);
      if(durNoteMatch){
        tokens.push(durNoteMatch[1]); // duration
        tokens.push(durNoteMatch[3]); // note
        continue;
      }
      if(/^\(([0-9XhptsVvbdu\-]{1,12}\/[1-6])(\.[0-9XhptsVvbdu\-]{1,12}\/[1-6])+\)$/.test(raw)){ tokens.push(raw); continue; }
      if(/^(X\/[1-6])$/.test(raw)){ tokens.push(raw); continue; }
      if(/^[0-9]{1,2}b[0-9]{1,2}[ud]?\/[1-6]$/.test(raw)){ tokens.push(raw); continue; }
      if(/^[0-9]{1,2}[hptsVv][ud]?\/[1-6]$/.test(raw)){ tokens.push(raw); continue; }
      if(/^[0-9]{1,2}[ud]\/[1-6]$/.test(raw)){ tokens.push(raw); continue; }
      if(/^[0-9]{1,2}\/[1-6]$/.test(raw)){ tokens.push(raw); continue; }
      if(/\$.Times-14-bold\.[^$]+\$/.test(raw)){ tokens.push(raw); continue; }
    }
    
    // Build output with default duration if missing
    const out=[]; let haveDur=false; const DUR_RE=/^:(w|h|q|8|16|32|64)d?$/; const DEFAULT=':8';
    for(const t of tokens){
      if(t==='|'){ out.push('|'); haveDur=false; continue; }
      if(DUR_RE.test(t)){ out.push(t); haveDur=true; continue; }
      if(!haveDur) out.push(DEFAULT); out.push(t); haveDur=false;
    }
    
    // Create final VexTab source
    const header = 'tabstave notation=true';
    const notesLine = 'notes ' + out.join(' ');
    return header + '\n' + notesLine;
  }
  if(document.readyState==='complete' || document.readyState==='interactive'){ wireOpener(); } else { document.addEventListener('DOMContentLoaded', wireOpener); }
})();
