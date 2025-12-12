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

5. Add shortcuts to the notes shorthandwriting. Here is an example of how it could look: 4/3 4/3 5/3 7/3 is the same as 4-4-5-7/3. This could be programatically added when song has been marked as completed as we might need to add more notes before that point and maybe inbetween which would change the need for shortcuts. 
6. Add string-template changes to manipulate chord notations.
7.  - Enhance fretboard playback mode with adaptive highlighting and speed synchronization. Maybe fading out notes quickly after played so two consecutive notes are easier to see. Change the animation of the played notes to be more distinct. Can we also make the string vibrate from the note being played?
8.  Add undo/redo history for annotation edits, moves, and deletions in the static prototype.
9.  - Implement JSON import/export for annotations to enable sharing and backup across browsers. Would need to include the video as well then - based on hash it could be shared separate, and we should consider possibility to override the hash with a new video.
10. - Improve accessibility: add ARIA labels, focus order, and keyboard navigation for modals and fretboard.
11. - Visual feedback for cursor changes near movable edges and annotation markers.
12. - Persist panel split width and UI preferences in local storage.
13. Add a “recent files” or “history” panel for quick access to previously loaded media.
14. Information on front page about needing to grant file access permissions in some browsers (like Chrome) for the app to work properly.
15. Add information on testing limited to Chrome only.
16. Add a “dark mode” and other accessibility color themes that affects most if not all parts of the UI with a bunch of variables to tweak colors. A theme switcher and a theme editor would be good.
17. Provide a “demo mode” with sample media and annotations for onboarding/testing.
18. Guided walkthrough when first using the app by focusing on and explaining key UI elements and features.
19. Use the Snap grid (if turned on) to create new annotations directly from the fretboard modal by clicking "add to next snap point"
    - If snap grid is disabled, the button for adding to next snap point should be disabled as well.
20. Interactive direct annotation by clicking interactive fretboard.
    - Clicking on the fretboard at a specific time position adds an annotation at that time for the selected string and fret.
    - Should respect snap-to-grid if enabled.
    - Provide visual feedback (e.g., highlight the clicked position briefly).
    - Update the annotation list and waveform view immediately after adding.
    - The fretboard exists in the static prototype but is not interactive yet. (located in the "interactive" tab)
21. Tapping a note by adding the "t" articulation should be written before the note annotation like: `t4/3`. It is currently written after like `4t/3` which is not correct VexTab syntax.