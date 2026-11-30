use crate::peripheral_battery::{Controller, Snapshot};

#[tauri::command]
pub(crate) async fn read_peripheral_batteries(
    controller: tauri::State<'_, Controller>,
) -> Result<Snapshot, String> {
    controller
        .read()
        .await
        .map_err(|error| format!("{error:#}"))
}
