#[cfg(target_os = "macos")]
use std::sync::mpsc;
use tauri::AppHandle;

#[cfg(target_os = "macos")]
use objc2_app_kit::NSWorkspace;
#[cfg(target_os = "macos")]
use objc2_foundation::{NSBundle, NSString};
#[cfg(target_os = "macos")]
use objc2_uniform_type_identifiers::UTType;

#[cfg(target_os = "macos")]
const UNAVAILABLE: &str = "No se pudo consultar la asociación de archivos.";

#[cfg(target_os = "macos")]
const BUNDLE_ID: &str = "org.universalmarkdown.reader";
#[cfg(target_os = "macos")]
const MARKDOWN_TYPE: &str = "net.daringfireball.markdown";

#[cfg(target_os = "macos")]
fn installed_bundle() -> Option<objc2::rc::Retained<NSBundle>> {
    let bundle = NSBundle::mainBundle();
    let has_id = bundle
        .bundleIdentifier()
        .is_some_and(|identifier| *identifier == *NSString::from_str(BUNDLE_ID));
    let path = bundle.bundleURL().path()?.to_string();
    let path = std::path::Path::new(&path);
    let local_app = path.extension().is_some_and(|extension| extension == "app")
        && !path.starts_with("/Volumes")
        && !path
            .components()
            .any(|part| part.as_os_str() == "AppTranslocation");
    (has_id && local_app).then_some(bundle)
}

#[derive(Clone, Copy, PartialEq, Eq, serde::Deserialize, serde::Serialize)]
#[serde(rename_all = "lowercase")]
pub enum ReaderFormat {
    Markdown,
    Json,
    Yaml,
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FormatStatus {
    format: ReaderFormat,
    is_default: bool,
    available: bool,
}

#[cfg(target_os = "macos")]
impl ReaderFormat {
    const ALL: [Self; 3] = [Self::Markdown, Self::Json, Self::Yaml];

    fn identifiers(self) -> Result<Vec<String>, String> {
        let extensions: &[&str] = match self {
            Self::Markdown => &["md", "markdown"],
            Self::Json => &["json"],
            Self::Yaml => &["yaml", "yml"],
        };
        let mut identifiers = Vec::new();
        for extension in extensions {
            let content_type = UTType::typeWithFilenameExtension(&NSString::from_str(extension))
                .filter(|kind| !kind.isDynamic())
                .ok_or_else(|| UNAVAILABLE.to_owned())?;
            let identifier = content_type.identifier().to_string();
            let supported = match self {
                Self::Json => identifier == "public.json",
                Self::Yaml => identifier == "public.yaml",
                Self::Markdown => {
                    identifier == MARKDOWN_TYPE
                        || content_type
                            .preferredFilenameExtension()
                            .is_some_and(|value| {
                                matches!(value.to_string().as_str(), "md" | "markdown")
                            })
                }
            };
            if !supported {
                return Err(UNAVAILABLE.to_owned());
            }
            if !identifiers.contains(&identifier) {
                identifiers.push(identifier);
            }
        }
        Ok(identifiers)
    }
}

#[cfg(target_os = "macos")]
fn current_default(
    workspace: &NSWorkspace,
    identifier: &str,
    app: &objc2_foundation::NSURL,
) -> bool {
    let current = UTType::typeWithIdentifier(&NSString::from_str(identifier))
        .and_then(|kind| workspace.URLForApplicationToOpenContentType(&kind))
        .and_then(|url| url.path());
    current
        .zip(app.path())
        .is_some_and(|(current, installed)| current == installed)
}

#[cfg(target_os = "macos")]
async fn on_main<T: Send + 'static>(
    app: &AppHandle,
    operation: impl FnOnce(mpsc::Sender<T>) + Send + 'static,
) -> Result<T, String> {
    let (send, receive) = mpsc::channel();
    app.run_on_main_thread(move || operation(send))
        .map_err(|_| UNAVAILABLE.to_owned())?;
    tauri::async_runtime::spawn_blocking(move || receive.recv())
        .await
        .map_err(|_| UNAVAILABLE.to_owned())?
        .map_err(|_| UNAVAILABLE.to_owned())
}

#[tauri::command]
pub async fn default_reader_status(app: AppHandle) -> Result<Option<Vec<FormatStatus>>, String> {
    #[cfg(target_os = "macos")]
    return on_main(&app, |send| {
        let result = installed_bundle().map(|bundle| {
            let app_url = bundle.bundleURL();
            let workspace = NSWorkspace::sharedWorkspace();
            ReaderFormat::ALL
                .into_iter()
                .map(|format| {
                    let identifiers = format.identifiers().ok();
                    FormatStatus {
                        format,
                        is_default: identifiers.as_ref().is_some_and(|values| {
                            values
                                .iter()
                                .all(|identifier| current_default(&workspace, identifier, &app_url))
                        }),
                        available: identifiers.is_some(),
                    }
                })
                .collect()
        });
        let _ = send.send(result);
    })
    .await;

    #[cfg(not(target_os = "macos"))]
    {
        let _ = app;
        Ok(None)
    }
}

#[tauri::command]
pub async fn set_default_reader(
    app: AppHandle,
    reader: tauri::State<'_, crate::reader::Reader>,
    formats: Vec<ReaderFormat>,
) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        use std::sync::atomic::Ordering;
        if formats.is_empty() || formats.len() > ReaderFormat::ALL.len() {
            return Err("Elige al menos un formato compatible.".to_owned());
        }
        if reader.dialog_open.swap(true, Ordering::AcqRel) {
            return Err("Hay otra confirmación abierta.".to_owned());
        }
        let result = request_default(&app, formats).await;
        reader.dialog_open.store(false, Ordering::Release);
        result
    }

    #[cfg(not(target_os = "macos"))]
    {
        let _ = (app, reader, formats);
        Err("Configura tus aplicaciones predeterminadas desde el sistema.".to_owned())
    }
}

#[cfg(target_os = "macos")]
async fn request_default(app: &AppHandle, formats: Vec<ReaderFormat>) -> Result<(), String> {
    let identifiers = on_main(app, move |send| {
        let result = ReaderFormat::ALL
            .into_iter()
            .filter(|value| formats.contains(value))
            .try_fold(Vec::new(), |mut result, format| {
                for identifier in format.identifiers()? {
                    if !result.contains(&identifier) {
                        result.push(identifier);
                    }
                }
                Ok::<_, String>(result)
            });
        let _ = send.send(result);
    })
    .await??;

    for identifier in identifiers {
        on_main(app, move |send| {
            let Some((bundle, kind)) = installed_bundle()
                .zip(UTType::typeWithIdentifier(&NSString::from_str(&identifier)))
            else {
                let _ = send.send(Err(UNAVAILABLE.to_owned()));
                return;
            };
            let workspace = NSWorkspace::sharedWorkspace();
            let app_url = bundle.bundleURL();
            if current_default(&workspace, &identifier, &app_url) {
                let _ = send.send(Ok(()));
                return;
            }

            let completed = block2::RcBlock::new(move |error: *mut objc2_foundation::NSError| {
                let result = if error.is_null() {
                    Ok(())
                } else {
                    Err("macOS no confirmó todas las opciones seleccionadas.".to_owned())
                };
                let _ = send.send(result);
            });
            workspace.setDefaultApplicationAtURL_toOpenContentType_completionHandler(
                &app_url,
                &kind,
                Some(&completed),
            );
        })
        .await??;
    }
    Ok(())
}
