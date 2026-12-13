# Rama Reader product scope

Rama Reader is a desktop reader for Windows, macOS (Apple Silicon and Intel), and Linux. Users can open local Markdown directly from their file manager without setting up a library, signing in, or connecting to the internet. Files remain intact.

## MVP

- Display one open document. Support both Markdown extensions through file associations, the command line, a file picker, and drag and drop. Leave the choice of default app to the user.
- Render common Markdown and selected GFM features, including tables, task lists, anchors, links, and raster images under the permitted directory. Apply basic local syntax highlighting to code.
- Preserve reading context on reload and support back navigation, a table of contents, zoom, themes, and keyboard reading.
- Read offline, block remote resources, enforce limits, and minimize permissions. Open web links in the system browser after an explicit action.
- Mermaid rendering, equations, editing, printing, tabs, and export are outside the initial scope.

## Reading flows

The empty state offers a file picker and a drop target. Opening a file displays it directly. Select a table of contents entry to jump to its section. A Markdown link can open another document, and Back restores the previous one. Reloading preserves position when the structure allows it. Errors appear near the document or the action that opened it. The current app interface is in Spanish.

## Architecture

Rama Reader uses Rust and Tauri 2 with strict TypeScript, no JavaScript framework, and Vite. The Rust core handles reading, access policies, Markdown, and reloading. A local WebView displays the results. The browser prototype ships with a sample guide.

## Structured formats

JSON and YAML have map, tree, and text views. The reader preserves original values and identifies syntax errors. YAML aliases appear as references. Recognized Docker Compose and GitHub Actions files also get an architecture view.
