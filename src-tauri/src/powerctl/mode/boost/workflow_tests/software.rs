use super::*;

struct Cleanup<'a>(&'a Hal);
impl Drop for Cleanup<'_> {
    fn drop(&mut self) {
        let _ = fanctl::software::stop_safely(self.0);
    }
}

#[test]
#[ignore = "需要 control-sim 的独立 watchdog-fixture 并设置 CCC_TEST_FAN_WATCHDOG"]
fn independent_dtt_releases_and_restores_the_registered_software_curve_on_success_and_failure() {
    let mut f = setup();
    f.hal.suspend_gpu(true).unwrap();
    let executable = std::path::PathBuf::from(
        std::env::var_os("CCC_TEST_FAN_WATCHDOG").expect("未注入隔离风扇监护"),
    );
    let expected = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../tools/control-sim/target/debug/watchdog-fixture.exe")
        .canonicalize()
        .unwrap();
    assert_eq!(executable.canonicalize().unwrap(), expected);
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path().to_owned();
    f.hal.test_fan_guard = Some(std::sync::Arc::new(move || {
        let mut command = std::process::Command::new(&executable);
        command.arg(&root).arg("disarm");
        crate::watchdog::Watchdog::spawn(command)
    }));
    let _cleanup = Cleanup(&f.hal);
    let _gate = f.hal.begin_write().unwrap();
    let curves = serde_json::from_value(serde_json::json!({"cpu":{
        "points":[{"tempC":40,"dutyPct":30},{"tempC":95,"dutyPct":100}],
        "hysteresisC":3,"rampPctPerS":10
    }}))
    .unwrap();
    fanctl::software::apply(&f.hal, &curves).unwrap();
    f.device.0.lock().unwrap().events.clear();
    let mut dtt = request(&f, false, true);
    dtt.values.turbo_fan = None;
    apply(&f.hal, &dtt).unwrap();
    assert_eq!(
        fanctl::software::read(&f.hal).unwrap().as_ref(),
        Some(&curves)
    );
    assert!(f.hal.fan_guard_armed().unwrap());
    {
        let mut state = f.device.0.lock().unwrap();
        let release = state
            .events
            .iter()
            .position(|event| event == "DCHU:105")
            .unwrap();
        let command = state
            .events
            .iter()
            .position(|event| event == "MODE:130")
            .unwrap();
        assert!(release < command);
        state.fail_option_save = Some((1, 32));
    }
    let mut off = request(&f, false, false);
    off.values.turbo_fan = None;
    let error = apply(&f.hal, &off).unwrap_err().to_string();
    assert!(error.contains("已恢复写入前状态"), "{error}");
    assert!(read(&f.hal).unwrap().dtt_active);
    assert_eq!(
        fanctl::software::read(&f.hal).unwrap().as_ref(),
        Some(&curves)
    );
    assert!(f.hal.fan_guard_armed().unwrap());
}
