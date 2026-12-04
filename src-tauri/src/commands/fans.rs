//! 风扇控制命令层（薄委托 → fanctl；写入语义与钳位见 fanctl 模块头注释）。

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

use crate::fanctl;
use crate::hal::Hal;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OpResult {
    pub ok: bool,
    pub message: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct FanOffsetRequest {
    expected: fanctl::OffsetSource,
    pct: u32,
    #[serde(deserialize_with = "Option::deserialize")]
    mode_change: Option<fanctl::custom::ModeRequest>,
}

async fn with_fan_lock<T: Send + 'static>(
    app: AppHandle,
    run: impl FnOnce(&Hal, &fanctl::custom::Store) -> T + Send + 'static,
) -> Result<T, String> {
    crate::shutdown::blocking(move || {
        let hal = app.state::<Hal>();
        let _write = hal.begin_write().map_err(|e| e.to_string())?;
        Ok(run(&hal, &app.state::<fanctl::custom::Store>()))
    })
    .await
    .map_err(|e| e.to_string())?
}

fn write_result<T>(operation: &str, result: anyhow::Result<T>) -> OpResult {
    match result {
        Ok(_) => OpResult {
            ok: true,
            message: "已应用".into(),
        },
        Err(error) => {
            let message = format!("{operation}失败，{error:#}");
            log::warn!("[fan] {message}");
            OpResult { ok: false, message }
        }
    }
}

#[tauri::command]
pub(crate) async fn read_fan_profile(app: AppHandle) -> Result<fanctl::custom::View, String> {
    with_fan_lock(app, |hal, store| store.read(hal))
        .await?
        .map_err(|e| format!("{e:#}"))
}

#[tauri::command]
pub(crate) async fn save_custom_fan_curves(
    app: AppHandle,
    expected_revision: String,
    changes: fanctl::custom::Curves,
) -> Result<OpResult, String> {
    with_fan_lock(app, move |hal, store| {
        write_result(
            "保存自定义风扇曲线",
            store.save(hal, &expected_revision, changes),
        )
    })
    .await
}

#[tauri::command]
pub(crate) async fn set_fan_mode(
    app: AppHandle,
    request: fanctl::custom::ModeRequest,
) -> Result<OpResult, String> {
    with_fan_lock(app, move |hal, store| {
        write_result("切换风扇模式", store.select_manual_mode(hal, &request))
    })
    .await
}

#[tauri::command]
pub(crate) async fn set_fan_offset(
    app: AppHandle,
    request: FanOffsetRequest,
) -> Result<fanctl::OffsetResult, String> {
    with_fan_lock(app, move |hal, _| {
        let pct = request.pct;
        let result = fanctl::set_manual_offset(
            hal,
            request.expected,
            pct,
            request.mode_change.as_ref(),
            crate::shutdown::closing,
        )
        .map_err(|e| format!("调整加速偏移失败，{e:#}"));
        match &result {
            Ok(
                fanctl::OffsetResult::Applied { message }
                | fanctl::OffsetResult::Unreached { message, .. },
            ) => log::info!("[fan] 请求偏移 {pct}%：{message}"),
            Err(message) => log::warn!("[fan] {message}"),
        }
        result
    })
    .await?
}

#[cfg(test)]
mod tests {
    use super::FanOffsetRequest;
    use crate::fanctl::custom::ModeRequest;
    use serde_json::json;

    #[test]
    fn fan_mode_requires_its_displayed_source_and_curve_binding() {
        for invalid in [
            json!({ "mode": 6 }),
            json!({ "mode": 0, "expectedRevision": "a" }),
            json!({ "mode": 6, "expectedRevision": "a", "customRevision": "b", "force": true }),
        ] {
            assert!(serde_json::from_value::<ModeRequest>(invalid).is_err());
        }
        for (mode, curve) in [(0, None), (6, Some("curve"))] {
            let request =
                json!({ "mode": mode, "expectedRevision": "source", "customRevision": curve });
            assert!(serde_json::from_value::<ModeRequest>(request).is_ok());
        }
    }

    #[test]
    fn fan_offset_requires_a_target_and_rejects_obsolete_switch_permission() {
        let expected = json!({ "mode": 8, "slot": 2, "offsetPct": 30 });
        let request = serde_json::from_value::<FanOffsetRequest>(
            json!({ "expected": expected, "pct": 50, "modeChange": null }),
        )
        .unwrap();
        assert_eq!(
            (request.expected.mode, request.expected.slot, request.pct),
            (8, Some(2), 50)
        );
        let change = json!({ "mode": 0, "expectedRevision": "seen", "customRevision": null });
        let request = serde_json::from_value::<FanOffsetRequest>(
            json!({ "expected": expected, "pct": 50, "modeChange": change }),
        )
        .unwrap();
        assert_eq!(request.mode_change.unwrap().mode, 0);
        assert!(
            serde_json::from_value::<FanOffsetRequest>(json!({ "expected": expected, "pct": 50 }))
                .is_err()
        );
        assert!(
            serde_json::from_value::<FanOffsetRequest>(
                json!({ "expected": expected, "pct": 50, "modeChange": null, "allowModeChange": true }),
            )
            .is_err()
        );
        assert!(
            serde_json::from_value::<FanOffsetRequest>(json!({ "expected": expected })).is_err()
        );
    }
}
