# Distribution guide

CI checks formatting, types, lint, Rust tests, and production builds on ARM64 and Intel macOS, x64 Windows, and x64 Ubuntu. It runs without signing secrets. Before accepting an installer, test it on each target desktop. Record the commit, package SHA-256, OS and architecture, WebView version, date, and result. [GitHub-hosted runners](https://docs.github.com/en/actions/reference/runners/github-hosted-runners) · [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/)

## Candidate packages

Install dependencies with `npm ci` and run the commands with the repository's pinned Rust toolchain.

| Target | Build | Verification |
| --- | --- | --- |
| ARM64 and Intel macOS | Run `rustup target add aarch64-apple-darwin x86_64-apple-darwin`, then `npm run tauri -- build --target universal-apple-darwin --bundles dmg -- --locked`. | Install Xcode and its command-line tools. Check both architectures with `lipo -archs` on the installed executable and run each on its own hardware. |
| x64 Windows | Run `npm run tauri -- build --bundles nsis -- --locked`. | Install Visual Studio C++ Build Tools, the Windows SDK, and WebView2. Test on Windows 11 x64 as a standard user. |
| x64 Linux | Run `npm run tauri -- build --bundles deb,rpm -- --locked`. | Install WebKitGTK 4.1, GTK 3, and build tools. Build on the oldest supported distribution baseline. Test the DEB on Ubuntu and the RPM on Fedora before listing them as supported. |

For macOS, sign with Developer ID and enable hardened runtime before notarizing. Verify the downloaded package on a clean system and check the stapled ticket with `xcrun stapler validate`. For Windows, sign distribution packages and check Authenticode on the target system. The NSIS installer is configured with the offline Evergreen WebView2 redistributable. Where possible, test first installation with networking disabled and WebView2 absent. On Linux, resolve dependencies through the target package manager. Verify offline reading after installation on each platform. [macOS signing](https://v2.tauri.app/distribute/sign/macos/) · [Windows signing](https://v2.tauri.app/distribute/sign/windows/) · [Windows installers](https://v2.tauri.app/distribute/windows-installer/) · [DEB](https://v2.tauri.app/distribute/debian/) · [RPM](https://v2.tauri.app/distribute/rpm/)

## Test inputs

Use UTF-8 documents with and without a BOM, including one over the 4 MiB limit. Check that oversize documents produce a readable error. Test local PNG, JPEG, and WebP images at the individual limits of 2 MiB and 8 megapixels and the document limits of 8 MiB and 16 megapixels. Test animated images and graceful degradation when limits are exceeded. Include relative paths inside the document directory, raw HTML, and remote resources.

## Acceptance on a clean user profile

1. Install as a standard user. Verify that Rama Reader appears in **Open With** for `.md`, `.markdown`, `.json`, `.yaml`, and `.yml`. Check that existing defaults are preserved until the user chooses to change them.
2. Double-click each format with the app closed and already running. Use paths with spaces and Unicode. Repeat with **Open With**, the picker, drag and drop, and the command line. Open two files in quick succession and verify that the latest request wins.
3. On macOS, try both the in-app format selection and **Finder → Get Info → Open with → Change All**. On Windows, use **Settings → Apps → Default apps** and check each extension. On Linux, use the file manager and `xdg-mime query filetype "file.md"` to inspect MIME detection. Check the installed desktop entry for its declared MIME types and an `Exec` entry that accepts a file. Keep the broad `text/plain` default intact. [Windows defaults](https://learn.microsoft.com/windows/apps/develop/windows-integration/default-apps-platform) · [MIME associations](https://specifications.freedesktop.org/mime-apps-spec/latest/) · [macOS document types](https://developer.apple.com/documentation/bundleresources/information-property-list/cfbundledocumenttypes)
4. Open files containing headings, tables, tasks, code, and local raster images. Check anchors, relative links, and that the original files remain intact. Check errors for deleted or inaccessible files and unsupported encodings.
5. Keep position and focus through an external save, including a save that replaces the file. Confirm recovery when a removed file reappears. Open another document and verify that it replaces the previous document, resources, and revisions.
6. Repeat online and offline. Check that opening and reloading make zero network requests, raw HTML stays inert, and out-of-scope paths, symlinks, oversized content, and rejected images leave the reader usable. Verify that explicitly opening an HTTP or HTTPS link hands it to the system browser.
7. Use the keyboard at 200% zoom and test VoiceOver, NVDA, or Orca as appropriate. Check visible focus, heading order, image alternatives, state announcements, and contrast in both themes. Test updates and uninstalling while preserving files and preferences from other apps.

## Release decision

Build an inventory and third-party notices from lockfiles and bundled assets. Review production and development dependencies with `npm audit` and Cargo Deny or `cargo audit`, and record any exceptions. Collect build, security, accessibility, and installer results for the matrix. Record download and installation sizes, startup time, memory, and reload performance. Ship source, instructions, a license, a changelog, signed artifacts where applicable, and hashes. Enable private vulnerability reporting and obtain the founder's authorization before making a public release.

## Release candidates and package managers

Run **Release packages** from the Actions tab on the commit to test. Download the three artifacts and collect their installers and checksum files in one directory. Builds from this workflow are candidates for testing. The workflow does not publish a release or configure production signing.

Verify the SHA-256 files in the download directory with `shasum -a 256 -c SHA256SUMS-<platform>.txt` on macOS or `sha256sum -c SHA256SUMS-<platform>.txt` on Linux. Use `Get-FileHash -Algorithm SHA256` on Windows and compare the output with the corresponding entry.

Before publishing, sign and notarize the universal DMG, sign the Windows installer, and run the acceptance checks above. Keep the filenames produced by the collection script, and refresh their checksums after signing. Attach these exact files to the public `v<version>` release so that the channel definitions can reuse them.

Generate channel metadata from the final signed packages. Run the following command from the repository root after `npm ci`, replacing the repository with the public release host.

```sh
node scripts/generate-channel-metadata.mjs OWNER/REPO /path/to/packages /path/to/channel-metadata
```

- **Homebrew** — place the generated `Casks/rama-reader.rb` in the public `VictorZuAg/homebrew-tap` repository. Verify installation and removal using `brew install --cask VictorZuAg/tap/rama-reader` and `brew uninstall --cask rama-reader`. [Homebrew tap guide](https://docs.brew.sh/How-to-Create-and-Maintain-a-Tap)
- **WinGet** — validate the generated `winget/<version>` folder with `winget validate --manifest <folder>`. Test installation and removal with the local manifest on a Windows test machine, then submit it to the community catalog. After acceptance, verify `winget install --id VictorZuAg.RamaReader --exact`. [Microsoft submission guide](https://learn.microsoft.com/en-us/windows/package-manager/package/)
- **Linux** — download the matching `.deb` or `.rpm` from the release, check its checksum, and install it with `sudo apt install ./<file>.deb` or `sudo dnf install ./<file>.rpm`. Check dependencies, desktop integration, file associations, and removal in both target distributions.
