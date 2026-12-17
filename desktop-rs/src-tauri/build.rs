fn main() {
    // las órdenes que la web de Onda puede mandar a la app (solo desde su dirección: capabilities/onda.json)
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(tauri_build::AppManifest::new().commands(&[
        "set_activity",
        "set_now_playing",
        "set_mini_cmd",
        "set_close_to_tray",
        "win_minimize",
        "win_toggle_maximize",
        "win_is_maximized",
        "win_close",
        "install_update",
    ])))
    .expect("tauri-build");
}
