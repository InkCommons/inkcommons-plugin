# Changelog

## Unreleased

- Let the writer choose the strokes of a formula: `selectFormulaStrokes` shows the drawing, takes a loop drawn with the pointer (the lasso rule of the shared editor, also exported as `strokesInLoop`), taps and the keyboard, offers the stored regions and refuses a selection that cuts one. Its result is the `strokes` of `readFormula`, which still reads the whole drawing without them, and a `revision`: given to `readFormula`, it refuses the reading as `stale` once the selected traces changed (their identifiers, channels or sample text, through the region digest Core computes for formula hand-offs).
- Rebuild Presentation MathML with `data-symbol` after a correction, as the recogniser writes it (`canonicalMathml`, a port of `LabelGraph::mathml` of InkCommons Recognition). It matches the recogniser on every layout of its reference fixtures and on every candidate of the M8.17b preview for synthetic ink. Corrected readings now carry `mathml` when the candidate's own MathML rebuilds from its graph.
- Link ink and symbols in the formula preview: hovering, clicking or moving with the arrow keys to a stroke marks the symbol that owns it, and a host rendering that keeps `data-symbol` lets the writer hover or click a rendered symbol to highlight its ink.
- Add optional local formula reading (InkCommons Recognition M8.16). Through the new `formula` host capability, `readFormula` reads selected strokes with a host-supplied, digest-checked maths model loaded on first use. `MATH_PREVIEW_M8_17B` pins the M8.17b preview and is never enabled by default. A formula session keeps every candidate and alternative and corrects one symbol through the graph, with undo. Its preview highlights the strokes of a symbol and uses the host renderer, or shows the LaTeX. A Core `FormulaHandoff`, bound to the occurrence and its revision, opens the host equation editor; stale results are dropped and an uncertain insertion is never retried. Existing hosts are unchanged. The maths module glue from InkCommons Recognition f95f00a is vendored; the module and the models are not bundled.
- Choose which kinds of text receive cursive ink. Support theme-sized headings, rendered callouts and wrapping table cells in Live Preview. Cells return to native text while editing.
- Preserve visible word spacing in rendered table cells across all five handwriting styles.
- Drop `:has` and the coloured `text-decoration` from `typing.css`, which the Obsidian plugin review flags. Hosts mark lines holding an embedded `.cm-embed-block` widget with `inkcommons-embed-line` to keep the theme's sizing. While link labels are painted, the host gets `inkcommons-type-links` and the link underline is an inset `box-shadow` in `--link-color`: same colour and thickness, about a pixel lower and continuous under descenders.
- Declare the cursive content types directly, so that `dist/types/typing.d.ts` no longer declares `elementDefaults` only for its type. The Obsidian plugin review flagged it in the vendored copy.
- Pin InkCommons Core 33a59e8: highlighter strokes are composited below the ink in the shared editor, previews and replay, a pen highlighter follows its pressure, and InkML marks highlighter traces (inkcommons-core#18). Also brings the Core paper backgrounds and notebook rulings merged since a259080.
- Pin InkCommons Core ffc553e: maths regions (`inkcommons-math` annotation), symbol vocabularies checked apart from the result format, and `FormulaHandoffs` bound to a region and revision for a host equation editor (inkcommons-core#20). Also brings sketch widths 0.5 and 1, the pressure of a pen reported as a mouse, `host.css` and the editor `locale` option merged since 33a59e8.
- Pin InkCommons Core 7702c68: maths regions follow their strokes across ink edits. A region whose stroke changes drops its result and truth, strokes added, removed or reordered elsewhere are remapped, and unreadable maths annotations are refused before editing (inkcommons-core#22).
- Update the cursive engine from 098c12c to InkCommons Cursive 4a22591. Acronyms, identifiers and units such as LED, TP1, 5V and °C keep plain capitals, and capitals in numeric tokens are scaled to digit height. The five hands keep their names and ids.

## 0.1.1

- Use the shared host-only editor and support injected per-host editor storage.
- Export the SVG safety check for host adapters.

## 0.1.0

- Add an experimental host contract, opaque note/selection tokens and explicit uncertain outcomes.
- Provide creation, editing, reference removal, timing flattening and DOM ink preview/replay for host-provided attachments.
- Add explicit inline InkML creation for hosts without attachment support.
