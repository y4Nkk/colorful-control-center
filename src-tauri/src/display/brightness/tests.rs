use super::*;
use crate::display::{now_ms, profile, test_fixture::Fixture};
use std::cell::{Cell, RefCell};

#[derive(Clone, Copy)]
enum Behavior {
    Reject { current: u8 },
    Unconfirmed { current: u8 },
}

struct Fake {
    panel: Cell<&'static str>,
    level: Cell<u8>,
    changed_on_prepare: Cell<Option<(u8, u8)>>,
    failures: RefCell<Vec<Behavior>>,
    writes: RefCell<Vec<u8>>,
}

impl Fake {
    fn new() -> Self {
        Self {
            panel: Cell::new("panel"),
            level: Cell::new(60),
            changed_on_prepare: Cell::new(None),
            failures: RefCell::new(Vec::new()),
            writes: RefCell::new(Vec::new()),
        }
    }

    fn fail(&self, behavior: Behavior) {
        self.failures.borrow_mut().push(behavior);
    }
}

impl Io for Fake {
    type Command = u8;
    fn read(&self) -> Result<Snapshot> {
        Ok(Snapshot {
            panel: self.panel.get().into(),
            current: self.level.get(),
            levels: vec![20, 40, 60, 80],
        })
    }

    fn prepare(&self, _: &str, target: u8) -> Result<u8> {
        if let Some((when, level)) = self.changed_on_prepare.get() {
            if when == target {
                self.level.set(level);
            }
        }
        Ok(target)
    }

    fn submit(&self, target: u8, _: Instant) -> Result<Completion> {
        self.writes.borrow_mut().push(target);
        let failure = {
            let mut failures = self.failures.borrow_mut();
            (!failures.is_empty()).then(|| failures.remove(0))
        };
        match failure {
            Some(Behavior::Reject { current }) => {
                self.level.set(current);
                Ok(Completion::Rejected(anyhow!("provider rejected request")))
            }
            Some(Behavior::Unconfirmed { current }) => {
                self.level.set(current);
                bail!("transport failed before completion could be confirmed")
            }
            None => {
                self.level.set(target);
                Ok(Completion::Applied)
            }
        }
    }
}

fn request(target: u8) -> Request {
    Request {
        device: "DISPLAY1".into(),
        panel: "panel".into(),
        expected_current: 60,
        target,
    }
}

fn apply_fake(io: &Fake, target: u8) -> Result<()> {
    transact(io, &request(target), Instant::now() + BUDGET, || Ok(()))
}

#[test]
fn preflight_rejects_wrong_panel_stale_brightness_and_invalid_level() {
    let io = Fake::new();
    io.panel.set("other");
    assert!(apply_fake(&io, 80).is_err());
    io.panel.set("panel");
    io.level.set(40);
    assert!(apply_fake(&io, 80).is_err());
    io.level.set(60);
    assert!(apply_fake(&io, 70).is_err());
    assert!(apply_fake(&io, 60).is_ok());
    assert!(io.writes.borrow().is_empty());
}

#[test]
fn rechecks_brightness_after_preparing_method_parameters() {
    let io = Fake::new();
    io.changed_on_prepare.set(Some((80, 40)));
    assert!(apply_fake(&io, 80).is_err());
    assert_eq!(io.level.get(), 40);
    assert!(io.writes.borrow().is_empty());
}

#[test]
fn commits_supported_level_and_verifies_readback() {
    let io = Fake::new();
    apply_fake(&io, 80).unwrap();
    assert_eq!(io.level.get(), 80);
    assert_eq!(*io.writes.borrow(), [80]);
}

#[test]
fn failed_preparation_and_unconfirmed_output_do_not_trigger_compensation() {
    let io = Fake::new();
    struct FailingPreparation<'a>(&'a Fake);
    impl Io for FailingPreparation<'_> {
        type Command = ();
        fn read(&self) -> Result<Snapshot> {
            self.0.read()
        }
        fn prepare(&self, _: &str, _: u8) -> Result<()> {
            self.0.level.set(40);
            bail!("preparation failed")
        }
        fn submit(&self, _: (), _: Instant) -> Result<Completion> {
            panic!("invalid method was submitted")
        }
    }
    let failed = FailingPreparation(&io);
    assert!(transact(&failed, &request(80), Instant::now() + BUDGET, || Ok(())).is_err());
    assert_eq!(io.level.get(), 40);
    assert!(io.writes.borrow().is_empty());

    io.level.set(60);
    io.fail(Behavior::Unconfirmed { current: 80 });
    assert!(apply_fake(&io, 80).is_err());
    assert_eq!(io.level.get(), 80);
    assert_eq!(*io.writes.borrow(), [80]);
}

#[test]
fn definitive_rejection_preserves_unrelated_brightness() {
    let io = Fake::new();
    io.fail(Behavior::Reject { current: 40 });
    assert!(apply_fake(&io, 80).is_err());
    assert_eq!(io.level.get(), 40);
    assert_eq!(*io.writes.borrow(), [80]);
}

#[test]
fn definitive_partial_output_restores_only_the_current_owned_target() {
    let io = Fake::new();
    io.fail(Behavior::Reject { current: 80 });
    assert!(
        apply_fake(&io, 80)
            .unwrap_err()
            .to_string()
            .contains("已恢复")
    );
    assert_eq!(io.level.get(), 60);
    assert_eq!(*io.writes.borrow(), [80, 60]);

    let io = Fake::new();
    io.fail(Behavior::Reject { current: 80 });
    io.changed_on_prepare.set(Some((60, 40)));
    assert!(apply_fake(&io, 80).is_err());
    assert_eq!(io.level.get(), 40);
    assert_eq!(*io.writes.borrow(), [80]);
}

#[test]
fn failed_restore_is_told_apart_from_every_other_failed_apply() {
    let io = Fake::new();
    io.fail(Behavior::Reject { current: 80 });
    io.fail(Behavior::Reject { current: 80 });
    let error = apply_fake(&io, 80).unwrap_err();
    assert_eq!(apply_failure(&error), RESTORE_FAILED);
    assert!(error.to_string().contains("恢复失败"));
    assert_eq!(io.level.get(), 80);
    assert_eq!(*io.writes.borrow(), [80, 60]);

    let io = Fake::new();
    io.fail(Behavior::Reject { current: 80 });
    let error = apply_fake(&io, 80).unwrap_err();
    assert_eq!(apply_failure(&error), APPLY_FAILED);
    assert!(error.to_string().contains("已恢复"));

    let io = Fake::new();
    io.fail(Behavior::Reject { current: 40 });
    assert_eq!(
        apply_failure(&apply_fake(&io, 80).unwrap_err()),
        APPLY_FAILED
    );

    let io = Fake::new();
    io.fail(Behavior::Unconfirmed { current: 80 });
    assert_eq!(
        apply_failure(&apply_fake(&io, 80).unwrap_err()),
        APPLY_FAILED
    );

    let io = Fake::new();
    io.level.set(40);
    assert_eq!(
        apply_failure(&apply_fake(&io, 80).unwrap_err()),
        APPLY_FAILED
    );
}

#[test]
fn deadline_rejects_output_and_busy_jobs_do_not_queue() {
    let io = Fake::new();
    let command = io.prepare("panel", 80).unwrap();
    assert!(send(&io, command, &io.read().unwrap(), 80, Instant::now()).is_err());
    assert!(io.writes.borrow().is_empty());

    let jobs = Jobs::default();
    let write = jobs.start(Job::Write).unwrap();
    assert!(jobs.start(Job::Write).is_err());
    assert!(jobs.start(Job::Read).is_ok());
    drop(write);
    assert!(jobs.start(Job::Write).is_ok());
}

#[test]
fn display_trials_and_actual_brightness_submission_exclude_each_other() {
    let fixture = Fixture::new();
    fixture.enable();
    let control = &fixture.controller;
    let mode = control.primary().unwrap();
    let mut changed = mode.clone();
    changed.frequency = 144;
    let target = profile::Target {
        displays: vec![changed],
    };
    let review = control.preview_profile(&target, None).unwrap();

    let permit = control.begin_brightness().unwrap();
    assert!(control.brightness_pending().unwrap());
    assert!(!control.trial_pending().unwrap());
    assert!(control.apply(&mode, 144, now_ms()).is_err());
    assert!(control.begin_automatic(&mode, 144, now_ms()).is_err());
    assert!(control.begin_profile(&review, 42, now_ms()).is_err());
    assert!(fixture.io.0.lock().unwrap().writes.is_empty());
    drop(permit);

    assert!(control.begin_profile(&review, 42, now_ms()).unwrap());
    let io = Fake::new();
    assert!(
        transact(&io, &request(80), Instant::now() + BUDGET, || control
            .begin_brightness())
        .is_err()
    );
    assert!(io.writes.borrow().is_empty());
    control.cancel_profile(42).unwrap();
    assert!(control.begin_brightness().is_ok());
}
