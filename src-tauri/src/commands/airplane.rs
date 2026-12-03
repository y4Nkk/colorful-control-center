use crate::airplane;
use tauri::Manager;
#[tauri::command]
pub(crate) async fn read_airplane(app: tauri::AppHandle) -> Result<airplane::Profile, String> {
    crate::shutdown::blocking(move || app.state::<airplane::Controller>().read())
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| format!("{e:#}"))
}
#[tauri::command]
pub(crate) async fn apply_airplane(
    app: tauri::AppHandle,
    request: airplane::Request,
) -> Result<(), String> {
    crate::shutdown::blocking(move || app.state::<airplane::Controller>().apply(&request))
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| format!("{e:#}"))
}
