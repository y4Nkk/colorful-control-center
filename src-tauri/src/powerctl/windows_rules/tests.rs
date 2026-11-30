use super::*;
use crate::hal::power_plan::PowerAccess;
use crate::powerctl::windows_plan::tests::fixture;

const BALANCED: SchemeId = SchemeId(0x381b4222_f694_41f0_9685_ff5bb260df2e);
const HIGH: SchemeId = SchemeId(0x22222222_2222_2222_2222_222222222222);
const CUSTOM: SchemeId = SchemeId(0x55555555_5555_5555_5555_555555555555);

fn schedule() -> Schedule {
    Schedule {
        plan: CUSTOM,
        weekdays: vec![1, 5],
        start_minute: 1350,
        end_minute: 405,
        battery_at_most: Some(40),
    }
}

#[test]
fn overnight_schedule_belongs_to_its_starting_day_and_requires_real_battery_sample() {
    let schedule = schedule();
    assert!(!schedule.matches(1, 1349, Some(40)));
    assert!(schedule.matches(1, 1350, Some(40)));
    assert!(schedule.matches(6, 404, Some(39)));
    assert!(!schedule.matches(6, 405, Some(40)));
    assert!(!schedule.matches(2, 30, None));
    assert!(!schedule.matches(2, 30, Some(41)));
    assert!(!schedule.matches(3, 30, Some(20)));
}

#[test]
fn schedules_and_events_bind_to_existing_windows_guids() {
    let mut rules = Rules {
        schedule: Some(schedule()),
        ac: Some(HIGH),
        ..Default::default()
    };
    assert!(
        rules
            .check_targets(|id| [CUSTOM, HIGH].contains(&id))
            .is_ok()
    );
    assert!(rules.check_targets(|id| id == HIGH).is_err());
    rules.schedule.as_mut().unwrap().weekdays.push(1);
    assert!(rules.validate().is_err());
}

#[test]
fn source_and_resume_apply_the_same_checked_windows_plan_transaction() {
    let (hal, io) = fixture();
    let dir = tempfile::tempdir().unwrap();
    let controller = Controller::new(
        dir.path().join("rules.json"),
        dir.path().join("profiles.json"),
    );
    let mut record = Record {
        rules: Rules {
            ac: Some(HIGH),
            battery: Some(BALANCED),
            resume: Some(CUSTOM),
            schedule: None,
        },
        ..Default::default()
    };
    save(&controller.path, &Record::default(), &record).unwrap();
    let mut runtime = Runtime::default();
    controller
        .evaluate(&hal, &mut runtime, &mut record, Some(Source::Ac), 0)
        .unwrap();
    assert_eq!(io.active().unwrap(), HIGH.0);
    controller
        .evaluate(&hal, &mut runtime, &mut record, Some(Source::Battery), 0)
        .unwrap();
    assert_eq!(io.active().unwrap(), BALANCED.0);
    controller
        .evaluate(&hal, &mut runtime, &mut record, Some(Source::Battery), 1)
        .unwrap();
    assert_eq!(io.active().unwrap(), CUSTOM.0);
}

#[test]
fn enabling_a_resume_rule_after_a_prior_wake_waits_for_the_next_wake() {
    let (hal, io) = fixture();
    let dir = tempfile::tempdir().unwrap();
    let controller = Controller::new(
        dir.path().join("rules.json"),
        dir.path().join("profiles.json"),
    );
    let mut record = Record::default();
    controller
        .evaluate(
            &hal,
            &mut controller.lock().unwrap(),
            &mut record,
            Some(Source::Ac),
            2,
        )
        .unwrap();
    let view = controller.read(&hal).unwrap();
    controller
        .apply(
            &hal,
            &Request {
                expected_revision: view.revision,
                rules: Rules {
                    resume: Some(CUSTOM),
                    ..Default::default()
                },
            },
        )
        .unwrap();
    record = read(&controller.path).unwrap();
    controller
        .evaluate(
            &hal,
            &mut controller.lock().unwrap(),
            &mut record,
            Some(Source::Ac),
            2,
        )
        .unwrap();
    assert_eq!(io.active().unwrap(), HIGH.0);
    controller
        .evaluate(
            &hal,
            &mut controller.lock().unwrap(),
            &mut record,
            Some(Source::Ac),
            3,
        )
        .unwrap();
    assert_eq!(io.active().unwrap(), CUSTOM.0);
}

#[test]
fn scheduled_plan_restores_its_persisted_original_or_preserves_external_choice() {
    for manually_switched in [false, true] {
        let (hal, io) = fixture();
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("rules.json");
        let controller = Controller::new(path.clone(), dir.path().join("profiles.json"));
        io.activate(HIGH.0).unwrap();
        let mut record = Record::default();
        controller
            .run_schedule(io.as_ref(), &mut record, HIGH, CUSTOM)
            .unwrap();
        assert_eq!(io.active().unwrap(), CUSTOM.0);
        assert_eq!(
            read(&path).unwrap().lease,
            Some(Lease {
                original: HIGH,
                target: CUSTOM,
                pending_from: None,
            })
        );
        if manually_switched {
            io.activate(BALANCED.0).unwrap();
        }
        let reopened = Controller::new(path.clone(), dir.path().join("profiles.json"));
        reopened.release(&hal).unwrap();
        assert_eq!(
            io.active().unwrap(),
            if manually_switched {
                BALANCED.0
            } else {
                HIGH.0
            }
        );
        assert!(read(&path).unwrap().lease.is_none());
    }
}

#[test]
fn denied_schedule_retarget_can_restore_the_prior_scheduled_plan_after_restart() {
    let (hal, io) = fixture();
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("rules.json");
    let controller = Controller::new(path.clone(), dir.path().join("profiles.json"));
    let mut record = Record::default();
    controller
        .run_schedule(io.as_ref(), &mut record, HIGH, CUSTOM)
        .unwrap();
    io.permit_switch(false);
    assert!(
        controller
            .run_schedule(io.as_ref(), &mut record, CUSTOM, BALANCED)
            .is_err()
    );
    assert_eq!(io.active().unwrap(), CUSTOM.0);
    assert_eq!(
        read(&path).unwrap().lease.unwrap().pending_from,
        Some(CUSTOM)
    );
    io.permit_switch(true);
    Controller::new(path.clone(), dir.path().join("profiles.json"))
        .release(&hal)
        .unwrap();
    assert_eq!(io.active().unwrap(), HIGH.0);
    assert!(read(&path).unwrap().lease.is_none());
}
