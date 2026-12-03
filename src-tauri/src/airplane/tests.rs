use super::*;
use std::cell::{Cell, RefCell};

#[derive(Default)]
struct Fake {
    current: Cell<bool>,
    writes: RefCell<Vec<bool>>,
    failure: Cell<Option<bool>>,
    observation_failure: Cell<bool>,
}

impl Io for Fake {
    fn current(&self) -> Result<bool> {
        Ok(self.current.get())
    }

    fn set(&self, enabled: bool) -> Result<()> {
        self.writes.borrow_mut().push(enabled);
        if let Some(changed) = self.failure.take() {
            if changed {
                self.current.set(enabled);
            }
            bail!("injected system failure");
        }
        self.current.set(enabled);
        Ok(())
    }

    fn observed(&self, enabled: bool, permit: &mut dyn FnMut() -> Result<()>) -> Result<()> {
        permit()?;
        if self.observation_failure.replace(false) || self.current.get() != enabled {
            bail!("not observed");
        }
        Ok(())
    }
}

#[test]
fn profile_uses_only_windows_state_and_reports_read_errors() {
    let off = profile(Ok(false)).unwrap();
    let on = profile(Ok(true)).unwrap();
    assert!(!off.current.unwrap().enabled);
    assert!(on.current.unwrap().enabled);
    assert_ne!(off.revision, on.revision);

    let unavailable = profile(Err(anyhow!("Windows service unavailable"))).unwrap();
    assert!(unavailable.current.is_none());
    assert!(unavailable.revision.is_none());
    assert_eq!(
        unavailable.error.as_deref(),
        Some("Windows service unavailable")
    );
}

#[test]
fn one_system_request_per_change_and_no_op_skips_write() {
    let io = Fake::default();
    transaction::apply(&io, false, true, || Ok(())).unwrap();
    transaction::apply(&io, true, true, || Ok(())).unwrap();
    transaction::apply(&io, true, false, || Ok(())).unwrap();
    assert_eq!(*io.writes.borrow(), [true, false]);
}

#[test]
fn rejected_request_preserves_the_state_without_retrying() {
    let io = Fake::default();
    io.failure.set(Some(false));
    let error = transaction::apply(&io, false, true, || Ok(())).unwrap_err();
    assert_eq!(error.to_string(), "injected system failure");
    assert!(!io.current.get());
    assert_eq!(*io.writes.borrow(), [true]);
}

#[test]
fn partial_failure_restores_the_previous_windows_state() {
    let io = Fake::default();
    io.failure.set(Some(true));
    let error = transaction::apply(&io, false, true, || Ok(())).unwrap_err();
    assert!(error.to_string().contains("injected system failure"));
    assert!(!io.current.get());
    assert_eq!(*io.writes.borrow(), [true, false]);
}

#[test]
fn missing_readback_restores_the_previous_windows_state() {
    let io = Fake::default();
    io.observation_failure.set(true);
    let error = transaction::apply(&io, false, true, || Ok(())).unwrap_err();
    assert!(error.to_string().contains("not observed"));
    assert!(!io.current.get());
    assert_eq!(*io.writes.borrow(), [true, false]);
}

#[test]
fn cancellation_and_stale_state_before_output_never_write() {
    let io = Fake::default();
    assert!(transaction::apply(&io, false, true, || bail!("cancelled")).is_err());
    assert!(transaction::apply(&io, true, false, || Ok(())).is_err());
    assert!(io.writes.borrow().is_empty());
}

#[test]
fn cancellation_during_readback_restores_the_previous_windows_state() {
    let io = Fake::default();
    let mut calls = 0;
    assert!(
        transaction::apply(&io, false, true, || {
            calls += 1;
            if calls == 3 {
                bail!("cancelled");
            }
            Ok(())
        })
        .is_err()
    );
    assert!(!io.current.get());
    assert_eq!(*io.writes.borrow(), [true, false]);
}
