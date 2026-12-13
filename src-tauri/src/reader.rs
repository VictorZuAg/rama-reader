use crate::document::{self, Document, Link};
use notify::{EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use serde::Serialize;
use std::{
    io,
    path::PathBuf,
    sync::{
        atomic::{AtomicBool, Ordering},
        mpsc::{self, Receiver, Sender, SyncSender},
        Arc, Mutex,
    },
    time::{Duration, Instant},
};
use tauri::{AppHandle, Emitter};
use url::Url;

pub const UNAVAILABLE: &str = "No se pudo completar la operación. Intenta de nuevo.";
const CHANGE_DELAY: Duration = Duration::from_millis(125);
const MAX_CHANGE_DELAY: Duration = Duration::from_millis(500);
const FALLBACK_DELAY: Duration = Duration::from_secs(3);
const MAX_HISTORY: usize = 64;

#[derive(Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    pub generation: u32,
    pub document: Option<View>,
    pub error: Option<String>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct View {
    pub session: u32,
    pub revision: u32,
    pub title: String,
    pub html: Arc<str>,
    pub json: Option<Arc<document::JsonSource>>,
    pub anchor: Option<String>,
    pub can_go_back: bool,
}

pub enum Navigation {
    None,
    Anchor(String),
    External(Url),
}

pub enum Message {
    Open(PathBuf),
    Navigate {
        session: u32,
        revision: u32,
        index: usize,
        result: Sender<Result<Navigation, String>>,
    },
    Back {
        session: u32,
        revision: u32,
    },
    Reload {
        session: u32,
        revision: u32,
    },
    Changed {
        session: u32,
        queued: Arc<AtomicBool>,
        watch_invalid: Arc<AtomicBool>,
    },
    Resume,
    Shutdown,
}

pub struct Reader {
    commands: SyncSender<Message>,
    state: Arc<Mutex<Snapshot>>,
    pub dialog_open: AtomicBool,
}

impl Reader {
    pub fn new(app: AppHandle) -> io::Result<Self> {
        let (commands, receive) = mpsc::sync_channel(32);
        let state = Arc::new(Mutex::new(Snapshot::default()));
        let mut worker = Worker {
            app,
            commands: commands.clone(),
            state: Arc::clone(&state),
            active: None,
            history: Vec::new(),
            watcher: None,
            pending: None,
            serial: 0,
        };
        std::thread::Builder::new()
            .name("markdown-reader".to_owned())
            .spawn(move || worker.run(&receive))?;
        Ok(Self {
            commands,
            state,
            dialog_open: AtomicBool::new(false),
        })
    }

    pub fn snapshot(&self) -> Snapshot {
        self.state.lock().expect("snapshot lock").clone()
    }

    pub fn is_current(&self, session: u32, revision: u32) -> bool {
        self.snapshot()
            .document
            .is_some_and(|document| document.session == session && document.revision == revision)
    }

    pub fn send(&self, message: Message) -> Result<(), String> {
        self.commands
            .try_send(message)
            .map_err(|_| UNAVAILABLE.to_owned())
    }

    pub fn open(&self, path: PathBuf) {
        let _ = self.send(Message::Open(path));
    }
}

#[derive(Clone)]
struct Source {
    directory: PathBuf,
    relative: PathBuf,
}

impl Source {
    fn load(&self) -> Result<Document, String> {
        document::load_linked_document(&self.directory, &self.relative)
    }
}

struct Active {
    session: u32,
    revision: u32,
    source: Source,
    path: PathBuf,
    links: Vec<Link>,
}

struct HistoryEntry {
    session: u32,
    source: Source,
}

struct PendingChange {
    first: Instant,
    due: Instant,
    retry: bool,
}

struct Worker {
    app: AppHandle,
    commands: SyncSender<Message>,
    state: Arc<Mutex<Snapshot>>,
    active: Option<Active>,
    history: Vec<HistoryEntry>,
    watcher: Option<RecommendedWatcher>,
    pending: Option<PendingChange>,
    serial: u32,
}

impl Worker {
    fn run(&mut self, receive: &Receiver<Message>) {
        loop {
            let now = Instant::now();
            if self
                .pending
                .as_ref()
                .is_some_and(|change| change.due <= now)
            {
                let change = self.pending.take().expect("due file update");
                self.refresh(change.retry);
                continue;
            }
            let command = match self.pending.as_ref() {
                Some(change) => receive
                    .recv_timeout(change.due.saturating_duration_since(now))
                    .map(Some)
                    .or_else(|err| match err {
                        mpsc::RecvTimeoutError::Timeout => Ok(None),
                        mpsc::RecvTimeoutError::Disconnected => Err(()),
                    }),
                None => receive.recv().map(Some).map_err(|_| ()),
            };
            match command {
                Ok(Some(Message::Shutdown)) | Err(()) => return,
                Ok(Some(message)) => self.handle(message),
                Ok(None) => continue,
            }
        }
    }

    fn handle(&mut self, message: Message) {
        match message {
            Message::Open(path) => match document::load_document(&path) {
                Ok(document) => {
                    self.history.clear();
                    let Some((directory, name)) =
                        document.path.parent().zip(document.path.file_name())
                    else {
                        self.report("No se pudo identificar el archivo seleccionado.".to_owned());
                        return;
                    };
                    // Reload through the same no-follow path used for linked files.
                    let source = Source {
                        directory: directory.to_path_buf(),
                        relative: PathBuf::from(name),
                    };
                    self.install(document, source, None, None, true);
                }
                Err(error) => self.report(error),
            },
            Message::Navigate {
                session,
                revision,
                index,
                result,
            } => {
                let _ = result.send(self.navigate(session, revision, index));
            }
            Message::Back { session, revision } if self.matches(session, revision) => {
                self.back();
            }
            Message::Reload { session, revision } if self.matches(session, revision) => {
                self.refresh(false);
            }
            Message::Changed {
                session,
                queued,
                watch_invalid,
            } => {
                queued.store(false, Ordering::Release);
                if self
                    .active
                    .as_ref()
                    .is_some_and(|active| active.session == session)
                {
                    if watch_invalid.swap(false, Ordering::AcqRel) {
                        self.watcher = None;
                    }
                    let now = Instant::now();
                    let first = self.pending.as_ref().map_or(now, |change| change.first);
                    let due = (now + CHANGE_DELAY).min(first + MAX_CHANGE_DELAY);
                    self.pending = Some(PendingChange {
                        first,
                        due,
                        retry: false,
                    });
                }
            }
            Message::Resume if self.active.is_some() && self.pending.is_none() => {
                self.schedule(CHANGE_DELAY, false);
            }
            Message::Back { .. } | Message::Reload { .. } | Message::Resume | Message::Shutdown => {
            }
        }
    }

    fn matches(&self, session: u32, revision: u32) -> bool {
        self.active
            .as_ref()
            .is_some_and(|active| active.session == session && active.revision == revision)
    }

    fn schedule(&mut self, delay: Duration, retry: bool) {
        let first = Instant::now();
        self.pending = Some(PendingChange {
            first,
            due: first + delay,
            retry,
        });
    }

    fn refresh(&mut self, retry: bool) {
        let Some(active) = self.active.as_ref() else {
            return;
        };
        let source = active.source.clone();
        let session = active.session;
        match source.load() {
            Ok(document) => {
                let state = self.state.lock().expect("snapshot lock");
                let unchanged = state.document.as_ref().is_some_and(|view| {
                    view.html.as_ref() == document.html
                        && view.json.as_deref() == document.json.as_ref()
                        && active.path == document.path
                        && active.links == document.links
                });
                let clear_error = state.error.is_some();
                drop(state);
                if unchanged {
                    if clear_error {
                        self.publish(|state| state.error = None);
                    }
                    if self.watcher.is_none() {
                        self.watch_current();
                    }
                } else {
                    let path_changed = active.path != document.path;
                    self.install(document, source, Some(session), None, path_changed);
                }
            }
            Err(error) if retry => {
                self.report(error);
                self.watch_current();
            }
            Err(_) => self.schedule(Duration::from_millis(300), true),
        }
    }

    fn navigate(
        &mut self,
        session: u32,
        revision: u32,
        index: usize,
    ) -> Result<Navigation, String> {
        let Some(active) = self.active.as_ref() else {
            return Ok(Navigation::None);
        };
        if !self.matches(session, revision) {
            return Ok(Navigation::None);
        }
        match active
            .links
            .get(index)
            .ok_or_else(|| UNAVAILABLE.to_owned())?
        {
            Link::Anchor(anchor) => Ok(Navigation::Anchor(anchor.clone())),
            Link::External(destination) => {
                let url = Url::parse(destination).map_err(|_| UNAVAILABLE.to_owned())?;
                if !matches!(url.scheme(), "http" | "https")
                    || url.host_str().is_none()
                    || !url.username().is_empty()
                    || url.password().is_some()
                {
                    return Err("Este tipo de enlace está bloqueado.".to_owned());
                }
                Ok(Navigation::External(url))
            }
            Link::Blocked => Err("Este enlace queda fuera de los recursos permitidos.".to_owned()),
            Link::Document(relative, anchor) => {
                let directory = active
                    .path
                    .parent()
                    .ok_or_else(|| UNAVAILABLE.to_owned())?
                    .to_path_buf();
                let source = Source {
                    directory,
                    relative: relative.clone(),
                };
                let document = source.load()?;
                let anchor = anchor.clone();
                if self.history.len() == MAX_HISTORY {
                    self.history.remove(0);
                }
                self.history.push(HistoryEntry {
                    session,
                    source: active.source.clone(),
                });
                self.install(document, source, None, anchor, true);
                Ok(Navigation::None)
            }
        }
    }

    fn back(&mut self) {
        let Some(destination) = self.history.last() else {
            return;
        };
        match destination.source.load() {
            Ok(document) => {
                let destination = self.history.pop().expect("back history");
                self.install(
                    document,
                    destination.source,
                    Some(destination.session),
                    None,
                    true,
                );
            }
            Err(error) => self.report(error),
        }
    }

    fn install(
        &mut self,
        document: Document,
        source: Source,
        session: Option<u32>,
        anchor: Option<String>,
        replace_watch: bool,
    ) {
        self.serial += 1;
        let revision = self.serial;
        let session = session.unwrap_or(revision);
        let title = document
            .path
            .file_name()
            .map(|name| name.to_string_lossy().into_owned())
            .unwrap_or_else(|| "Documento Markdown".to_owned());
        let view = View {
            title,
            session,
            revision,
            html: Arc::from(document.html),
            json: document.json.map(Arc::new),
            anchor,
            can_go_back: !self.history.is_empty(),
        };
        self.active = Some(Active {
            session,
            revision,
            source,
            path: document.path,
            links: document.links,
        });
        self.pending = None;
        self.publish(|state| {
            state.document = Some(view);
            state.error = None;
        });
        if replace_watch || self.watcher.is_none() {
            self.watch_current();
            if self.watcher.is_some() {
                // Reconcile edits made while the document was loading before the watcher existed.
                self.schedule(CHANGE_DELAY, false);
            }
        }
    }

    fn publish(&self, update: impl FnOnce(&mut Snapshot)) {
        let mut state = self.state.lock().expect("snapshot lock");
        update(&mut state);
        state.generation += 1;
        drop(state);
        let _ = self.app.emit_to("main", "reader-state", ());
    }

    fn report(&self, error: String) {
        if self.state.lock().expect("snapshot lock").error.as_ref() != Some(&error) {
            self.publish(|state| state.error = Some(error));
        }
    }

    fn watch_current(&mut self) {
        self.watcher = self.active.as_ref().and_then(|active| {
            let directory = active.path.parent()?.to_path_buf();
            let filename = active.path.file_name()?.to_owned();
            let session = active.session;
            let sender = self.commands.clone();
            let queued = Arc::new(AtomicBool::new(false));
            let watch_invalid = Arc::new(AtomicBool::new(false));
            let mut watcher =
                notify::recommended_watcher(move |event: notify::Result<notify::Event>| {
                    if let Ok(event) = event {
                        if event.need_rescan()
                            || (event.paths.contains(&directory)
                                && matches!(
                                    event.kind,
                                    EventKind::Remove(_)
                                        | EventKind::Modify(notify::event::ModifyKind::Name(_))
                                ))
                        {
                            watch_invalid.store(true, Ordering::Release);
                        }
                        if matches!(event.kind, EventKind::Access(_)) {
                            return;
                        }
                        if !event.paths.is_empty()
                            && !event.paths.iter().any(|path| {
                                path == &directory || path.file_name() == Some(filename.as_os_str())
                            })
                        {
                            return;
                        }
                    } else {
                        watch_invalid.store(true, Ordering::Release);
                    }
                    if !queued.swap(true, Ordering::AcqRel)
                        && sender
                            .try_send(Message::Changed {
                                session,
                                queued: Arc::clone(&queued),
                                watch_invalid: Arc::clone(&watch_invalid),
                            })
                            .is_err()
                    {
                        queued.store(false, Ordering::Release);
                    }
                })
                .ok()?;
            watcher
                .watch(active.path.parent()?, RecursiveMode::NonRecursive)
                .ok()?;
            Some(watcher)
        });
        if self.watcher.is_none() {
            self.schedule(FALLBACK_DELAY, true);
        }
    }
}
