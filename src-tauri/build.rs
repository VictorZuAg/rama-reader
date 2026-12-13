fn main() {
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&[
            "snapshot",
            "choose_file",
            "navigate",
            "go_back",
            "reload",
            "default_reader_status",
            "set_default_reader",
        ]),
    ))
    .expect("Tauri build configuration");
}
