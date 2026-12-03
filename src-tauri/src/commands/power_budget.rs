use crate::{
    hal::Hal,
    monitoring,
    power_budget::{
        Controller,
        model::{Preview, Request, View},
    },
    shutdown,
};
use anyhow::Result;
use tauri::{AppHandle, Manager};

async fn run<T: Send + 'static>(
    app: AppHandle,
    wake: bool,
    action: impl FnOnce(&Controller, &Hal) -> Result<T> + Send + 'static,
) -> Result<T, String> {
    shutdown::blocking(move || {
        let result = action(&app.state::<Controller>(), &app.state::<Hal>());
        if wake {
            monitoring::wake(&app);
        }
        result
    })
    .await
    .and_then(|result| result)
    .map_err(|error| format!("{error:#}"))
}

#[tauri::command]
pub(crate) async fn read_power_budget(app: AppHandle) -> Result<View, String> {
    run(app, false, Controller::read).await
}

#[tauri::command]
pub(crate) async fn preview_power_budget(
    app: AppHandle,
    request: Request,
) -> Result<Preview, String> {
    run(app, false, move |budget, hal| budget.preview(hal, request)).await
}

#[tauri::command]
pub(crate) async fn start_power_budget(app: AppHandle, token: u64) -> Result<(), String> {
    run(app, true, move |budget, hal| budget.start(hal, token)).await
}

#[tauri::command]
pub(crate) async fn stop_power_budget(app: AppHandle, session_id: u64) -> Result<(), String> {
    run(app, true, move |budget, hal| budget.stop(hal, session_id)).await
}
