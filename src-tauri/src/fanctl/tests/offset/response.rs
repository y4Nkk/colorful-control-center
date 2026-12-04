use super::*;
use crate::hal::Hal;

fn zero_quiet() {
    performance_quiet();
    wire(|w| {
        w.offset_raw = 0;
        w.pages[4][7] = 0;
        w.pages[4][76] = 0;
        w.fixed_tach = [Some(459); 2];
    });
}

fn confirm(hal: &Hal, mode: u8) -> fanctl::custom::ModeRequest {
    let profile = fanctl::read_firmware_profile(hal).unwrap();
    fanctl::custom::ModeRequest {
        mode,
        expected_revision: fanctl::custom::mode_revision(hal, &profile, 2).unwrap(),
        custom_revision: None,
    }
}

fn switch(
    hal: &Hal,
    request: &fanctl::custom::ModeRequest,
) -> anyhow::Result<fanctl::OffsetResult> {
    fanctl::set_manual_offset(hal, source(8, Some(2), 0), 30, Some(request), || false)
}

#[test]
fn reopened_controller_uses_fresh_zero_and_requires_all_running_fans_to_reach_thirty() {
    let first = hal();
    performance_quiet();
    {
        let _gate = first.begin_write().unwrap();
        adjust(&first, source(8, Some(2), 20), 0).unwrap();
    }
    let persisted = wire(std::mem::take);
    drop(first);
    let reopened = hal();
    wire(|w| {
        *w = persisted;
        w.fixed_tach[1] = Some(459);
        w.writes.clear();
    });
    let _gate = reopened.begin_write().unwrap();
    let profile = fanctl::read_profile(&reopened).unwrap();
    assert_eq!(
        (
            profile.current_mode,
            profile.offset_slot,
            profile.offset_pct
        ),
        (8, Some(2), Some(0))
    );
    let result = adjust(&reopened, source(8, Some(2), 0), 30).unwrap();
    assert!(matches!(result, fanctl::OffsetResult::Unreached { .. }));
    wire(|w| {
        assert_eq!((w.offset_raw, w.pages[4][7], w.pages[4][76]), (0, 0, 0));
        w.fixed_tach[1] = None;
    });
    let result = adjust(&reopened, source(8, Some(2), 0), 30).unwrap();
    assert!(matches!(result, fanctl::OffsetResult::Applied { .. }));
    wire(|w| assert_eq!((w.offset_raw, w.pages[4][7], w.pages[4][76]), (76, 30, 30)));
}

#[test]
fn approved_mode_is_the_only_candidate_and_full_speed_keeps_the_offset() {
    for (target, bits, offset) in [(0, 0x02, 30), (1, 0x10, 0)] {
        let hal = hal();
        zero_quiet();
        wire(|w| w.mode_tach = Some((bits, [320, 330])));
        let _gate = hal.begin_write().unwrap();
        let result = switch(&hal, &confirm(&hal, target)).unwrap();
        assert!(matches!(result, fanctl::OffsetResult::Applied { .. }));
        wire(|w| {
            assert_eq!(
                (w.fan_mode_bits, w.pages[4][5], w.pages[4][72]),
                (bits, target, 0)
            );
            assert_eq!((w.pages[4][7], w.pages[4][76]), (offset, offset));
            let modes: Vec<_> = w
                .writes
                .iter()
                .filter(|(_, p)| p[3] == 1)
                .map(|(_, p)| p[0])
                .collect();
            assert_eq!(modes, [target]);
        });
    }
}

#[test]
fn automatic_policy_can_report_firmware_silent_during_the_same_offset_measurement() {
    let hal = hal();
    let _gate = hal.begin_write().unwrap();
    let result = fanctl::set_manual_offset(&hal, source(0, None, 0), 30, None, || {
        wire(|w| {
            if w.offset_raw == 76 {
                w.fan_mode_bits = 0x08;
            }
        });
        false
    })
    .unwrap();
    assert!(matches!(result, fanctl::OffsetResult::Applied { .. }));
    wire(|w| {
        assert_eq!(
            (w.fan_mode_bits, w.pages[4][5], w.pages[4][7]),
            (0x08, 0, 30)
        );
        assert_eq!(w.writes, [(121, vec![76, 0, 0, 14])]);
    });
}

#[test]
fn failed_explicit_switch_restores_mode_and_exact_offset_without_changing_other_slots() {
    let hal = hal();
    zero_quiet();
    let original = wire(|w| {
        w.pages[4][77] = 70;
        w.pages[4]
    });
    let _gate = hal.begin_write().unwrap();
    let result = switch(&hal, &confirm(&hal, 0)).unwrap();
    assert!(matches!(result, fanctl::OffsetResult::Unreached { .. }));
    wire(|w| {
        assert_eq!((w.fan_mode_bits, w.offset_raw), (0x40, 0));
        assert_eq!(w.pages[4], original);
        assert!(!w.writes.contains(&(121, vec![1, 0, 0, 1])));
    });
}

#[test]
fn a_failed_mode_slot_save_restores_just_the_attempted_fields_and_runtime_state() {
    let hal = hal();
    zero_quiet();
    let original = wire(|w| {
        w.mode_tach = Some((0x02, [320, 330]));
        w.offset_save_failure = Some(72);
        w.pages[4][77] = 55;
        w.pages[4]
    });
    let _gate = hal.begin_write().unwrap();
    let error = switch(&hal, &confirm(&hal, 0)).unwrap_err();
    assert!(format!("{error:#}").contains("已恢复"));
    wire(|w| {
        assert_eq!((w.fan_mode_bits, w.offset_raw), (0x40, 0));
        assert_eq!(w.pages[4], original);
    });
}

#[test]
fn changes_made_by_an_external_controller_during_tach_sampling_are_preserved() {
    for changed_mode in [false, true] {
        let hal = hal();
        zero_quiet();
        let _gate = hal.begin_write().unwrap();
        let result = fanctl::set_manual_offset(
            &hal,
            source(8, Some(2), 0),
            30,
            Some(&confirm(&hal, 0)),
            || {
                wire(|w| {
                    if w.fan_mode_bits == 0x02 {
                        w.pages[4][72] = 5;
                        if changed_mode {
                            w.fan_mode_bits = 0x10;
                            w.offset_raw = 64;
                        }
                    }
                });
                false
            },
        );
        if changed_mode {
            assert!(result.unwrap_err().to_string().contains("其他操作修改"));
        } else {
            assert!(matches!(
                result.unwrap(),
                fanctl::OffsetResult::Unreached { .. }
            ));
        }
        wire(|w| {
            assert_eq!((w.pages[4][72], w.settings_writes), (5, 0));
            assert_eq!(
                (w.fan_mode_bits, w.offset_raw),
                if changed_mode { (0x10, 64) } else { (0x40, 0) }
            );
        });
    }
}

#[test]
fn stopped_fans_and_stale_mode_confirmation_produce_no_writes() {
    let hal = hal();
    zero_quiet();
    let _gate = hal.begin_write().unwrap();
    let mut request = confirm(&hal, 0);
    request.expected_revision.push('x');
    assert!(
        switch(&hal, &request)
            .unwrap_err()
            .to_string()
            .contains("来源已变化")
    );
    wire(|w| w.fixed_tach = [Some(0); 2]);
    let result = adjust(&hal, source(8, Some(2), 0), 30).unwrap();
    assert!(matches!(
        result,
        fanctl::OffsetResult::Unreached {
            can_try_mode: false,
            ..
        }
    ));
    wire(|w| assert!(w.writes.is_empty() && w.settings_writes == 0));
}

#[test]
fn shutdown_recovers_an_in_flight_trial_and_an_external_owner_keeps_its_change() {
    for external in [false, true] {
        let hal = hal();
        zero_quiet();
        let _gate = hal.begin_write().unwrap();
        let error = fanctl::set_manual_offset(&hal, source(8, Some(2), 0), 30, None, || {
            wire(|w| {
                if w.offset_raw != 76 {
                    return false;
                }
                if external {
                    w.offset_raw = 90;
                }
                !external
            })
        })
        .unwrap_err();
        let message = error.to_string();
        assert!(
            message.contains(if external {
                "其他操作修改"
            } else {
                "已恢复"
            }),
            "{message}"
        );
        wire(|w| {
            assert_eq!(w.offset_raw, if external { 90 } else { 0 });
            assert_eq!(
                (w.pages[4][7], w.pages[4][76], w.settings_writes),
                (0, 0, 0)
            );
        });
    }
}
