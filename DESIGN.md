# Reader design

The document sits on a white surface with soft edges over a gray background. Its filename appears in the header. The main toolbar groups open, contents, zoom, and appearance controls. The contents panel starts closed to leave room for reading.

- The light palette uses `#f4f5f7` for the background, `#ffffff` for the surface, `#171a21` for text, and `#2351c7` for actions. Dark mode uses blue-gray surfaces and a light blue accent.
- Instrument Sans is used for headings, body text, and controls. Code uses the system monospace font. Fonts are bundled locally.
- Content aligns to the left within a reading column. Wide tables and code blocks scroll in their own containers. The footer shows reading progress and offers access to file associations where available.
- Controls have accessible names and visible focus indicators. In narrow windows, the contents panel overlays the document and closes when the reader selects a section or presses Escape.

The architecture view routes edges to separate attachment points. Dependencies are solid, network connections are dashed, and storage connections are dotted. Selecting a node highlights its connections while preserving their line styles.

Architecture nodes have icons for their types. Services that reference recognized official PostgreSQL, Redis, or Nginx images display locally bundled brand icons. Service names and types remain visible alongside the icons.
