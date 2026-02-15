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
      const notes = [];
      const lines = code.split('\n');
      const stringTuning = [64, 59, 55, 50, 45, 40]; // E4, B3, G3, D3, A2, E2 (standard tuning MIDI)
      
      for (const line of lines) {
        if (!line.includes('notes')) continue;
        
        const bars = line.split('|');
        for (const bar of bars) {
          if (!bar.trim()) continue;
          let currentDuration = 1; // quarter note default
          const content = bar.replace(/notes\s*/g, '').trim();
          const tokens = content.split(/\s+/);
          
          for (const token of tokens) {
            if (!token) continue;
            
            // Duration change: :q, :8, :16d, etc.
            if (token.startsWith(':') && !token.includes('::')) {
              currentDuration = this._parseDuration(token.substring(1));
              continue;
            }
            
            // Inline duration with note: :8:5/2 format
            if (token.includes('::')) {
              const parts = token.split('::');
              if (parts.length === 2) {
                currentDuration = this._parseDuration(parts[0].substring(1));
                const parsed = this._parseNoteToken(parts[1], stringTuning, currentDuration);
                notes.push(...parsed);
              }
              continue;
            }
            
            // Chord: (5/2.7/3.9/4)
            if (token.startsWith('(')) {
              const inner = token.slice(1, -1);
              const chordParts = inner.split('.');
              const chord = [];
              for (const cn of chordParts) {
                const parsed = this._parseNoteToken(cn.trim(), stringTuning, currentDuration);
                chord.push(...parsed);
              }
              if (chord.length) {
                notes.push({ type: 'chord', notes: chord, duration: currentDuration });
              }
              continue;
            }
            
            // Sequence shorthand: 5-7-9/2 expands to 5/2 7/2 9/2
            if (/^[t]?\d+(-\d+)+\/\d+$/.test(token)) {
              const seqMatch = token.match(/^([t]?)(.+)\/(\d+)$/);
              if (seqMatch) {
                const prefix = seqMatch[1]; // 't' for tap or empty
                const fretsPart = seqMatch[2];
                const stringNum = seqMatch[3];
                const frets = fretsPart.split('-');
                for (const f of frets) {
                  const noteStr = prefix + f + '/' + stringNum;
                  const parsed = this._parseNoteToken(noteStr, stringTuning, currentDuration);
                  notes.push(...parsed);
                }
              }
              continue;
            }
            
            // Standard note patterns (including tap prefix): t12/1, 5/2, 7h9/2, etc.
            if (/^[tT]?\d+[a-zA-Z]*\d*\/\d+$/.test(token) || /^X\/\d+$/.test(token)) {
              const parsed = this._parseNoteToken(token, stringTuning, currentDuration);
              notes.push(...parsed);
            }
          }
        }
      }
      return notes;
    }
    
    _parseDuration(dc) {
      const isDotted = dc.endsWith('d');
      const base = isDotted ? dc.slice(0, -1) : dc;
      const map = { w: 4, h: 2, q: 1, '8': 0.5, '16': 0.25, '32': 0.125, '64': 0.0625 };
      let d = map[base] || 1;
      if (isDotted) d *= 1.5;
      return d;
    }
    
    // Parse a single note token and return array of note objects
    _parseNoteToken(noteStr, stringTuning, duration) {
      const sm = noteStr.match(/\/(\d+)$/);
      if (!sm) return [];
      
      const string = parseInt(sm[1]);
      if (string < 1 || string > 6) return [];
      
      const before = noteStr.substring(0, sm.index);
      let fret = 0, technique = null, targetFret = null, bendAmount = 0;
      
      // TAP: t12/1 - 't' prefix before fret number (VexTab correct syntax)
      if (/^[tT]\d+/.test(before)) {
        const m = before.match(/^[tT](\d+)/);
        if (m) {
          fret = parseInt(m[1]);
          technique = 'tap';
        }
      }
      // BEND: 7b9/2
      else if (before.includes('b') && /\d+b\d+/.test(before)) {
        const m = before.match(/(\d+)b(\d+)/);
        if (m) {
          fret = parseInt(m[1]);
          targetFret = parseInt(m[2]);
          bendAmount = targetFret - fret;
          technique = 'bend';
        }
      }
      // HAMMER-ON: 5h7/1
      else if (before.includes('h') && /\d+h\d+/.test(before)) {
        const m = before.match(/(\d+)h(\d+)/);
        if (m) {
          fret = parseInt(m[1]);
          targetFret = parseInt(m[2]);
          technique = 'hammer-on';
        }
      }
      // PULL-OFF: 7p5/1
      else if (before.includes('p') && /\d+p\d+/.test(before)) {
        const m = before.match(/(\d+)p(\d+)/);
        if (m) {
          fret = parseInt(m[1]);
          targetFret = parseInt(m[2]);
          technique = 'pull-off';
        }
      }
      // SLIDE: 5s7/1 or 5sl7/1
      else if (before.includes('s') && /\d+s[l]?\d+/.test(before)) {
        const m = before.match(/(\d+)s[l]?(\d+)/);
        if (m) {
          fret = parseInt(m[1]);
          targetFret = parseInt(m[2]);
          technique = 'slide';
        }
      }
      // VIBRATO: 5v/1 or 5V/1
      else if (/\d+[vV]$/.test(before)) {
        const m = before.match(/(\d+)([vV])/);
        if (m) {
          fret = parseInt(m[1]);
          technique = m[2] === 'V' ? 'harsh-vibrato' : 'vibrato';
        }
      }
      // MUTED: X/4
      else if (before === 'X' || before === 'x') {
        fret = 0;
        technique = 'muted';
      }
      // UPSTROKE/DOWNSTROKE: 7u/2, 7d/2
      else if (/\d+[ud]$/.test(before)) {
        const m = before.match(/(\d+)([ud])/);
        if (m) {
          fret = parseInt(m[1]);
          technique = m[2] === 'u' ? 'upstroke' : 'downstroke';
        }
      }
      // Plain fret number
      else {
        const fm = before.match(/(\d+)/);
        if (fm) {
          fret = parseInt(fm[1]);
        }
      }
      
      const midi = stringTuning[string - 1] + fret;
      const targetMidi = targetFret !== null ? stringTuning[string - 1] + targetFret : null;
      
      return [{
        type: 'note',
        midi,
        targetMidi,
        duration,
        fret,
        string,
        technique,
        bendAmount
      }];
    }

    // ===== Preview Rendering =====
    _renderPreview(){ const notes=this._state.notes; if(!notes.length){ this._els.preview.innerHTML = '<em style="opacity:.6;">(No notes parsed)</em>'; return; } let html='<div style="display:grid; gap:.35rem;">'; notes.forEach((note,i)=>{ const dur=this._durationDisplay(note.duration); if(note.type==='chord'){ const chordDisp=note.notes.map(n=>`${n.fret}/${n.string}`).join(' '); html+=`<div style="background:#f5f7fa;border:1px solid #c8d1d9;border-radius:4px;padding:.35rem .45rem;font-size:.6rem;">${i+1}. Chord [${chordDisp}] <span style="color:#173246;font-weight:600;">${dur}</span></div>`; } else { const technique=note.technique? `<span style="color:#422331;font-weight:600;">${note.technique}</span>`:'regular'; let details=`${note.fret}/${note.string}`; if(note.targetMidi!==null){ const targetFret = note.targetMidi - (note.midi - note.fret); details += ` → ${targetFret}/${note.string}`; } html+=`<div style="background:#eef3f7;border:1px solid #c8d1d9;border-radius:4px;padding:.35rem .45rem;font-size:.6rem;">${i+1}. ${details} (${technique}) <span style="color:#173246;font-weight:600;">${dur}</span></div>`; } }); html+=`<div style="margin-top:.4rem;font-weight:600;font-size:.6rem;">Total: ${notes.length}</div></div>`; this._els.preview.innerHTML = html; }
    _durationDisplay(d){ return d===4?'whole':d===2?'half':d===1?'quarter':d===0.5?'eighth':d===0.25?'16th':d===0.125?'32nd':d===1.5?'dotted quarter':d===0.75?'dotted eighth': d+' beats'; }

    // ===== Playback =====
    _startPlayback(){ 
      if(!this._state.notes.length) return; 
      this._stopPlayback(); 
      this._state.playing=true; 
      this._state.currentIndex=-1; 
      this._els.playBtn.disabled=true; 
      this._els.stopBtn.disabled=false; 
      this._els.resetBtn.disabled=false; 
      this._els.status.innerHTML = `Playing <span class="playing-indicator">♪</span>`; 
      
      let idx=0; 
      const schedule=()=>{ 
        if(idx>=this._state.notes.length){ this._stopPlayback(); return; } 
        const note=this._state.notes[idx]; 
        this._state.currentIndex=idx; 
        const durationSec = note.duration * (60/this._state.tempo); 
        this._playNote(note, durationSec, this._audioCtx.currentTime); 
        idx++; 
        this._timer = setTimeout(schedule, note.duration * (60000/ this._state.tempo)); 
        this._els.metrics.textContent = `${this._state.currentIndex+1} / ${this._state.notes.length}`; 
      }; 
      schedule(); 
    }
    
    _stopPlayback(){ 
      this._state.playing=false; 
      this._state.currentIndex=-1; 
      clearTimeout(this._timer); 
      this._timer=null; 
      this._els.playBtn.disabled = !this._state.notes.length; 
      this._els.stopBtn.disabled=true; 
      this._els.status.textContent = this._state.notes.length? `Ready: ${this._state.notes.length} note(s)/chord(s)` : 'Idle'; 
      // Stop all active sound sources
      this._activeOscillators.forEach(obj=>{ 
        try { 
          if (obj.oscillator) obj.oscillator.stop(); 
          if (obj.noiseSource) obj.noiseSource.stop();
        } catch{} 
      }); 
      this._activeOscillators=[]; 
    }
    
    _resetPlayback(){ this._stopPlayback(); this._state.currentIndex=-1; this._els.metrics.textContent='–'; }

    _playNote(noteData, noteDuration){ 
      if(!this._audioCtx) return; 
      const ctx=this._audioCtx; 
      if(ctx.state==='suspended') ctx.resume(); 
      const startTime=ctx.currentTime; 
      
      if(noteData.type==='chord'){ 
        // Slight stagger for strummed effect
        noteData.notes.forEach((n, i) => {
          const stagger = i * 0.012; // 12ms between strings
          this._playIndividual(n, noteDuration, startTime + stagger);
        }); 
      } else { 
        this._playIndividual(noteData, noteDuration, startTime); 
      } 
    }
    
    _playIndividual(note, noteDuration, startTime){ 
      const ctx = this._audioCtx; 
      const freq = 440 * Math.pow(2, (note.midi - 69) / 12); 
      const targetFreq = note.targetMidi ? 440 * Math.pow(2, (note.targetMidi - 69) / 12) : null; 
      
      // Handle muted notes
      if (note.technique === 'muted') {
        this._createMutedNote(ctx, startTime, noteDuration);
        return;
      }
      
      switch(this._state.instrument){
        case 'electric-guitar': 
          this._createElectricGuitar(ctx, freq, startTime, noteDuration, note.technique, targetFreq, note.string); 
          break;
        case 'acoustic-guitar': 
          this._createAcousticGuitar(ctx, freq, startTime, noteDuration, note.technique, targetFreq, note.string); 
          break;
        case 'bass': 
          this._createBass(ctx, freq, startTime, noteDuration, note.technique, targetFreq); 
          break;
        case 'piano': 
          this._createPiano(ctx, freq, startTime, noteDuration, note.technique, targetFreq); 
          break;
        case 'synth-lead': 
          this._createSynthLead(ctx, freq, startTime, noteDuration, note.technique, targetFreq); 
          break;
        default: 
          this._createElectricGuitar(ctx, freq, startTime, noteDuration, note.technique, targetFreq, note.string);
      }
    }

    // ===== Improved Electric Guitar (oscillator-based, no feedback) =====
    _createElectricGuitar(ctx, frequency, startTime, dur, technique, targetFreq, stringNum = 3) {
      // Multi-oscillator approach for rich guitar tone
      const harmonics = [1, 2, 3, 4, 5];
      const harmonicAmps = [0.25, 0.15, 0.08, 0.04, 0.02];
      const types = ['sawtooth', 'sawtooth', 'triangle', 'sine', 'sine'];
      
      // Brightness varies by string (higher strings = brighter)
      const brightness = 1500 + (7 - (stringNum || 3)) * 400;
      
      harmonics.forEach((h, i) => {
        const osc = ctx.createOscillator();
        const oscGain = ctx.createGain();
        const filt = ctx.createBiquadFilter();
        
        osc.type = types[i];
        osc.frequency.setValueAtTime(frequency * h, startTime);
        
        // Slight detune for richness
        if (i > 0) {
          osc.detune.value = (Math.random() - 0.5) * 8;
        }
        
        // Apply technique pitch modulations
        this._applyTechniquePitch(osc, technique, frequency * h, targetFreq ? targetFreq * h : null, startTime, dur);
        
        // Filter for electric guitar character
        filt.type = 'lowpass';
        filt.frequency.value = brightness / h;
        filt.Q.value = 0.7;
        
        // Pluck envelope - quick attack, moderate decay
        const amp = harmonicAmps[i];
        oscGain.gain.setValueAtTime(0, startTime);
        oscGain.gain.linearRampToValueAtTime(amp, startTime + 0.003);
        oscGain.gain.setTargetAtTime(amp * 0.6, startTime + 0.02, 0.05);
        oscGain.gain.exponentialRampToValueAtTime(0.001, startTime + dur);
        
        osc.connect(filt);
        filt.connect(oscGain);
        oscGain.connect(ctx.destination);
        
        osc.start(startTime);
        osc.stop(startTime + dur + 0.05);
        this._activeOscillators.push({ oscillator: osc, gainNode: oscGain });
      });
      
      // Add pluck transient (noise burst)
      this._addPluckNoise(ctx, startTime, 0.008, 0.12, brightness);
      
      // Add vibrato if needed
      if (technique === 'vibrato' || technique === 'harsh-vibrato') {
        // Vibrato is handled per-oscillator via technique
      }
    }

    // ===== Improved Acoustic Guitar =====
    _createAcousticGuitar(ctx, frequency, startTime, dur, technique, targetFreq, stringNum = 3) {
      // Warmer, rounder tone than electric
      const harmonics = [1, 2, 3, 4, 5, 6];
      const harmonicAmps = [0.22, 0.18, 0.10, 0.05, 0.03, 0.015];
      
      const brightness = 2500 + (7 - (stringNum || 3)) * 300;
      
      harmonics.forEach((h, i) => {
        const osc = ctx.createOscillator();
        const oscGain = ctx.createGain();
        const filt = ctx.createBiquadFilter();
        
        // Mix of sine and triangle for acoustic warmth
        osc.type = i < 2 ? 'triangle' : 'sine';
        osc.frequency.setValueAtTime(frequency * h, startTime);
        
        // Slight chorus detune
        if (i > 0) {
          osc.detune.value = (Math.random() - 0.5) * 5;
        }
        
        this._applyTechniquePitch(osc, technique, frequency * h, targetFreq ? targetFreq * h : null, startTime, dur);
        
        // Body resonance simulation
        filt.type = 'peaking';
        filt.frequency.value = 200 + h * 80;
        filt.Q.value = 1;
        filt.gain.value = 2;
        
        // Softer envelope with longer sustain
        const amp = harmonicAmps[i];
        oscGain.gain.setValueAtTime(0, startTime);
        oscGain.gain.linearRampToValueAtTime(amp, startTime + 0.006);
        oscGain.gain.setTargetAtTime(amp * 0.4, startTime + 0.05, 0.12);
        oscGain.gain.exponentialRampToValueAtTime(0.001, startTime + dur);
        
        osc.connect(filt);
        filt.connect(oscGain);
        oscGain.connect(ctx.destination);
        
        osc.start(startTime);
        osc.stop(startTime + dur + 0.05);
        this._activeOscillators.push({ oscillator: osc, gainNode: oscGain });
      });
      
      // Softer pluck for acoustic
      this._addPluckNoise(ctx, startTime, 0.012, 0.08, brightness * 0.7);
    }

    // ===== Improved Bass =====
    _createBass(ctx, frequency, startTime, dur, technique, targetFreq) {
      // Fundamental + sub-octave for thick bass
      const tones = [
        { ratio: 0.5, amp: 0.15, type: 'sine' },   // Sub-octave
        { ratio: 1, amp: 0.3, type: 'sine' },      // Fundamental
        { ratio: 2, amp: 0.08, type: 'triangle' }, // Octave
        { ratio: 3, amp: 0.03, type: 'sine' }      // Fifth
      ];
      
      tones.forEach(tone => {
        const osc = ctx.createOscillator();
        const oscGain = ctx.createGain();
        const filt = ctx.createBiquadFilter();
        
        osc.type = tone.type;
        osc.frequency.setValueAtTime(frequency * tone.ratio, startTime);
        
        this._applyTechniquePitch(osc, technique, frequency * tone.ratio, 
          targetFreq ? targetFreq * tone.ratio : null, startTime, dur);
        
        // Bass lowpass
        filt.type = 'lowpass';
        filt.frequency.value = 800;
        filt.Q.value = 0.5;
        
        // Punchy envelope
        oscGain.gain.setValueAtTime(0, startTime);
        oscGain.gain.linearRampToValueAtTime(tone.amp, startTime + 0.008);
        oscGain.gain.setTargetAtTime(tone.amp * 0.7, startTime + 0.04, 0.1);
        oscGain.gain.exponentialRampToValueAtTime(0.001, startTime + dur);
        
        osc.connect(filt);
        filt.connect(oscGain);
        oscGain.connect(ctx.destination);
        
        osc.start(startTime);
        osc.stop(startTime + dur + 0.05);
        this._activeOscillators.push({ oscillator: osc, gainNode: oscGain });
      });
      
      // Subtle finger/pick attack
      this._addPluckNoise(ctx, startTime, 0.006, 0.06, 400);
    }

    // ===== Improved Piano =====
    _createPiano(ctx, frequency, startTime, dur, technique, targetFreq) {
      const harmonics = [1, 2, 3, 4, 5, 6, 7, 8];
      const harmonicAmps = [1.0, 0.5, 0.33, 0.25, 0.2, 0.15, 0.1, 0.08];
      const detunes = [0, 1, 0, -1, 1, -1, 0, 1]; // Slight beating for warmth
      
      harmonics.forEach((h, i) => {
        const osc = ctx.createOscillator();
        const oscGain = ctx.createGain();
        
        osc.type = 'sine';
        osc.frequency.setValueAtTime(frequency * h, startTime);
        osc.detune.value = detunes[i];
        
        // Piano-style envelope: instant attack, long decay
        const amp = harmonicAmps[i] * 0.1;
        // Higher harmonics decay faster
        const decayRate = 0.3 + i * 0.08;
        
        oscGain.gain.setValueAtTime(0, startTime);
        oscGain.gain.linearRampToValueAtTime(amp, startTime + 0.002);
        oscGain.gain.setTargetAtTime(amp * 0.5, startTime + 0.03, 0.15);
        oscGain.gain.exponentialRampToValueAtTime(0.001, startTime + Math.max(0.05, dur * (1 - decayRate)));
        
        osc.connect(oscGain);
        oscGain.connect(ctx.destination);
        
        osc.start(startTime);
        osc.stop(startTime + dur + 0.1);
        this._activeOscillators.push({ oscillator: osc, gainNode: oscGain });
      });
      
      // Hammer attack noise
      this._addPluckNoise(ctx, startTime, 0.004, 0.15, 3000);
    }

    // ===== Synth Lead =====
    _createSynthLead(ctx, frequency, startTime, dur, technique, targetFreq) {
      const detunes = [-8, 0, 8];
      const types = ['sawtooth', 'square', 'sawtooth'];
      const amps = [0.12, 0.06, 0.12];
      
      // Filter with sweep
      const masterFilter = ctx.createBiquadFilter();
      masterFilter.type = 'lowpass';
      masterFilter.Q.value = 6;
      masterFilter.frequency.setValueAtTime(frequency * 5, startTime);
      masterFilter.frequency.exponentialRampToValueAtTime(frequency * 2, startTime + dur * 0.4);
      masterFilter.connect(ctx.destination);
      
      detunes.forEach((d, i) => {
        const osc = ctx.createOscillator();
        const oscGain = ctx.createGain();
        
        osc.type = types[i];
        osc.frequency.setValueAtTime(frequency, startTime);
        osc.detune.value = d;
        
        this._applyTechniquePitch(osc, technique, frequency, targetFreq, startTime, dur);
        
        // Synth envelope
        oscGain.gain.setValueAtTime(0, startTime);
        oscGain.gain.linearRampToValueAtTime(amps[i], startTime + 0.015);
        oscGain.gain.setTargetAtTime(amps[i] * 0.75, startTime + 0.1, 0.1);
        oscGain.gain.exponentialRampToValueAtTime(0.001, startTime + dur);
        
        osc.connect(oscGain);
        oscGain.connect(masterFilter);
        
        osc.start(startTime);
        osc.stop(startTime + dur + 0.05);
        this._activeOscillators.push({ oscillator: osc, gainNode: oscGain });
      });
    }

    // ===== Helper: Apply technique pitch modulations =====
    _applyTechniquePitch(osc, technique, frequency, targetFreq, startTime, dur) {
      if (technique === 'bend' && targetFreq) {
        osc.frequency.exponentialRampToValueAtTime(targetFreq, startTime + dur * 0.5);
      } else if ((technique === 'hammer-on' || technique === 'pull-off') && targetFreq) {
        osc.frequency.setValueAtTime(frequency, startTime);
        osc.frequency.exponentialRampToValueAtTime(targetFreq, startTime + dur * 0.15);
      } else if (technique === 'slide' && targetFreq) {
        osc.frequency.exponentialRampToValueAtTime(targetFreq, startTime + dur * 0.7);
      } else if (technique === 'vibrato') {
        // Add vibrato LFO
        const ctx = osc.context;
        const lfo = ctx.createOscillator();
        const lfoGain = ctx.createGain();
        lfo.frequency.value = 5;
        lfoGain.gain.value = frequency * 0.02; // 2% pitch variation
        lfo.connect(lfoGain);
        lfoGain.connect(osc.frequency);
        lfo.start(startTime);
        lfo.stop(startTime + dur);
        this._activeOscillators.push({ oscillator: lfo });
      } else if (technique === 'harsh-vibrato') {
        const ctx = osc.context;
        const lfo = ctx.createOscillator();
        const lfoGain = ctx.createGain();
        lfo.frequency.value = 7;
        lfoGain.gain.value = frequency * 0.04; // 4% pitch variation
        lfo.connect(lfoGain);
        lfoGain.connect(osc.frequency);
        lfo.start(startTime);
        lfo.stop(startTime + dur);
        this._activeOscillators.push({ oscillator: lfo });
      }
    }

    // ===== Helper: Add pluck/attack noise =====
    _addPluckNoise(ctx, startTime, duration, amp, filterFreq) {
      const bufferSize = Math.ceil(ctx.sampleRate * duration);
      const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const noiseData = noiseBuffer.getChannelData(0);
      
      for (let i = 0; i < bufferSize; i++) {
        noiseData[i] = (Math.random() * 2 - 1);
      }
      
      const noiseSource = ctx.createBufferSource();
      noiseSource.buffer = noiseBuffer;
      
      const noiseGain = ctx.createGain();
      noiseGain.gain.setValueAtTime(amp, startTime);
      noiseGain.gain.exponentialRampToValueAtTime(0.001, startTime + duration);
      
      const filter = ctx.createBiquadFilter();
      filter.type = 'highpass';
      filter.frequency.value = filterFreq;
      
      noiseSource.connect(filter);
      filter.connect(noiseGain);
      noiseGain.connect(ctx.destination);
      
      noiseSource.start(startTime);
      noiseSource.stop(startTime + duration + 0.01);
      this._activeOscillators.push({ noiseSource });
    }

    // ===== Muted note (ghost note) =====
    _createMutedNote(ctx, startTime, dur) {
      const bufferSize = Math.ceil(ctx.sampleRate * 0.03);
      const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const noiseData = noiseBuffer.getChannelData(0);
      
      for (let i = 0; i < bufferSize; i++) {
        noiseData[i] = (Math.random() * 2 - 1);
      }
      
      const noiseSource = ctx.createBufferSource();
      noiseSource.buffer = noiseBuffer;
      
      const noiseGain = ctx.createGain();
      noiseGain.gain.setValueAtTime(0.12, startTime);
      noiseGain.gain.exponentialRampToValueAtTime(0.001, startTime + 0.025);
      
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 300;
      filter.Q.value = 3;
      
      noiseSource.connect(filter);
      filter.connect(noiseGain);
      noiseGain.connect(ctx.destination);
      
      noiseSource.start(startTime);
      noiseSource.stop(startTime + 0.035);
      this._activeOscillators.push({ noiseSource });
    }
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
