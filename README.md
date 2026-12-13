# Rama Reader

Rama Reader is a read-only desktop app for local Markdown (`.md`, `.markdown`), JSON (`.json`), and YAML (`.yaml`, `.yml`) files. It runs offline without an account or workspace. It is built with Rust, Tauri 2, and vanilla TypeScript.

## Installation

If you have an installer, follow the steps for your operating system. To build one from source, install Node.js 20.19+ or 22.12+ (with npm), Rust through rustup, and the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) for your platform. Rustup picks up the toolchain pinned in `rust-toolchain.toml`. Run the build commands from the repository root.

### macOS 15 or later

1. [Download the universal macOS preview DMG](https://github.com/VictorZuAg/rama-reader/releases/download/v0.1.0/Rama-Reader-0.1.0-macos-universal.dmg) for Apple Silicon or Intel. Compare its SHA-256 with the [published checksum](https://github.com/VictorZuAg/rama-reader/releases/download/v0.1.0/SHA256SUMS-macos-universal.txt) and open the disk image.
2. Drag **Rama Reader** into **Applications**, eject the disk image, and open the app from **Applications**.
3. Choose your default file formats when prompted on first launch. To review or change your selections later, open  **Settings** at the bottom of the window.

This preview lacks [Developer ID signing and notarization](https://v2.tauri.app/distribute/sign/macos/), so Gatekeeper may block it. The source build below remains available.

To build a universal DMG for Apple Silicon and Intel, run the following on a Mac with Xcode and its command-line tools.

```sh
rustup target add aarch64-apple-darwin x86_64-apple-darwin
npm ci
npm run tauri -- build --target universal-apple-darwin --bundles dmg -- --locked
```

The DMG appears in `src-tauri/target/universal-apple-darwin/release/bundle/dmg/`.

### Windows 11 x64

[Download the Windows x64 preview installer](https://github.com/VictorZuAg/rama-reader/releases/download/v0.1.0/Rama-Reader-0.1.0-windows-x64-setup.exe), compare its SHA-256 with the [published checksum](https://github.com/VictorZuAg/rama-reader/releases/download/v0.1.0/SHA256SUMS-windows-x64.txt), and follow the installation wizard. The preview installer is unsigned and bundles the offline WebView2 redistributable.

To build the [NSIS installer](https://v2.tauri.app/distribute/windows-installer/) on Windows, install Visual Studio Build Tools with **Desktop development with C++**, the Windows SDK, and WebView2.

```powershell
npm ci
npm run tauri -- build --bundles nsis -- --locked
```

The installer appears in `src-tauri/target/release/bundle/nsis/`. To set Rama Reader as the default, go to **Settings → Apps → Default apps** and choose it for each extension you want it to open.

### Linux x64

The [0.1.0 preview](https://github.com/VictorZuAg/rama-reader/releases/tag/v0.1.0) is available as a desktop package. Download the package for your distribution and verify its SHA-256 against the [checksums](https://github.com/VictorZuAg/rama-reader/releases/download/v0.1.0/SHA256SUMS-linux-x64.txt) before installing.

- **Debian and Ubuntu** — [download the DEB](https://github.com/VictorZuAg/rama-reader/releases/download/v0.1.0/Rama-Reader-0.1.0-linux-x64.deb) and run `sudo apt install ./Rama-Reader-0.1.0-linux-x64.deb` from the download directory.
- **Fedora** — [download the RPM](https://github.com/VictorZuAg/rama-reader/releases/download/v0.1.0/Rama-Reader-0.1.0-linux-x64.rpm) and run `sudo dnf install ./Rama-Reader-0.1.0-linux-x64.rpm` from the download directory.

To build from source, build on the target distribution with WebKitGTK 4.1, GTK 3, and the [Tauri development packages for Linux](https://v2.tauri.app/start/prerequisites/#linux).

**Debian and Ubuntu**

```sh
npm ci
npm run tauri -- build --bundles deb -- --locked
```

In `src-tauri/target/release/bundle/deb/`, run `sudo apt install ./package-name.deb` with the generated filename.

**Fedora**

```sh
npm ci
npm run tauri -- build --bundles rpm -- --locked
```

In `src-tauri/target/release/bundle/rpm/`, run `sudo dnf install ./package-name.rpm` with the generated filename.

Use your file manager's **Open With** menu or default-app settings to choose Rama Reader. The option varies by desktop environment.

The Apple Silicon DMG has been tested locally. Full installation checks on Intel Macs, Windows, and Linux are pending. The paths above assume Cargo's default output directory.

## Using Rama Reader

- Double-click a supported file once Rama Reader is its default app. You can also use the file picker, press **⌘/Ctrl + O**, drag a file into the window, or run `universal-markdown-reader -- "path to document.md"`.
- Markdown has a table of contents based on headings, plus zoom and system, light, and dark themes. It supports CommonMark and selected GFM features including tables, task lists, strikethrough, and alerts.
- For JSON and YAML, use the map to explore nodes and paths, the tree to fold objects and lists or search keys and values, and the text view to read the original content or locate syntax errors by line and column.
- Generic YAML opens in the tree. Recognized Docker Compose and GitHub Actions files open in the architecture view, which diagrams declared relationships and links back to the source.
- External edits trigger a reload that tries to preserve your reading position. If the new version cannot be read, the app offers a retry.
- Files are limited to 4 MiB. Structured views support up to 10,000 nodes and 100 levels. YAML above 524,288 UTF-16 code units opens in the text view. YAML aliases appear as references.
- Raw Markdown HTML remains inert. Documents can display local static PNG, JPEG, and WebP images under the permitted directory. Code blocks remain readable and support basic highlighting for selected languages.

## Development

With the prerequisites installed, start the desktop app in development mode.

```sh
npm ci
npm run tauri -- dev
```

Run `npm run dev` to open the browser prototype with a bundled sample. To check changes locally, run the following commands.

```sh
npm run build
cargo test --locked --manifest-path src-tauri/Cargo.toml
npm run tauri -- build --no-bundle
```

See the [validation results](docs/VALIDATION.md), [product scope](PRODUCT.md), [interface design](DESIGN.md), and [distribution guide](docs/RELEASE.md).

## License and release status

The project is in development. Rama Reader’s own code is licensed under the [MIT License](LICENSE). See [third-party notices](public/notices) for bundled components. Public distribution also requires a complete inventory of native dependencies, signing where applicable, and installer validation.
