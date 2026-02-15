# Notes Syntax
WIP - compact guide to VexTab's notes syntax for guitar tablature.

Refer to the full VexTab tutorial for more details:
https://www.vexflow.com/vextab/tutorial.html


| What        | How                                                           | Example                    | Notes                                                    |
| ----------- | ------------------------------------------------------------- | -------------------------- | -------------------------------------------------------- |
| Fret        | `<fret>/<string>`                                             | `7/2`                      | Fret 7 on string 2                                       |
| Open string | `0/<string>`                                                  | `0/4`                      | Open string on string 4                                  |
| Chords      | `(<note1>.<note2>.<note3>)`                                   | `(7/2 . 5/3 . 0/4)`        | Optionally as many notes as needed. Parentheses optional |
| Sequences   | `<note>/<string> <note>/<string>` OR `<note>-<note>/<string>` | `5/2 7/2 9/2` OR `5-7-9/2` | Sequence of notes on the same string. Spaces optional    |

# Techniques

| What       | How   | Ex. single | Ex. seq.         | Ex. chord             | Notes                                   |
| ---------- | ----- | ---------- | ---------------- | --------------------- | --------------------------------------- |
| Bend       | b     | `7b9/2`    | `6-7b9b7/3`      | `(7b5/2 . 7b5/3)`     |                                         |
| Vibrato    | v / V | `5v/1`     | `:4 4v/3 5-79/2` | `(5V/1 . 7v/2 . 9/3)` | In chords, last symbol takes precedence |
| Muted      | X     | `X/4`      | —                | —                     | Muted note (no sound)                   |
| Upstroke   | u     | `7u/2`     | —                | —                     |                                         |
| Downstroke | d     | `7d/2`     | —                | —                     |                                         |
| Hammer‑on  | h     | `5h7/1`    | —                | —                     |                                         |
| Pull‑off   | p     | `7p5/1`    | —                | —                     |                                         |
| Tap        | t     | `t12/1`    | —                | —                     |                                         |
| Slide      | s     | `5s7/1`    | —                | —                     |                                         |
        

# Durations
Durations are applied before a note, and works all the way until a new duration is specified, but can also be specified per note if that is preferred.

| What               | How       | Notes                                                      |
| ------------------ | --------- | ---------------------------------------------------------- |
| Whole note         | `w` / `1` |                                                            |
| Half note          | `h` / `2` |                                                            |
| Tuplet: Triplet    | `^3^`     | Makes into a triplet on the current duration type.         |
| Quarter note       | `q` / `4` |                                                            |
| Tuplet: Quintuplet | `^5^`     | Makes into a quintuplet on the current duration type.      |
| Tuplet: Sextuplet  | `^6^`     | Makes into a sextuplet on the current duration type.       |
| Tuplet: Septuplet  | `^7^`     | Makes into a septuplet on the current duration type.       |
| Eighth note        | `8`       |                                                            |
| Sixteenth note     | `16`      |                                                            |
| Thirty-second note | `32`      |                                                            |
| Dotted note        | `d`       | Suffix to any of the above (e.g., `qd` for dotted quarter) |
| Break (no sound)   | `##`      | Adjust height by adding number in middle (0–4): `#0#`      |

Notes:
- Tuplets can be combined with many more subdivisions than listed above, as VexTab calculates it out.


# Edge cases / Alternatives

- *Changing rhythm* within a shorthand one-string run: `notes t:16:9s:8:3s:16:0/4`
    - Tap 9th fret as sixteenth note
    - Slide to 3rd fret as eighth note
    - Slide to open string as sixteenth note


# Annotations (lyrics, text, chords)
Annotation tokens live inside dollar signs (`$...$`). Comma-separated items map to preceding notes — use matching counts for predictable results.

| What                          | How                                                      | Example                   | Notes                                                                        |
| ----------------------------- | -------------------------------------------------------- | ------------------------- | ---------------------------------------------------------------------------- |
| Single note text              | `$TEXT$`                                                 | `$.Your Text Here$`       | Maps to the preceding note.                                                  |
| Multiple note text            | `$TEXT,TEXT$`                                            | `$.Your,Text,Here$`       | Comma-separated items map to preceding notes (good for lyrics).              |
| Positioning (above)           | `$.top.$`                                                | `$.top.$ $.Blah!$`        | Prefix the affected annotation.                                              |
| Positioning (below)           | `$.bottom.$`                                             | `$.bottom.$ $.Hey$`       | Prefix the affected annotation.                                              |
| Preset styles                 | Prefix with `.big.` / `.medium.` / `.italic.` inside `$` | `$.big.C Major$`          | Built-in presets: `big`, `medium`, `italic`.                                 |
| Custom styles                 | Prefix with `.Face-Size-Style.` inside `$`               | `$.Times-14-italic.Blah$` | Specify font face, size, style (format: `Face-Size-Style.Text`).             |
| Multiple tokens               | Use multiple `$...$` tokens on same `notes` line         | `$.top.$ $Fi,Ga,Ro!$`     | Positioning or style tokens affect following annotation tokens on that line. |
| Chord / multi-note annotation | Place annotation after chord or grouped notes            | `notes (5/2 . 7/3) $.A7$` | Annotation attaches to the chord/group as one logical item.                  |
| Style + positioning combo     | Combine tokens sequentially                              | `$.top.$ $.big.C$`        | Positioning token then styled annotation — both apply.                       |
| Mismatched counts             | When annotation count != note count                      | `$.a,b$`                  | Items map sequentially; ensure counts match for predictable mapping.         |

Example (simple lyrics and positioning):
```
vexflow.com
tabstave notation=true time=4/4 key=Ab
tuning=eb
notes :q 5/5 5/4 5/3 ^3^ $Fi,Ga,Ro!$ :h 4/4 $.top.$ $Blah!$
```

Example (preset + custom style usage):
```
vexflow.com
tabstave notation=true key=A
notes :q (5/2.5/3.7/4) $.big.A7#9$ 5h6/3 7/4 |
notes :8 7/4 $.italic.sweep$ 6/3 5/2 3v/1 :q 7v/5 $.Arial-10-bold.P.H$ :8 3s5/5
```

Notes:
- Positioning commands (`$.top.$` / `$.bottom.$`) affect subsequent tokens on the same `notes` line.
- Style prefixes must appear before the visible text and inside the same `$...$` block (e.g., `$.big.MyText$` or `$.Arial-10-bold.MyText$`).
