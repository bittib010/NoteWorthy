# NoteWorthy

A browser-based guitar transcription tool. Load a media file, view the waveform, annotate notes/chords/bars with precise timing, and loop sections for practice. Runs entirely in your browser—nothing is uploaded.

> **Browser Support:** Chrome/Edge required (uses File System Access API).

## Quick Start

1. Start a nodeserver (e.g., `npx http-server .` in the repo root)
2. Navigate to `http://localhost:8080/player.html` in Chrome/Edge
3. Click **Pick Media** → select audio/video (MP4, WebM, MP3, etc.) - preferrably by adding files to the library folder in root first for card view.
4. Add annotations using the keyboard shortcuts below
5. Reload the same file anytime—annotations persist via content hash

## Keyboard Shortcuts

| Key | Action |
|-----|--------|
| `N` | Open fretboard modal (click frets, double-click for single note) |
| `C` | Add chord text annotation |
| `B` | Add bar marker (`Shift+B` for double bar) |
| `Space` | Play/pause |
| `Delete` | Remove selected annotation |
| `T` | Open VexTab editor |

## Mouse Controls

| Action | How |
|--------|-----|
| Seek | Left-click waveform |
| Loop | Right-drag on waveform |
| Move annotation | `Shift`+drag the diamond marker |
| Snap to grid | Hold `Alt` while dragging |
| Batch move | `Shift`+drag inside a loop region |
| Zoom | Scroll wheel over waveform |

## Features

- **Waveform display** with zoom, pan, and overview minimap
- **A/B looping** with resizable edges
- **Snap-to-grid** (adaptive subdivision based on bar markers)
- **Fretboard modal** for note/chord entry with articulation support
- **VexTab integration** for notation preview and export
- **Playback highlighting** on interactive fretboard
- **Batch annotation move** within loop regions
- **Library view** showing media files sorted by annotation count

### Storage

- **IndexedDB** (`PH_ANN_DB`): Annotations keyed by SHA-256 file hash
- **IndexedDB** (`PH_LIB_DB`): File handles for reopening
- **localStorage**: UI preferences

### VexTab MIDI Player

A `<vextab-midi-player>` web component is included for VexTab notation preview with synthesized playback.

```html
<vextab-midi-player></vextab-midi-player>
<script>
  document.querySelector('vextab-midi-player').show();
</script>
```

## License

MIT
