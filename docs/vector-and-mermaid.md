# Vector drawing and Mermaid: proposed boundary

The existing shared editor has an ordered drawing model for ink, pressure and timing, highlighting, text, shapes, symbols and connected lines. Its SVG composite stores editable drawing metadata and an InkML layer. Individual connection and round-trip guarantees remain profile-specific and need tests in each host. The manuscript plugin registers no separate schematic command.

A future shared vector component may be separated from the DOM editor once its boundary is proven. It must remain one canonical engine rather than diverging copies. Mermaid is a different engine and would be contributed by the note host, not reimplemented in InkCommons.

A proposed versioned Mermaid scene object would retain a stable ID, exact editable source, last valid passive standalone SVG preview, dimensions, transformations and ordered scene position. An invalid edit keeps the draft and last valid preview. Parsing, rendering and reopening must not make implicit network requests or execute active SVG. Unsupported content must leave the original intact; a lossy copy requires explicit user choice.

Acceptance needs a cross-host test: move an electrically connected symbol, modify Mermaid, save and reopen the same composite in both hosts, and verify pins, object order, transforms, highlighting, ink channels, exact Mermaid source and no network traffic. This is a design target, not a feature or current guarantee.
