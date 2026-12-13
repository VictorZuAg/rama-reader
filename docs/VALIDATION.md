# Local build validation

December 11, 2026 · 0.1.0 · macOS 26.6.2 on Apple Silicon

| Check | Evidence |
| --- | --- |
| TypeScript and Vite | `npm run build` passed. Chrome checks covered the table of contents, focus, zoom, themes, the open prompt, the layout at 420 px, and local-only resource requests. |
| Rust | The native build, seven tests, and strict Clippy passed on Apple Silicon. Tests covered Unicode paths, raw document HTML, opaque links, out-of-scope paths, symlinks and special files, formatting, malformed images, and navigation origins. |
| macOS runtime | LaunchServices cold-opened an `.md` file. The CLI opened a `.markdown` file in the running app. The native WebView accessibility tree reflected relative navigation, back navigation, and reload after file replacement by rename. |
| Offline reading | The app extracted from the ZIP opened the guide via the CLI in a temporary profile that denied outbound connections from the process. |
| x64 Windows | The document module's tests were type-checked with `cargo check --tests --target x86_64-pc-windows-gnu`. Running the tests and checking the WebView, installer, and associations on Windows are pending. |
| ARM64 Linux | The Debian 13 build with WebKitGTK reached GTK before the compiler received SIGKILL in the 2 GiB container. The build ended before producing a binary. At the time, the host had under 350 MiB available for another attempt. |
| macOS associations | `NSWorkspace.urlsForApplications(toOpen:)` recognized both Markdown samples. The bundle registers both extensions as Viewer. The test preserved the existing defaults. |
| Universal macOS bundle | `lipo -archs` confirmed ARM64 and x86_64. The x86_64 executable opened a `.markdown` file through Rosetta. Tests on Intel hardware and Developer ID signing and notarization are pending. |
| Audit | Separate reviews covered the core and native adapter. Fixes covered early macOS startup, reload without following symlinks, CSP for local fonts, and image and heading limits. npm reported zero advisories. OSV checked 460 Rust lockfile entries and returned four informational advisories for unmaintained transitive dependencies. |

The universal ZIP is a local build with an ad hoc signature and bundled frontend. Its SHA-256 is `891bcf72e8b8c9df3c7fb5878bf8464e414bad5e8f03a6a3c08e59f67e7ede06`.

Review these informational advisories before release. [chrono](https://rustsec.org/advisories/RUSTSEC-2026-0543.html) · [zbus_names](https://rustsec.org/advisories/RUSTSEC-2026-0371.html) · [zvariant](https://rustsec.org/advisories/RUSTSEC-2026-0370.html) · [zvariant_derive](https://rustsec.org/advisories/RUSTSEC-2026-0372.html)

Release acceptance includes choosing default apps in clean profiles and testing double-click, accessibility, drag and drop, installation, and uninstallation on each OS. See the [distribution guide](RELEASE.md).

## Reader layout

Chrome checks covered 1280 px and 420 px widths, open and empty states, and light and dark themes. Table of contents, focus, zoom, messages, and theme controls passed. Primary text and control contrast and the compact toolbar with Back visible were checked.

The ZIP for this layout revision contains the universal executable with a local ad hoc signature. Its SHA-256 is `d3a3bbdb562cf13e7ffef663ecabaa08ad4ce6f4889fbf4d7dc68a249d76b89c`.
