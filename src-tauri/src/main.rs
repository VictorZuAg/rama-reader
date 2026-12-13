#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod association;
mod document;
mod reader;

use std::{
    ffi::OsString,
    path::PathBuf,
    sync::{atomic::Ordering, Mutex},
};

use reader::{Message, Reader, Snapshot};
use tauri::{
    webview::NewWindowResponse, AppHandle, DragDropEvent, Manager, RunEvent, State, WebviewEvent,
    WebviewWindowBuilder, WindowEvent,
};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons};
use url::Url;

#[tauri::command]
fn snapshot(reader: State<'_, Reader>) -> Snapshot {
    reader.snapshot()
}

#[tauri::command]
fn choose_file(app: AppHandle, reader: State<'_, Reader>) {
    if reader.dialog_open.swap(true, Ordering::AcqRel) {
        return;
    }
    let callback_app = app.clone();
    let mut dialog = app
        .dialog()
        .file()
        .set_title("Abrir documento")
        .add_filter(
            "Documentos",
            &[
                "md", "markdown", "json", "yaml", "yml", "MD", "MARKDOWN", "JSON", "YAML", "YML",
            ],
        )
        .add_filter("YAML", &["yaml", "yml", "YAML", "YML"])
        .add_filter("JSON", &["json", "JSON"])
        .add_filter("Markdown", &["md", "markdown", "MD", "MARKDOWN"]);
    if let Some(window) = app.get_webview_window("main") {
        dialog = dialog.set_parent(&window);
    }
    dialog.pick_file(move |selected| {
        let reader = callback_app.state::<Reader>();
        reader.dialog_open.store(false, Ordering::Release);
        if let Some(path) = selected.and_then(|file| file.into_path().ok()) {
            reader.open(path);
        }
    });
}

#[tauri::command]
async fn navigate(
    app: AppHandle,
    reader: State<'_, Reader>,
    session: u32,
    revision: u32,
    index: usize,
) -> Result<Option<String>, String> {
    let (send, receive) = std::sync::mpsc::channel();
    reader.send(Message::Navigate {
        session,
        revision,
        index,
        result: send,
    })?;
    let action = tauri::async_runtime::spawn_blocking(move || receive.recv())
        .await
        .map_err(|_| reader::UNAVAILABLE.to_owned())?
        .map_err(|_| reader::UNAVAILABLE.to_owned())??;
    match action {
        reader::Navigation::None => Ok(None),
        reader::Navigation::Anchor(anchor) => Ok(Some(anchor)),
        reader::Navigation::External(url) => {
            confirm_external(&app, session, revision, url);
            Ok(None)
        }
    }
}

fn confirm_external(app: &AppHandle, session: u32, revision: u32, url: Url) {
    let reader = app.state::<Reader>();
    if reader.dialog_open.swap(true, Ordering::AcqRel) {
        return;
    }
    let callback_app = app.clone();
    let host = url.host_str().unwrap_or_default();
    let mut dialog = app
        .dialog()
        .message(format!("¿Abrir {host} en tu navegador?"))
        .title("Enlace externo")
        .buttons(MessageDialogButtons::OkCancelCustom(
            "Abrir".to_owned(),
            "Cancelar".to_owned(),
        ));
    if let Some(window) = app.get_webview_window("main") {
        dialog = dialog.parent(&window);
    }
    dialog.show(move |accepted| {
        let reader = callback_app.state::<Reader>();
        reader.dialog_open.store(false, Ordering::Release);
        if accepted && reader.is_current(session, revision) {
            let _ = open::that_detached(url.as_str());
        }
    });
}

#[tauri::command]
fn go_back(reader: State<'_, Reader>, session: u32, revision: u32) -> Result<(), String> {
    reader.send(Message::Back { session, revision })
}

#[tauri::command]
fn reload(reader: State<'_, Reader>, session: u32, revision: u32) -> Result<(), String> {
    reader.send(Message::Reload { session, revision })
}

fn argument_path(args: impl IntoIterator<Item = OsString>, cwd: PathBuf) -> Option<PathBuf> {
    let arg = args
        .into_iter()
        .skip(1)
        .find(|arg| arg != "--" && !arg.to_string_lossy().starts_with("-psn_"))?;
    Some(cwd.join(arg))
}

#[derive(Default)]
struct Startup(Mutex<Option<PathBuf>>);

fn open_from_system(app: &AppHandle, path: PathBuf) {
    let startup = app.state::<Startup>();
    let mut pending = startup.0.lock().expect("startup lock");
    if let Some(reader) = app.try_state::<Reader>() {
        reader.open(path);
    } else {
        *pending = Some(path);
    }
}

fn show_main(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

fn local_navigation(url: &Url, dev_url: Option<&Url>) -> bool {
    if dev_url.is_some_and(|dev| url.origin() == dev.origin()) {
        return true;
    }
    let expected_origin = if cfg!(windows) {
        ("http", "tauri.localhost")
    } else {
        ("tauri", "localhost")
    };
    url.scheme() == expected_origin.0
        && url.host_str() == Some(expected_origin.1)
        && url.port().is_none()
}

fn handle_drop(app: &AppHandle, event: &DragDropEvent) {
    if let DragDropEvent::Drop { paths, .. } = event {
        if let Some(path) = paths.first() {
            open_from_system(app, path.clone());
        }
    }
}

fn main() {
    tauri::Builder::default()
        .manage(Startup::default())
        .plugin(tauri_plugin_single_instance::init(|app, args, cwd| {
            if let Some(path) = argument_path(args.into_iter().map(OsString::from), cwd.into()) {
                open_from_system(app, path);
            }
            show_main(app);
        }))
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            snapshot,
            choose_file,
            navigate,
            go_back,
            reload,
            association::default_reader_status,
            association::set_default_reader
        ])
        .setup(|app| {
            {
                let startup = app.state::<Startup>();
                let mut pending = startup.0.lock().expect("startup lock");
                app.manage(Reader::new(app.handle().clone())?);
                let path = pending.take().or_else(|| {
                    argument_path(
                        std::env::args_os(),
                        std::env::current_dir().unwrap_or_default(),
                    )
                });
                if let Some(path) = path {
                    app.state::<Reader>().open(path);
                }
            }
            let configuration = &app.config().app.windows[0];
            let dev_url = tauri::is_dev()
                .then(|| app.config().build.dev_url.clone())
                .flatten();
            WebviewWindowBuilder::from_config(app, configuration)?
                .on_navigation(move |url| local_navigation(url, dev_url.as_ref()))
                .on_new_window(|_, _| NewWindowResponse::Deny)
                .build()?;
            Ok(())
        })
        .on_webview_event(|webview, event| {
            if let WebviewEvent::DragDrop(event) = event {
                handle_drop(webview.app_handle(), event);
            }
        })
        .on_window_event(|window, event| {
            if let WindowEvent::Focused(true) = event {
                if let Some(reader) = window.try_state::<Reader>() {
                    let _ = reader.send(Message::Resume);
                }
            }
        })
        .build(tauri::generate_context!())
        .expect("cannot initialize the document reader")
        .run(|app, event| match event {
            #[cfg(target_os = "macos")]
            RunEvent::Opened { urls } => {
                if let Some(path) = urls.first().and_then(|url| url.to_file_path().ok()) {
                    open_from_system(app, path);
                    show_main(app);
                }
            }
            #[cfg(target_os = "macos")]
            RunEvent::Reopen { .. } => show_main(app),
            RunEvent::Exit => {
                if let Some(reader) = app.try_state::<Reader>() {
                    let _ = reader.send(Message::Shutdown);
                }
            }
            _ => {}
        });
}

#[cfg(test)]
mod tests {
    use super::{argument_path, local_navigation};
    use std::{ffi::OsString, path::PathBuf};
    use url::Url;

    #[test]
    fn preserves_spaces_unicode_and_sender_directory() {
        let args = ["reader", "--", "guía local.markdown"].map(OsString::from);
        let workspace = PathBuf::from("project").join("docs");
        assert_eq!(
            argument_path(args, workspace.clone()),
            Some(workspace.join("guía local.markdown"))
        );
    }

    #[test]
    fn navigation_denies_foreign_origins() {
        let dev = Url::parse("http://127.0.0.1:1420").unwrap();
        assert!(local_navigation(&dev, Some(&dev)));
        assert!(!local_navigation(
            &Url::parse("http://127.0.0.1:1421").unwrap(),
            Some(&dev)
        ));
        assert!(!local_navigation(
            &Url::parse("https://example.com").unwrap(),
            Some(&dev)
        ));
        assert!(!local_navigation(
            &Url::parse("file:///private/README.md").unwrap(),
            None
        ));
    }
}
