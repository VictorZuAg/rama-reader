use std::{
    collections::{HashMap, HashSet},
    fs::{self, File},
    io::{self, Read},
    path::{Component, Path, PathBuf},
};

use base64::{engine::general_purpose::STANDARD, Engine};
use percent_encoding::percent_decode_str;
use pulldown_cmark::{html, CodeBlockKind, Event, Options, Parser, Tag, TagEnd};
use unicode_normalization::UnicodeNormalization;
use url::Url;

const MAX_DOCUMENT_BYTES: usize = 4 * 1024 * 1024;
const MAX_EVENTS: usize = 120_000;
const MAX_TARGET_BYTES: usize = 4_096;
const MAX_REFERENCES: usize = 8_192;
const MAX_IMAGE_BYTES: usize = 2 * 1024 * 1024;
const MAX_DOCUMENT_IMAGE_BYTES: usize = 8 * 1024 * 1024;
const MAX_IMAGE_PIXELS: u32 = 8_000_000;
const MAX_DOCUMENT_IMAGE_PIXELS: u32 = 16_000_000;
const MAX_HIGHLIGHT_BYTES: usize = 8_192;
const MAX_TOTAL_HIGHLIGHT_BYTES: usize = 65_536;

#[derive(Debug)]
pub struct Document {
    pub html: String,
    pub json: Option<JsonSource>,
    pub path: PathBuf,
    pub links: Vec<Link>,
}

#[derive(Debug, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct JsonSource {
    text: String,
    error: Option<JsonError>,
    format: &'static str,
}

#[derive(Debug, PartialEq, Eq, serde::Serialize)]
struct JsonError {
    line: usize,
    column: usize,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Link {
    Anchor(String),
    Document(PathBuf, Option<String>),
    External(String),
    Blocked,
}

pub fn load_document(path: &Path) -> Result<Document, String> {
    if !is_supported(path) {
        return Err("Elige un archivo Markdown, JSON o YAML.".into());
    }

    let canonical_path = fs::canonicalize(path).map_err(document_error)?;
    if !is_supported(&canonical_path) || data_format(path) != data_format(&canonical_path) {
        return Err("El archivo de destino debe tener el mismo formato.".to_owned());
    }
    let directory = canonical_path
        .parent()
        .ok_or("El archivo no tiene un directorio válido.")?;
    let name = canonical_path
        .file_name()
        .ok_or("El archivo no tiene un nombre válido.")?;
    let file = open_beneath(directory, Path::new(name)).map_err(document_error)?;

    render_document(file, canonical_path)
}

/// Only resolves a link beneath the document that authorized it.
pub fn load_linked_document(directory: &Path, relative: &Path) -> Result<Document, String> {
    if !is_supported(relative) {
        return Err("El enlace debe apuntar a un archivo Markdown, JSON o YAML.".into());
    }

    let file = open_beneath(directory, relative).map_err(document_error)?;
    render_document(file, directory.join(relative))
}

fn has_extension(path: &Path, extensions: &[&str]) -> bool {
    path.extension()
        .and_then(|extension| extension.to_str())
        .is_some_and(|extension| {
            extensions
                .iter()
                .any(|allowed| extension.eq_ignore_ascii_case(allowed))
        })
}

fn is_supported(path: &Path) -> bool {
    has_extension(path, &["md", "markdown"]) || data_format(path).is_some()
}

fn data_format(path: &Path) -> Option<&'static str> {
    if has_extension(path, &["json"]) {
        Some("json")
    } else if has_extension(path, &["yaml", "yml"]) {
        Some("yaml")
    } else {
        None
    }
}

fn document_error(error: io::Error) -> String {
    match error.kind() {
        io::ErrorKind::NotFound => "El archivo ya no está disponible.",
        io::ErrorKind::PermissionDenied => "El lector no tiene acceso a este archivo.",
        io::ErrorKind::InvalidData => {
            "El archivo no es regular o supera el tamaño admitido (4 MiB)."
        }
        _ => "No se pudo leer el archivo.",
    }
    .into()
}

fn read_bounded(file: File, limit: usize) -> io::Result<Vec<u8>> {
    let metadata = file.metadata()?;
    if !metadata.is_file() || metadata.len() > limit as u64 {
        return Err(io::ErrorKind::InvalidData.into());
    }

    let mut bytes = Vec::with_capacity(metadata.len() as usize);
    file.take(limit as u64 + 1).read_to_end(&mut bytes)?;
    if bytes.len() > limit {
        return Err(io::ErrorKind::InvalidData.into());
    }

    Ok(bytes)
}

fn render_document(file: File, path: PathBuf) -> Result<Document, String> {
    let bytes = read_bounded(file, MAX_DOCUMENT_BYTES).map_err(document_error)?;
    let document_bytes = bytes.strip_prefix(&[0xef, 0xbb, 0xbf]).unwrap_or(&bytes);
    let text = std::str::from_utf8(document_bytes)
        .map_err(|_| "El archivo debe estar codificado en UTF-8.")?;
    if let Some(format) = data_format(&path) {
        let error = (format == "json")
            .then(|| serde_json::from_str::<serde::de::IgnoredAny>(text))
            .and_then(Result::err)
            .map(|error| JsonError {
                line: error.line(),
                column: error.column().max(1),
            });
        return Ok(Document {
            html: String::new(),
            json: Some(JsonSource {
                text: text.to_owned(),
                error,
                format,
            }),
            path,
            links: Vec::new(),
        });
    }
    let directory = path
        .parent()
        .ok_or("El archivo no tiene un directorio válido.")?;
    let (html, links) = render_markdown(text, directory)?;
    Ok(Document {
        html,
        json: None,
        path,
        links,
    })
}

fn render_markdown(text: &str, directory: &Path) -> Result<(String, Vec<Link>), String> {
    let options = Options::ENABLE_TABLES
        | Options::ENABLE_STRIKETHROUGH
        | Options::ENABLE_TASKLISTS
        | Options::ENABLE_GFM;
    // Bound parser output before materializing it for headings, code and image labels.
    let events: Vec<_> = Parser::new_ext(text, options)
        .take(MAX_EVENTS + 1)
        .collect();
    if events.len() > MAX_EVENTS {
        return Err("El documento contiene demasiados elementos para abrirlo.".into());
    }

    let mut state = RenderState {
        directory,
        links: Vec::new(),
        seen_headings: HashSet::new(),
        heading_suffixes: HashMap::new(),
        image_attempts: 128,
        image_bytes: MAX_DOCUMENT_IMAGE_BYTES,
        image_pixels: MAX_DOCUMENT_IMAGE_PIXELS,
        highlight_bytes: MAX_TOTAL_HIGHLIGHT_BYTES,
    };

    let mut rendered = Vec::with_capacity(events.len());
    let mut events = events.into_iter().peekable();
    while let Some(event) = events.next() {
        match event {
            Event::Html(_) | Event::InlineHtml(_) => {}
            Event::Start(Tag::Heading { level, .. }) => {
                let heading_events: Vec<_> = events
                    .by_ref()
                    .take_while(|event| !matches!(event, Event::End(TagEnd::Heading(_))))
                    .collect();
                let name = plain_text(&heading_events);
                let id = state.heading_id(&name);
                rendered.push(Event::Html(format!("<{level} id=\"{id}\">").into()));
                emit_inline(&mut state, heading_events.into_iter(), &mut rendered)?;
                rendered.push(Event::Html(format!("</{level}>\n").into()));
            }
            Event::Start(Tag::CodeBlock(CodeBlockKind::Fenced(info))) => {
                let mut code = String::new();
                for event in events
                    .by_ref()
                    .take_while(|event| !matches!(event, Event::End(TagEnd::CodeBlock)))
                {
                    if let Event::Text(text) = event {
                        code.push_str(&text);
                    }
                }

                let mut block = String::from("<pre><code>");
                let language = info.split_whitespace().next().unwrap_or_default();
                if code.len() <= state.highlight_bytes && code.len() <= MAX_HIGHLIGHT_BYTES {
                    state.highlight_bytes -= code.len();
                    highlight_code(&code, language, &mut block);
                } else {
                    escape(&code, &mut block);
                }
                block.push_str("</code></pre>\n");
                rendered.push(Event::Html(block.into()));
            }
            Event::Start(Tag::Image { dest_url, .. }) => {
                let label = read_image_label(&mut events);
                rendered.push(state.image(&dest_url, &label));
            }
            Event::Start(Tag::Link {
                link_type,
                dest_url,
                ..
            }) => {
                rendered.push(state.link(link_type, dest_url.as_ref())?);
            }
            event => rendered.push(event),
        }
    }

    let mut output = String::new();
    html::push_html(&mut output, rendered.into_iter());
    Ok((output, state.links))
}

struct RenderState<'a> {
    directory: &'a Path,
    links: Vec<Link>,
    seen_headings: HashSet<String>,
    heading_suffixes: HashMap<String, usize>,
    image_attempts: usize,
    image_bytes: usize,
    image_pixels: u32,
    highlight_bytes: usize,
}

impl RenderState<'_> {
    fn heading_id(&mut self, title: &str) -> String {
        let mut slug = String::new();
        for character in title.nfc().flat_map(char::to_lowercase) {
            if character.is_whitespace() {
                if !slug.is_empty() && !slug.ends_with('-') {
                    slug.push('-');
                }
            } else if character.is_alphanumeric() || matches!(character, '-' | '_') {
                slug.push(character);
            }
            if slug.len() >= 256 {
                break;
            }
        }

        let stem = slug.trim_matches('-');
        let stem = if stem.is_empty() { "seccion" } else { stem };
        if self.seen_headings.insert(stem.to_owned()) {
            return stem.to_owned();
        }
        let suffix = self.heading_suffixes.entry(stem.to_owned()).or_insert(1);
        loop {
            let candidate = format!("{stem}-{suffix}");
            *suffix += 1;
            if self.seen_headings.insert(candidate.clone()) {
                return candidate;
            }
        }
    }

    fn link<'a>(
        &mut self,
        link_type: pulldown_cmark::LinkType,
        target: &str,
    ) -> Result<Event<'a>, String> {
        if self.links.len() >= MAX_REFERENCES {
            return Err("El documento contiene demasiados enlaces.".into());
        }

        let index = self.links.len();
        self.links.push(classify_link(target));
        Ok(Event::Start(Tag::Link {
            link_type,
            // Markdown URLs never reach the browser's href attribute.
            dest_url: format!("#link-{index}").into(),
            title: "".into(),
            id: "".into(),
        }))
    }

    fn image<'a>(&mut self, target: &str, label: &str) -> Event<'a> {
        let mut markup = String::new();
        if let Some((mime, bytes)) = self.read_image(target) {
            markup.push_str("<img decoding=\"async\" loading=\"lazy\" src=\"data:");
            markup.push_str(mime);
            markup.push_str(";base64,");
            STANDARD.encode_string(bytes, &mut markup);
            markup.push_str("\" alt=\"");
            escape(label, &mut markup);
            markup.push_str("\">");
        } else if Url::parse(target)
            .ok()
            .is_some_and(|url| matches!(url.scheme(), "https" | "http"))
        {
            markup.push_str(
                "<span class=\"image-remote\" title=\"Imagen externa. El lector no la descarga.\">",
            );
            escape(
                if label.is_empty() {
                    "Imagen externa"
                } else {
                    label
                },
                &mut markup,
            );
            markup.push_str("</span>");
        } else {
            markup.push_str("<span class=\"image-unavailable\">");
            if label.is_empty() {
                markup.push_str("Imagen no disponible");
            } else {
                escape(label, &mut markup);
                markup.push_str(" (imagen no disponible)");
            }
            markup.push_str("</span>");
        }

        Event::Html(markup.into())
    }

    fn read_image(&mut self, target: &str) -> Option<(&'static str, Vec<u8>)> {
        let limit = MAX_IMAGE_BYTES.min(self.image_bytes);
        if limit == 0 || self.image_attempts == 0 {
            return None;
        }

        let relative = local_path(target)?;
        // Require a known extension before accessing the file system. Bytes still dictate its MIME.
        let extension = relative.extension()?.to_str()?.to_ascii_lowercase();
        let mime = match extension.as_str() {
            "png" => "image/png",
            "jpg" | "jpeg" => "image/jpeg",
            "webp" => "image/webp",
            _ => return None,
        };

        self.image_attempts -= 1;
        let file = open_beneath(self.directory, &relative).ok()?;
        let bytes = read_bounded(file, limit).ok()?;
        self.image_bytes -= bytes.len();
        let (width, height) = image_dimensions(mime, &bytes)?;
        let pixels = width.checked_mul(height)?;
        if pixels == 0 || pixels > MAX_IMAGE_PIXELS || pixels > self.image_pixels {
            return None;
        }

        self.image_pixels -= pixels;

        Some((mime, bytes))
    }
}

fn emit_inline<'a>(
    state: &mut RenderState<'_>,
    events: impl Iterator<Item = Event<'a>>,
    output: &mut Vec<Event<'a>>,
) -> Result<(), String> {
    let mut events = events.peekable();
    while let Some(event) = events.next() {
        match event {
            Event::Html(_) | Event::InlineHtml(_) => {}
            Event::Start(Tag::Link {
                link_type,
                dest_url,
                ..
            }) => output.push(state.link(link_type, dest_url.as_ref())?),
            Event::Start(Tag::Image { dest_url, .. }) => {
                let label = read_image_label(&mut events);
                output.push(state.image(&dest_url, &label));
            }
            event => output.push(event),
        }
    }
    Ok(())
}

fn read_image_label<'a>(events: &mut impl Iterator<Item = Event<'a>>) -> String {
    let mut depth = 1;
    let mut label = String::new();
    for event in events {
        match event {
            Event::Start(Tag::Image { .. }) => depth += 1,
            Event::End(TagEnd::Image) => {
                depth -= 1;
                if depth == 0 {
                    break;
                }
            }
            Event::Text(value) | Event::Code(value) => label.push_str(&value),
            Event::SoftBreak | Event::HardBreak => label.push(' '),
            _ => {}
        }
    }
    label
}

fn plain_text(events: &[Event<'_>]) -> String {
    let mut output = String::new();
    for event in events {
        match event {
            Event::Text(value) | Event::Code(value) => output.push_str(value),
            Event::SoftBreak | Event::HardBreak => output.push(' '),
            _ => {}
        }
    }
    output
}

fn escape(text: &str, destination: &mut String) {
    for character in text.chars() {
        match character {
            '&' => destination.push_str("&amp;"),
            '<' => destination.push_str("&lt;"),
            '>' => destination.push_str("&gt;"),
            '"' => destination.push_str("&quot;"),
            '\'' => destination.push_str("&#39;"),
            _ => destination.push(character),
        }
    }
}

fn classify_link(target: &str) -> Link {
    if target.len() > MAX_TARGET_BYTES || target.chars().any(char::is_control) {
        return Link::Blocked;
    }

    if let Ok(url) = Url::parse(target) {
        return if matches!(url.scheme(), "https" | "http")
            && url.host_str().is_some()
            && url.username().is_empty()
            && url.password().is_none()
        {
            Link::External(url.into())
        } else {
            Link::Blocked
        };
    }

    if let Some(fragment) = target.strip_prefix('#') {
        return decode_anchor(fragment).map_or(Link::Blocked, Link::Anchor);
    }

    let (path, fragment) = match target.split_once('#') {
        Some((path, fragment)) => (path, decode_anchor(fragment)),
        None => (target, None),
    };
    match local_path(path) {
        Some(relative) if is_supported(&relative) => Link::Document(relative, fragment),
        _ => Link::Blocked,
    }
}

fn decode_anchor(fragment: &str) -> Option<String> {
    let fragment = percent_decode_str(fragment).decode_utf8().ok()?;
    if fragment.chars().any(char::is_control) {
        return None;
    }
    Some(fragment.nfc().collect())
}

fn local_path(target: &str) -> Option<PathBuf> {
    if target.is_empty() || target.len() > MAX_TARGET_BYTES {
        return None;
    }

    let decoded = percent_decode_str(target).decode_utf8().ok()?;
    if decoded.starts_with('/')
        || decoded.contains(['\\', ':', '?', '#'])
        || decoded.chars().any(char::is_control)
        || decoded.split('/').any(|part| part == "..")
    {
        return None;
    }

    let path = Path::new(decoded.as_ref());
    validate_relative(path).ok()?;
    Some(
        path.components()
            .filter_map(|component| match component {
                Component::Normal(name) => Some(name),
                _ => None,
            })
            .collect(),
    )
}

fn validate_relative(path: &Path) -> io::Result<()> {
    if path.file_name().is_none()
        || path
            .components()
            .any(|component| !matches!(component, Component::Normal(_) | Component::CurDir))
    {
        return Err(io::ErrorKind::PermissionDenied.into());
    }
    Ok(())
}

#[cfg(unix)]
fn open_beneath(directory: &Path, relative: &Path) -> io::Result<File> {
    use std::{
        ffi::CString,
        os::{
            fd::{AsRawFd, FromRawFd},
            unix::ffi::OsStrExt,
        },
    };

    fn open_at(parent: &File, name: &std::ffi::OsStr, flags: libc::c_int) -> io::Result<File> {
        let name = CString::new(name.as_bytes())?;
        // SAFETY: the parent descriptor stays open during the call, name is C-terminated,
        // and none of the supplied flags create a file.
        let fd = unsafe {
            libc::openat(
                parent.as_raw_fd(),
                name.as_ptr(),
                flags | libc::O_RDONLY | libc::O_NOFOLLOW | libc::O_CLOEXEC | libc::O_NONBLOCK,
            )
        };
        if fd < 0 {
            return Err(io::Error::last_os_error());
        }
        // SAFETY: openat transferred ownership of a fresh descriptor.
        Ok(unsafe { File::from_raw_fd(fd) })
    }

    validate_relative(relative)?;
    if !directory.is_absolute() {
        return Err(io::ErrorKind::PermissionDenied.into());
    }

    // Open every component by descriptor, including the trusted root's own parents, so a
    // concurrent symlink replacement cannot redirect subsequent relative opens.
    let mut current = File::open("/")?;
    let mut components = directory
        .components()
        .chain(relative.components())
        .peekable();
    while let Some(component) = components.next() {
        match component {
            Component::RootDir | Component::CurDir => {}
            Component::Normal(name) => {
                let flags = if components.peek().is_some() {
                    libc::O_DIRECTORY
                } else {
                    0
                };
                current = open_at(&current, name, flags)?;
            }
            _ => return Err(io::ErrorKind::PermissionDenied.into()),
        }
    }
    Ok(current)
}

#[cfg(windows)]
fn open_beneath(directory: &Path, relative: &Path) -> io::Result<File> {
    use std::{
        ffi::OsString,
        fs::OpenOptions,
        os::windows::{
            ffi::OsStringExt,
            fs::{MetadataExt, OpenOptionsExt},
            io::AsRawHandle,
        },
        path::Prefix,
    };
    use windows_sys::Win32::Storage::FileSystem::{
        GetFinalPathNameByHandleW, FILE_ATTRIBUTE_REPARSE_POINT, FILE_FLAG_OPEN_REPARSE_POINT,
    };

    validate_relative(relative)?;
    if !matches!(
        directory.components().next(),
        Some(Component::Prefix(prefix)) if matches!(prefix.kind(), Prefix::Disk(_) | Prefix::VerbatimDisk(_))
    ) {
        return Err(io::ErrorKind::PermissionDenied.into());
    }

    let mut path = directory.to_owned();
    for component in relative.components() {
        if let Component::Normal(name) = component {
            if name.to_string_lossy().contains(':') {
                return Err(io::ErrorKind::PermissionDenied.into());
            }
            path.push(name);
            if fs::symlink_metadata(&path)?.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT != 0 {
                return Err(io::ErrorKind::PermissionDenied.into());
            }
        }
    }

    let file = OpenOptions::new()
        .read(true)
        .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT)
        .open(&path)?;
    if file.metadata()?.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT != 0 {
        return Err(io::ErrorKind::PermissionDenied.into());
    }

    // Verify the opened handle because path components
    // can be substituted between opens. A canonical explicit input carries the \\?\ prefix.
    let mut actual = vec![0_u16; 32_768];
    // SAFETY: the live handle is owned by file and actual is a writable UTF-16 buffer.
    let count = unsafe {
        GetFinalPathNameByHandleW(
            file.as_raw_handle(),
            actual.as_mut_ptr(),
            actual.len() as u32,
            0,
        )
    } as usize;
    if count == 0 || count >= actual.len() {
        return Err(io::ErrorKind::PermissionDenied.into());
    }

    let actual = PathBuf::from(OsString::from_wide(&actual[..count]));
    if !actual.starts_with(directory) {
        return Err(io::ErrorKind::PermissionDenied.into());
    }
    Ok(file)
}

fn image_dimensions(mime: &str, bytes: &[u8]) -> Option<(u32, u32)> {
    match mime {
        "image/png" if bytes.starts_with(b"\x89PNG\r\n\x1a\n\0\0\0\x0dIHDR") => {
            let width = u32::from_be_bytes(bytes.get(16..20)?.try_into().ok()?);
            let height = u32::from_be_bytes(bytes.get(20..24)?.try_into().ok()?);
            // Animated images can expand to many frames even within the compressed byte limit.
            let mut chunks = bytes.get(8..)?;
            while chunks.len() >= 12 {
                let size = u32::from_be_bytes(chunks[..4].try_into().ok()?) as usize;
                match &chunks[4..8] {
                    b"acTL" => return None,
                    b"IEND" if size == 0 => return Some((width, height)),
                    _ => chunks = chunks.get(size.checked_add(12)?..)?,
                }
            }
            None
        }
        "image/jpeg" if bytes.starts_with(&[0xff, 0xd8]) => jpeg_dimensions(&bytes[2..]),
        "image/webp" if bytes.starts_with(b"RIFF") && bytes.get(8..12)? == b"WEBP" => {
            match bytes.get(12..16)? {
                // Dimensions are stored as one less than their actual value.
                b"VP8X" if bytes.get(20)? & 0x02 == 0 => {
                    let bytes = bytes.get(..30)?;
                    let width = u32::from_le_bytes([bytes[24], bytes[25], bytes[26], 0]) + 1;
                    let height = u32::from_le_bytes([bytes[27], bytes[28], bytes[29], 0]) + 1;
                    Some((width, height))
                }
                b"VP8L" if *bytes.get(20)? == 0x2f => {
                    let dimensions = u32::from_le_bytes(bytes.get(21..25)?.try_into().ok()?);
                    Some(((dimensions & 0x3fff) + 1, ((dimensions >> 14) & 0x3fff) + 1))
                }
                b"VP8 " if bytes.get(23..26)? == [0x9d, 0x01, 0x2a] => {
                    let width = u16::from_le_bytes(bytes.get(26..28)?.try_into().ok()?) & 0x3fff;
                    let height = u16::from_le_bytes(bytes.get(28..30)?.try_into().ok()?) & 0x3fff;
                    Some((u32::from(width), u32::from(height)))
                }
                _ => None,
            }
        }
        _ => None,
    }
}

fn jpeg_dimensions(mut segments: &[u8]) -> Option<(u32, u32)> {
    while let Some(remaining) = segments.strip_prefix(&[0xff]) {
        let first_byte = remaining.iter().position(|byte| *byte != 0xff)?;
        let (marker, remaining) = remaining.get(first_byte..)?.split_first()?;
        if matches!(marker, 0xda | 0xd9) {
            return None;
        }

        let size = u16::from_be_bytes(remaining.get(..2)?.try_into().ok()?) as usize;
        if size < 2 {
            return None;
        }
        let (segment, next) = remaining.split_at_checked(size)?;
        if matches!(marker, 0xc0..=0xc3 | 0xc5..=0xc7 | 0xc9..=0xcb | 0xcd..=0xcf) {
            let height = u16::from_be_bytes(segment.get(3..5)?.try_into().ok()?);
            let width = u16::from_be_bytes(segment.get(5..7)?.try_into().ok()?);
            return Some((u32::from(width), u32::from(height)));
        }
        segments = next;
    }
    None
}

fn highlight_code(code: &str, language: &str, output: &mut String) {
    let (line_comment, keywords): (&str, &[&str]) = match language.to_ascii_lowercase().as_str() {
        "rust" | "rs" => (
            "//",
            &[
                "as", "async", "await", "const", "crate", "else", "enum", "fn", "for", "if",
                "impl", "in", "let", "loop", "match", "mod", "move", "mut", "pub", "return",
                "self", "static", "struct", "trait", "type", "use", "where", "while", "true",
                "false",
            ],
        ),
        "js" | "javascript" | "ts" | "typescript" => (
            "//",
            &[
                "async",
                "await",
                "break",
                "class",
                "const",
                "else",
                "enum",
                "export",
                "extends",
                "false",
                "for",
                "from",
                "function",
                "if",
                "import",
                "interface",
                "let",
                "new",
                "null",
                "return",
                "throw",
                "true",
                "try",
                "type",
                "undefined",
                "var",
                "while",
            ],
        ),
        "py" | "python" => (
            "#",
            &[
                "and", "as", "async", "await", "class", "def", "else", "except", "False", "for",
                "from", "if", "import", "in", "lambda", "None", "not", "or", "pass", "raise",
                "return", "True", "try", "while", "with", "yield",
            ],
        ),
        "sh" | "shell" | "bash" => (
            "#",
            &[
                "case", "do", "done", "elif", "else", "esac", "export", "fi", "for", "function",
                "if", "in", "local", "return", "set", "then", "until", "while",
            ],
        ),
        "json" => ("", &["false", "null", "true"]),
        _ => return escape(code, output),
    };

    let mut remaining = code;
    while let Some(character) = remaining.chars().next() {
        let (token_length, class) =
            if !line_comment.is_empty() && remaining.starts_with(line_comment) {
                (
                    remaining.find('\n').unwrap_or(remaining.len()),
                    Some("tok-comment"),
                )
            } else if matches!(character, '\'' | '"' | '`') {
                (quoted_length(remaining, character), Some("tok-string"))
            } else if character.is_ascii_digit() {
                (
                    remaining
                        .find(|value: char| {
                            !value.is_ascii_alphanumeric() && !matches!(value, '.' | '_')
                        })
                        .unwrap_or(remaining.len()),
                    Some("tok-number"),
                )
            } else if character == '_' || character.is_alphabetic() {
                let length = remaining
                    .find(|value: char| !value.is_alphanumeric() && value != '_')
                    .unwrap_or(remaining.len());
                let class = keywords
                    .contains(&&remaining[..length])
                    .then_some("tok-keyword");
                (length, class)
            } else {
                (character.len_utf8(), None)
            };

        let (token, rest) = remaining.split_at(token_length);
        if let Some(class) = class {
            output.push_str("<span class=\"");
            output.push_str(class);
            output.push_str("\">");
        }
        escape(token, output);
        if class.is_some() {
            output.push_str("</span>");
        }
        remaining = rest;
    }
}

fn quoted_length(code: &str, delimiter: char) -> usize {
    let mut escaped = false;
    for (index, character) in code.char_indices().skip(1) {
        if character == '\n' {
            return index;
        }
        if character == delimiter && !escaped {
            return index + delimiter.len_utf8();
        }
        escaped = !escaped && character == '\\';
    }
    code.len()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn json_keeps_original_text_and_reports_invalid_syntax() {
        let directory = tempfile::tempdir().unwrap();
        let file = directory.path().join("example.JSON");
        let original = r#"{"id":9007199254740993,"id":9007199254740995,"large":1e500}"#;
        fs::write(&file, original).unwrap();
        let json = load_document(&file).unwrap().json.unwrap();
        assert_eq!(json.text, original);
        assert!(json.error.is_none());

        let invalid = "{\n  \"id\": }";
        fs::write(&file, invalid).unwrap();
        let json = load_linked_document(
            &directory.path().canonicalize().unwrap(),
            Path::new("example.JSON"),
        )
        .unwrap()
        .json
        .unwrap();
        assert_eq!(json.text, invalid);
        assert_eq!(json.error.unwrap().line, 2);
    }

    #[test]
    fn drops_raw_html_and_keeps_links_opaque() {
        let text = "<script>untrusted</script>\n\n[Website](https://example.org) \
                    [Local](Guide%20ES.MARKDOWN#introducci%C3%B3n) \
                    [Blocked](javascript:ignored) ![Remote](https://example.org/pixel.png)";
        let (markup, links) = render_markdown(text, Path::new(".")).unwrap();

        assert!(!markup.contains("<script"));
        assert!(!markup.contains("https:") && !markup.contains("javascript:"));
        assert!(markup.contains("href=\"#link-0\""));
        assert!(markup.contains("class=\"image-remote\""));
        assert_eq!(
            links,
            [
                Link::External("https://example.org/".into()),
                Link::Document("Guide ES.MARKDOWN".into(), Some("introducción".into())),
                Link::Blocked,
            ]
        );
    }

    #[test]
    fn preserves_gfm_semantics_and_fenced_code_is_escaped() {
        let text = "# Introducción\n# Introducción\n\n| A | B |\n|---|---|\n|C|D|\n\n\
                    - [x] ~~done~~\n\n```rust\nfn main() { let x = \"<tag>\"; }\n```";
        let (markup, _) = render_markdown(text, Path::new(".")).unwrap();

        assert!(markup.contains("id=\"introducción\""));
        assert!(markup.contains("id=\"introducción-1\""));
        assert!(markup.contains("<table>"));
        assert!(markup.contains("disabled"));
        assert!(markup.contains("<del>done</del>"));
        assert!(markup.contains("class=\"tok-keyword\">fn"));
        assert!(markup.contains("&lt;tag&gt;"));
    }

    #[test]
    fn rejects_references_outside_the_document_directory() {
        for target in [
            "../guide.md",
            "%2E%2E/guide.md",
            "/guide.md",
            "C%3a/guide.md",
            "//server/guide.md",
            "file:///guide.md",
            "folder%5cguide.md",
        ] {
            assert_eq!(classify_link(target), Link::Blocked, "{target}");
        }
        assert_eq!(
            classify_link("./docs/guide.md"),
            Link::Document("docs/guide.md".into(), None)
        );
    }

    #[test]
    fn malformed_images_fail_without_panicking() {
        let mut broken_webp = b"RIFF\x00\x00\x00\x00WEBPVP8X\x00\x00\x00\x00\x00".to_vec();
        assert_eq!(image_dimensions("image/webp", &broken_webp), None);
        broken_webp.resize(30, 0);
        assert_eq!(image_dimensions("image/webp", &broken_webp), Some((1, 1)));
        assert_eq!(
            image_dimensions("image/jpeg", &[0xff, 0xd8, 0xff, 0xc0, 0, 1]),
            None
        );
    }

    #[cfg(unix)]
    #[test]
    fn linked_open_rejects_symlinks_and_fifo_inputs() {
        use std::{
            ffi::CString,
            os::unix::{ffi::OsStrExt, fs::symlink},
        };

        let directory = tempfile::tempdir().unwrap();
        let root = directory.path().canonicalize().unwrap();
        fs::write(root.join("legitimate.md"), "# Real").unwrap();
        symlink(root.join("legitimate.md"), root.join("alias.md")).unwrap();
        assert!(load_linked_document(&root, Path::new("alias.md")).is_err());
        assert!(load_linked_document(&root, Path::new("legitimate.md")).is_ok());

        let fifo = root.join("fifo.md");
        let name = CString::new(fifo.as_os_str().as_bytes()).unwrap();
        // SAFETY: a temporary, NUL-terminated path grants access only to this fixture.
        assert_eq!(unsafe { libc::mkfifo(name.as_ptr(), 0o600) }, 0);
        assert!(load_linked_document(&root, Path::new("fifo.md")).is_err());
    }
}
