use super::{
    test_fixture::{self, EnvironmentFixture},
    *,
};
use crate::gpuctl::GpuController;
use std::sync::atomic::Ordering;

#[test]
fn retained_scope_restores_later_failure_without_reauthorization() {
    let environment = EnvironmentFixture::new();
    let controller = Controller::with_environment(environment.clone());
    let before = environment.io.device();
    let hal = test_fixture::hal();
    let clocks = GpuController::new();
    let mut scope = controller.scope().unwrap();
    let request = {
        let _gate = hal.begin_write().unwrap();
        scope
            .preview(&hal, &before, Target::requested(false))
            .unwrap()
            .unwrap()
    };
    scope.prepare(std::slice::from_ref(&request)).unwrap();
    {
        let _gate = hal.begin_write().unwrap();
        scope.execute(&hal, &clocks, &request).unwrap();
        assert!(hal.gpu_suspended());
        scope.rollback(&hal, &clocks).unwrap();
        assert!(!hal.gpu_suspended());
    }
    scope.finish().unwrap();
    assert_eq!(environment.io.device(), before);
    assert_eq!(environment.authorizations.load(Ordering::SeqCst), 1);
}
#[test]
fn isolated_default_controller_refuses_native_environment() {
    let controller = Controller::default();
    assert!(
        controller
            .read_runtime(&test_fixture::hal(), &GpuController::new())
            .unwrap_err()
            .to_string()
            .contains("禁止访问真实设备")
    );
}

#[test]
fn replay_request_replays_firmware_when_readable_flags_already_match() {
    let environment = EnvironmentFixture::new();
    let controller = Controller::with_environment(environment.clone());
    let before = environment.io.device();
    environment.io.0.lock().unwrap().firmware = false;
    let hal = test_fixture::hal();
    let clocks = GpuController::new();
    let mut scope = controller.scope().unwrap();
    let request = request::Request {
        expected: before.clone(),
        target: before.target(),
        restore: true,
    };
    scope.prepare(std::slice::from_ref(&request)).unwrap();
    {
        let _gate = hal.begin_write().unwrap();
        scope.execute(&hal, &clocks, &request).unwrap();
    }
    scope.finish().unwrap();
    assert!(environment.io.0.lock().unwrap().firmware);
    assert_eq!(environment.authorizations.load(Ordering::SeqCst), 1);
}
