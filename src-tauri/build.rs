fn main() {
    // Listing the commands makes each one need a permission (allow-<command>),
    // so capabilities/ decides which window may call what. Without this list,
    // every window could call every command.
    let commands = tauri_build::AppManifest::new().commands(&[
        "overlay_ready",
        "overlay_done",
        "settings_get",
        "settings_update",
        "settings_set_options",
        "settings_reset_options",
        "settings_set_paused",
        "settings_set_autostart",
        "settings_blink_now",
        "settings_break_now",
        "settings_view_camera",
        "settings_camera_picture",
        "settings_save_blink_test",
        "settings_close",
    ]);
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(commands)).expect("tauri build script failed");
}
