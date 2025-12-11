2. Create an options/string-template builder that accounts for VexTab limitations.
    - Provide templates for valid option combinations and sensible fallbacks for unsupported features.
    `tabstave` takes keyword arguments that can be combined.
        - `keyword`	values
        - `notation`	true/false
        - `tablature`	true/false
        - `clef`	treble, alto, tenor, bass, percussion
        - `key`	C, Am, F, Dm, Bb, Gm, Eb, Cm, Ab, Fm, Db, Bbm, Gb, Ebm, Cb, Abm, G, Em, D, Bm, A, F#m, E, C#m, B, G#m, F#, D#m, C#, A#m
time	C, C|, #/#
tuning	standard, dropd, eb, E/5,B/4,G/4,D/4,A/3,E/3
3. Playback each line according to the current playback position; update annotations on every line change.
    - Ensure line-level timing stays in sync with playback and refreshes when the playback cursor moves.
4. Remove all duration notation if it is repeated. This means that for each duration (ex: ":4") is written without any other duration notation before the next ":4" shows up - we only need one. They mark a change, so they dont need to be repeated if the duration is the same as before.
4. Add a string-template builder for note articulations and ornamentation (bends, hammer‑ons, pull‑offs, slides, vibrato, etc.).
    - Produce VexTab-compatible templates for each articulation type.
    - Requirements: 
        - bends uses "b". Example: 7b9/2 = bend on fret 7 up to fret 9 on string 2. another example: 6-7b9b7/3.
        - vibrato: uses "v". Example: 5v/1 = vibrato on fret 5 string 1. Capital V for wide vibrato/harsh vibrato.
        - Muted notes: uses capital "X". Example: X/4 = muted note on string 4.
        - Upstroke/downstroke: uses "u" or "d" respectively. Example: 7u/2 = upstroke on fret 7 string 2.
        - "h" for hammer-on
        - "p" for pull-off
        - "t" for tap
        - "s"  for slide
        - Durations: 
            - "w"/1 = whole note
            - "h"/2 = half note
            - "q"/4 = quarter note
            - "8" = eighth note
            - "16" = sixteenth note
            - "32" = thirty-second note
            - Suffixing a 'd' to the duration indicates a dotted note. For example, :qd.
        All of the above should be added to the fretboard modal with groupings. We can only select one duration per note, and one of h, p, t, s, v, b but how we attack the notes (u/d) can be combined with those. So then we have three groupings we can use we can optionally add to each note. 

5. Add shortcuts to the notes shorthandwriting. Here is an example of how it could look: 4/3 4/3 5/3 7/3 is the same as 4-4-5-7/3. This could be programatically added when song has been marked as completed as we might need to add more notes before that point and maybe inbetween which would change the need for shortcuts. 
5. Add string-template changes to manipulate chord notations.
9. ~~Loop section could also be used to move all annotations within the looped section by dragging the loop edges when holding a key while dragging.~~ **DONE**: SHIFT+drag within or near a loop region now moves all visible (filtered) annotations. Features: real-time visual preview during drag, ALT key for snap-to-grid, Keep/Undo confirmation modal after move.
13. - Enhance fretboard playback mode with adaptive highlighting and speed synchronization. Maybe fading out notes quickly after played so two consecutive notes are easier to see. Change the animation of the played notes to be more distinct. Can we also make the string vibrate from the note being played?
15. Add undo/redo history for annotation edits, moves, and deletions in the static prototype.
16. - Implement JSON import/export for annotations to enable sharing and backup across browsers. Would need to include the video as well then - based on hash it could be shared separate, and we should consider possibility to override the hash with a new video.
17. - Improve accessibility: add ARIA labels, focus order, and keyboard navigation for modals and fretboard.
18. - Visual feedback for cursor changes near movable edges and annotation markers.
19. - Persist panel split width and UI preferences in local storage.
20. Add a “recent files” or “history” panel for quick access to previously loaded media.
21. Information on front page about needing to grant file access permissions in some browsers (like Chrome) for the app to work properly.
22. Add information on testing limited to Chrome only.
23. Add a “dark mode” and other accessibility color themes that affects most if not all parts of the UI with a bunch of variables to tweak colors. A theme switcher and a theme editor would be good.
24. Provide a “demo mode” with sample media and annotations for onboarding/testing.
25. Guided walkthrough when first using the app by focusing on and explaining key UI elements and features.
31. Use the Snap grid (if turned on) to create new annotations directly from the fretboard modal by clicking "add to next snap point"
    - If snap grid is disabled, the button for adding to next snap point should be disabled as well.
33. Interactive direct annotation by clicking interactive fretboard.
    - Clicking on the fretboard at a specific time position adds an annotation at that time for the selected string and fret.
    - Should respect snap-to-grid if enabled.
    - Provide visual feedback (e.g., highlight the clicked position briefly).
    - Update the annotation list and waveform view immediately after adding.
    - The fretboard exists in the static prototype but is not interactive yet. (located in the "interactive" tab)