# InkCommons Plugin

Experimental browser/WebView plugin for handwritten sketches. It owns the drawing commands, preview and ink replay; the host supplies the note editor, vault, permissions, transaction boundaries and user-facing result reporting. The plugin uses the existing shared Core editor through `@inkcommons/core/editor/host`; it does not contain a second drawing editor or register a schematic command.

## Build and use

Install with `npm ci`; run `npm test` and `npm run build`. For the browser integration smoke test, install Chromium with `npx playwright install chromium` and run `npm run test:browser`. The package exports ESM JavaScript and TypeScript declarations from `dist/`. Install a pinned Git commit in each host and bundle it with its pinned `@inkcommons/core` dependency. The host must load `@inkcommons/plugin/styles.css`, `@inkcommons/core/editor/styles.css` and `@inkcommons/core/editor/timeline.css` in a suitably isolated or scoped editor surface. The drawing editor requires DOM APIs. There is no implicit file or network access.

```ts
import { createInkCommonsPlugin, type InkHost, type InkContext } from '@inkcommons/plugin';

const plugin = createInkCommonsPlugin(host); // host implements InkHost
const result = await plugin.create(context, { signal });
// The caller presents the complete result, including unlinked/unknown outcomes.
```

The host supplies `editorContainer(context)` and an `InkContext` containing stable `vaultId` and `noteId` strings and opaque `epoch`, `noteRevision` and `selectionToken` values. The plugin passes these tokens back unchanged and never converts positions or serializes them. A host may use a ProseMirror selection token or its own UTF-16 source-editor representation. `noteRevision` must include unsaved buffer changes. `validateContext` checks without consuming the selection token. The optional `editorStorage` capability stores pressure preferences and explicitly remembered signatures; without it, the host-only editor does not persist them or use browser storage.

`create` defaults to `storage: 'attachment'`. `createAttachmentConditionally` writes the full InkML or SVG, and `insertReferenceConditionally` must atomically revalidate the context and consume the selection token while inserting an undoable reference. `attachment.path` is a raw vault-relative path, not an encoded URL; the host chooses encoding, relative-link syntax and label. Undoing the note transaction does not delete the attachment. Hosts that cannot store attachments may explicitly request `create(context, { storage: 'inline' })` and provide `insertInlineInkConditionally`, which inserts full InkML in one undoable note transaction. This first version supports **creation only** for inline ink: inline editing, preview and removal require a future occurrence contract. If a composite SVG is produced in inline mode, `unsupported` includes the SVG `draft` for an explicit host choice; it is not silently converted or discarded.

Host mutation results distinguish:

- `created` / `inserted` / `saved` / `removed` / `trashed`: the operation was acknowledged.
- `cancelled`, `conflict` or `failed`: the host can prove that the requested mutation did not commit.
- `unknown`: the mutation may have committed; exceptions after dispatch are treated this way. Do not retry automatically. Include a known path or attachment when available.
- `unlinked`: an attachment was created but the host proved the note reference was not inserted. Keep the file and show its path; never silently delete it.

If cancellation or disposal occurs after an attachment write was acknowledged, the result is `unlinked`, not a claim that nothing was written. If insertion was dispatched and its result is unknown, the result is `unknown` with the known attachment, because the reference might exist. Acknowledged success remains success even if cancellation arrives later.

## Optional capabilities

`edit(context, occurrenceToken, options)` reads and edits only through the host's revision-checked replacement. `emptied` is informational and never deletes anything. A format-changing replacement must preserve the original and report any unlinked copy or indeterminate outcome.

`remove(context, occurrenceToken, { deleteAttachment, signal })` can remove a reference only, or request confirmation and then use the host's separate `trashAttachmentConditionally` capability. When conditional trash is unavailable, the delete-file request returns `unsupported` before removing the reference. If unlinking succeeds but trash fails, the result reports that the attachment was kept; an indeterminate trash outcome is `unknown`. A conditional trash implementation must protect the vault identity, epoch, file identity and revision at the actual deletion point.

`flatten(context, occurrenceToken, { mode: 'copy' | 'overwrite', signal })` delegates explicit timing removal to the shared editor. Overwrite requires host confirmation and a revision-checked replacement. Copy requires `insertCopyReferenceConditionally`; a created but unlinked copy is reported and kept. Ordinary saves do not flatten timing.

`mountPreview(container, context, occurrenceToken, options)` returns `{ ready, dispose }`. It reads through the host, displays ink with pressure-aware replay and offers commands only when the corresponding host capabilities exist. The host's mandatory `reportResult` receives outcomes of preview actions, including late `unlinked` or `unknown` results after the preview has closed. Disposing the preview or aborting its signal revokes its work; `plugin.dispose()` revokes all previews and operations. Timing labels distinguish recorded, stroke-local and approximate replay. Composite SVG drawings use a safe static fallback; composite replay is not implemented.

The shared low-level InkML codec normalizes some inputs and is not a lossless editor for arbitrary files. The editor rejects unsupported structures rather than promising a generic round-trip. SVG inspection rejects active content and external resources before loading; unknown or unsupported content must not be silently overwritten. No compatibility migration or deletion of older files is performed.

## Optional formula reading

A writer can select handwritten maths, compare the readings beside the strokes, correct one symbol and open the chosen expression in the host equation editor. Everything runs locally, and only when the host supplies `formula` in `InkHost`. Without it, `readFormula` returns `unsupported` and nothing else changes. The host keeps its renderer, its equation editor and its note transactions.

```ts
import { createInkCommonsPlugin, MATH_PREVIEW_M8_17B } from '@inkcommons/plugin';

const plugin = createInkCommonsPlugin({ ...host, formula: {
  model: MATH_PREVIEW_M8_17B,                       // only after the writer turns it on
  readArtifact: (artifact, { signal }) => store.read(artifact.path, signal),   // bytes or null
  renderFormula, editFormula, insertFormulaConditionally, reportResult,
} });
const read = await plugin.readFormula(context, occurrenceToken, { strokes, signal });
if (read.status === 'ready') read.session.mount(container, { signal });
```

- **Model.** `MATH_PREVIEW_M8_17B` pins the files that the recognition demo loads for the [M8.17b maths preview](https://github.com/InkCommons/inkcommons-recognition/blob/main/docs/models/m8.17b-math-preview.md): the classic `math.wasm` maths module, the pair and context models with their alphabets, and the M8.11c LaTeX prior at weight 0.25 (`prior: false` leaves it out). Each file has a name, a suggested URL, a size and a SHA-256 digest. The model is a research preview (`experimental: true`) that reads the 118-symbol vocabulary `inkcommons-math/1` only. See also its [M8.11d predecessor](https://github.com/InkCommons/inkcommons-recognition/blob/main/docs/models/m8.11d-math-preview.md). The plugin never enables a model itself, and this repository contains no model files.
- **Loading.** The first `readFormula` that needs the model asks the host for each file through `readArtifact`. The host decides whether to read a stored copy or download one with the writer's consent. The plugin checks each file's size and SHA-256 and starts the module only if every file matches. A missing file (for instance offline), a wrong digest or a module that fails to start gives `unavailable`, with the file and the reason. Drawing, editing and previews are unaffected, and a later call tries again. The check needs Web Crypto, so it runs only in a secure context. Without Web Crypto, formula reading is unavailable; the check is never skipped. Concurrent reads share one load.
- **Reading.** `strokes` lists trace ordinals in writing order, all traces by default. A region already stored in the drawing's `inkcommons-math` annotation with exactly these traces reopens without the model. A region in a vocabulary the host does not support (`vocabularies`), and a new reading in such a vocabulary, is `unsupported` and is never mapped to known symbols. Strokes that overlap another region, and later or malformed annotations, are refused and left as written. The result must be a final `inkcommons-math` result of the pinned model, checked by Core's `checkMathResult`. A reading that arrives after cancellation, or after an ink edit of the occurrence, is dropped. New readings stay in memory and the attachment is not written (see below).
- **Session.** `session.result` keeps every candidate and alternative unchanged. `reading()` gives the current LaTeX, each symbol's ink as document trace ranges, its alternatives, and the unassigned ink. `select(candidate)` picks another reading. `correct(symbol, label)` replaces one symbol's label with another label of the vocabulary and rebuilds the LaTeX from the corrected graph, using the recogniser's canonical writer. A label outside the vocabulary, or a graph that is no longer a layout (a fraction bar without its numerator, for example), is refused. Correction is also refused for a candidate whose graph does not rebuild to its own LaTeX. `undo()` steps back, and `close()` ends the session. The session also ends when its signal aborts or when the plugin is disposed.
- **Preview.** `session.mount(container)` shows the region's strokes, highlights the strokes of the focused symbol and marks unassigned ink. The host's `renderFormula` renders in the container's own document, which may be a popout window. Without a renderer, or when rendering fails, the LaTeX is shown as text. Late renderings of an earlier reading are dropped. Symbols, their alternatives, undo and the editor action are buttons, so keyboard and touch work.
- **Equation editor.** `session.edit()` reads the drawing again and opens a Core `FormulaHandoff` for the region, candidate and corrections. The hand-off is bound to the occurrence, the attachment's identity and the plugin's revision of that occurrence's drawing. `editFormula` returns `confirmed` with LaTeX, or `cancelled` when the writer dismisses the editor or it loses focus. After confirmation, the plugin validates the context and reads the drawing again, and Core completes the hand-off. The plugin then calls `insertFormulaConditionally` once, with the original context, occurrence and attachment, so that the host can CAS on the note revision and the attachment revision. A change of selection or correction while the editor is open, an ink edit (even one that restores the same ink), a changed drawing, an invalid context, navigation or disposal all drop the result as `stale`, `conflict` or `cancelled` without inserting anything. `unknown` means that the insertion may have committed, and it is never retried. The formula is an `EditedFormula`: after a structural edit, `origin` is `edited` and no symbol is linked to ink.
- **Privacy.** Ink samples go only to the local reader. Host formula methods receive file descriptors, LaTeX, MathML, trace ordinals and digests, never samples. The plugin makes no network request.

Readings are not stored in the attachment yet. Core refuses to save an edited drawing whose source has an `inkcommons-math` annotation, because region ordinals would then name other strokes. Storing a reading would therefore block drawing edits until regions can be remapped (inkcommons-core#10).

The maths module glue `vendor/recognition-math.mjs` is a copy of `crates/wasm/js/math.mjs` from [InkCommons Recognition](https://github.com/InkCommons/inkcommons-recognition) at f95f00a (MIT, `vendor/recognition-LICENSE`), the same file that the recognition demo serves. Its SHA-256 is `d4fb6d09c6f1eb1116e0fcacfe2bea04b01e0b08735b8d8c4db466153e985767`. It adds about 5 kB to `dist/index.js`. The WebAssembly module and the model files are not bundled.

## Scope and license

The package targets browser DOM and WebView hosts. Its tests use synthetic input; they do not establish native Rust support, complete mobile interoperability or behavior on every physical stylus. InkCommons Core and this package are MIT licensed; the core's third-party notices are in its `THIRD-PARTY-LICENSES` directory.

For the proposed boundary between ink, vector drawings and Mermaid, see [the design note](docs/vector-and-mermaid.md).

This build pins InkCommons Core to a commit on its main branch. The host may optionally provide `renderMermaid`; its renderer must run without network access and return the passive SVG profile described by Core. Until a host supplies and validates that renderer, Mermaid controls are unavailable.

## Cursive typing

Import `mountCursiveTyping` and `typingOptions` from `@inkcommons/plugin/typing` and load `@inkcommons/plugin/typing.css` in the same window. Pass the editable element, a CSS selector for its text blocks and the validated options. For example, a ProseMirror view can use `mountCursiveTyping(view.dom, ':scope > p', typingOptions({enabled: true, pen: true}))`. Use the returned layer's `configure(options)` for setting changes, `refresh(true)` for typed transactions that bypass browser input, and `dispose()` when the editor closes.

This feature is off by default. Choose a hand with `hand` (everyday, connected, anglaise, ronde or manuscript), switch to the left-handed profile with `left`, and optionally show the pen with `pen`. Control new-letter animation with `animate` and a `speed` multiplier from 0.25 to 4. The pen also works in static mode. Set `accents`, `dots` and `tBars` independently to `letter`, `lift` (default) or `word`. A pause also completes pending marks. System reduced motion disables animation.

Use `elements` to choose which blocks receive ink. The switches `paragraphs`, `lists`, `tasks`, `quotes`, `headings`, `tables`, `callouts` and `footnotes` all default to true, including when loading older preferences. For example, `typingOptions({ enabled: true, elements: { headings: false, tables: false } })` keeps headings and tables native. Tasks have their own switch even when marked as list items. Unclassified blocks use the paragraph switch.

Obsidian adapters can pass the exported `livePreviewSelector` to include rendered table cells and callouts alongside CodeMirror lines. The layer follows the theme’s heading sizes and the browser’s wrapping in cells. Focused or edited cells keep native text. Rendered widgets never contribute ranges to the editor’s spacing callback. Other hosts can keep their existing block selectors.

Choose when to draw ornate capitals with `ornateCapitals` (`sentence` by default, `word`, `always` or `never`). Each paragraph starts fresh. Visible link labels stay native unless `links` is true. While they are painted, the host element has the `inkcommons-type-links` class and `typing.css` draws the link underline as an inset `box-shadow` in `--link-color`, because the highlight that hides the typed text also hides the native underline. In a CodeMirror host, mark each line that holds an embedded `.cm-embed-block` widget with the `inkcommons-embed-line` class (for example with `Decoration.line`), so that it keeps the theme's sizing. Hosts can supply an optional fifth argument to `mountCursiveTyping` to align native text widths using the supplied ranges and letter spacing in CSS pixels. Return true when layout changed and needs to be measured again.

The editor remains the source of text, selection, history and storage. The layer paints individual visible words with Canvas and hides only their corresponding text ranges via CSS Custom Highlights. Unsupported characters, long or wrapped words, raw URLs and code keep native text. The overlay matches the host's word boxes, so caret positions within ligatures are approximate. Forced colors, missing highlight support or an unavailable WebAssembly engine leave native text visible. No note content is sent over the network.

The checked-in WebAssembly binary is the MIT-licensed InkCommons Cursive engine at `4a2259126aa885604786e127d58437106a3b314b` built with the website's `cursive/build/rebuild.sh` at `6a021f57806543d1c023a89c4b8b583d38499402`. Verify `vendor/cursive.wasm` against SHA-256 `658b4c08c80fac26509cb9e1df19a7c5bced14c4e8be8f537a9925a60f842419`. Run `npm run build`, `npm test` and `npm run test:browser` with Playwright Chromium installed. To capture the Live Preview fixture with all block types enabled and then with headings and tables disabled, run `CURSIVE_SCREENSHOTS=1 npm run test:browser`. The two PNGs are written to `/tmp/cursive-elements-on.png` and `/tmp/cursive-elements-off.png`.
