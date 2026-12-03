use super::{OffsetFanResponse, hal, wire};
use crate::fanctl::{self, FAN_MODE_AUTO, FAN_MODE_FULL_SPEED, FAN_MODE_NOISELESS, OffsetSource};

fn source(mode: u8, slot: Option<usize>, offset_pct: u8) -> OffsetSource {
    OffsetSource {
        mode,
        slot,
        offset_pct,
    }
}

fn performance_quiet(response: OffsetFanResponse) {
    wire(|w| {
        w.pages[7][20] = 1;
        w.pages[7][21] = 1;
        w.pages[1][1] = 2;
        w.pages[4][5] = FAN_MODE_NOISELESS;
        w.pages[4][7] = 20;
        w.pages[4][72] = FAN_MODE_NOISELESS;
        w.pages[4][76] = 20;
        w.fan_mode_bits = 0x40;
        w.offset_raw = 51;
        w.offset_fan_response = Some(response);
    });
}

#[test]
fn fan_offset_capability_respects_both_layout_and_wmi96() {
    let hal = hal();
    for (layout, flags, expected) in [(0, 0, true), (0, 4, false), (0x10, 0, false)] {
        wire(|w| {
            w.pages[7][11] = flags;
            w.pages[7][20] = layout;
        });
        let profile = crate::fanctl::read_firmware_profile(&hal).unwrap();
        assert_eq!(profile.offset_blocked_reason.is_none(), expected);
    }
    wire(|w| {
        w.pages[7][10] = 0;
        w.pages[7][11] = 0;
        w.pages[7][20] = 0;
    });
    assert!(
        crate::fanctl::read_firmware_profile(&hal)
            .unwrap()
            .offset_blocked_reason
            .unwrap()
            .contains("能力未知")
    );
    wire(|w| assert!(w.writes.is_empty()));
}

#[test]
fn noiseless_fan_offset_only_updates_the_offset_and_its_slot() {
    let hal = hal();
    let mut expected = wire(|w| {
        w.pages[7][20] = 1;
        w.pages[7][21] = 1;
        w.pages[1][1] = 3;
        w.pages[4][5] = FAN_MODE_NOISELESS;
        w.fan_mode_bits = 0x40;
        w.pages[4][7] = 20;
        w.pages[4][9] = 1;
        w.pages[4][73] = FAN_MODE_NOISELESS;
        w.pages[4][77] = 20;
        w.offset_raw = 51;
        w.offset_fan_response = Some(OffsetFanResponse {
            noiseless: true,
            ..Default::default()
        });
        w.pages[4]
    });
    expected[7] = 50;
    expected[77] = 50;

    let _gate = hal.begin_write().unwrap();
    fanctl::set_manual_offset(&hal, source(FAN_MODE_NOISELESS, Some(3), 20), 50, false).unwrap();
    let profile = fanctl::read_profile(&hal).unwrap();
    assert_eq!(
        (profile.current_mode, profile.offset_pct),
        (FAN_MODE_NOISELESS, Some(50))
    );
    wire(|w| {
        assert_eq!(w.writes, [(121, vec![128, 0, 0, 14])]);
        assert_eq!(w.pages[4], expected);
    });
}

#[test]
fn manual_offset_rechecks_mode_capability_and_software_before_any_write() {
    use ccc_core::fan::{CurvePoint, FanCurve};

    let hal = hal();
    let _gate = hal.begin_write().unwrap();
    let expected = wire(|w| {
        w.pages[7][20] = 1;
        w.pages[4][5] = FAN_MODE_NOISELESS;
        w.fan_mode_bits = 0x40;
        w.pages[4]
    });
    assert!(
        fanctl::set_manual_offset(&hal, source(FAN_MODE_AUTO, None, 0), 50, false)
            .unwrap_err()
            .to_string()
            .contains("档位已变化")
    );
    wire(|w| w.fan_mode_bits = 0x10);
    assert!(
        fanctl::set_manual_offset(&hal, source(FAN_MODE_AUTO, None, 0), 50, false)
            .unwrap_err()
            .to_string()
            .contains("仅自动或寂静")
    );
    wire(|w| {
        w.fan_mode_bits = 0x40;
        w.pages[7][11] = 4;
    });
    assert!(
        fanctl::set_manual_offset(&hal, source(FAN_MODE_NOISELESS, None, 0), 50, false)
            .unwrap_err()
            .to_string()
            .contains("机型不支持")
    );
    wire(|w| w.pages[7][11] = 0);
    let curve = FanCurve {
        points: vec![
            CurvePoint {
                temp_c: 50.0,
                duty_pct: 30.0,
            },
            CurvePoint {
                temp_c: 95.0,
                duty_pct: 100.0,
            },
        ],
        hysteresis_c: 2.0,
        ramp_pct_per_s: 20.0,
    };
    fanctl::software::inject_test_session(&hal, [("cpu".into(), curve)].into()).unwrap();
    assert!(
        fanctl::set_manual_offset(&hal, source(FAN_MODE_NOISELESS, None, 0), 50, false)
            .unwrap_err()
            .to_string()
            .contains("软件接管")
    );
    assert!(fanctl::software::read(&hal).unwrap().is_some());
    wire(|w| {
        assert!(w.writes.is_empty());
        assert_eq!(w.pages[4], expected);
    });
}

#[test]
fn entertainment_quiet_uses_the_ec_mode_and_rejects_stale_auto() {
    let hal = hal();
    let _gate = hal.begin_write().unwrap();
    wire(|w| {
        w.pages[7][20] = 1;
        w.pages[1][1] = 3;
        w.pages[4][7] = 20;
        w.offset_raw = 51;
        w.offset_fan_response = Some(OffsetFanResponse {
            noiseless: true,
            ..Default::default()
        });
    });
    let auto = fanctl::read_profile(&hal).unwrap();
    assert_eq!((auto.current_mode, auto.offset_slot), (FAN_MODE_AUTO, None));

    wire(|w| w.pages[4][9] = 1);
    assert_eq!(
        fanctl::read_profile(&hal).unwrap().current_mode,
        FAN_MODE_AUTO
    );
    wire(|w| w.fan_mode_bits = 0x40);
    let quiet = fanctl::read_profile(&hal).unwrap();
    assert_eq!(quiet.current_mode, FAN_MODE_NOISELESS);
    assert!(quiet.offset_blocked_reason.is_none());
    assert_eq!(
        fanctl::checkpoint(&hal, false).unwrap().mode(),
        FAN_MODE_NOISELESS
    );
    let stale = source(auto.current_mode, auto.offset_slot, 20);
    let error = fanctl::set_manual_offset(&hal, stale, 50, false).unwrap_err();
    assert!(error.to_string().contains("档位已变化"));
    wire(|w| assert!(w.writes.is_empty()));

    fanctl::set_manual_offset(&hal, source(FAN_MODE_NOISELESS, None, 20), 50, false).unwrap();
    wire(|w| {
        assert_eq!(w.writes, [(121, vec![128, 0, 0, 14])]);
        assert_eq!((w.pages[4][5], w.pages[4][7], w.pages[4][9]), (0, 50, 1));
    });
    assert_eq!(
        fanctl::read_profile(&hal).unwrap().current_mode,
        FAN_MODE_NOISELESS
    );
}

#[test]
fn stale_offset_slot_is_rejected_even_when_mode_and_offset_match() {
    let hal = hal();
    let _gate = hal.begin_write().unwrap();
    wire(|w| {
        w.pages[7][21] = 1;
        w.pages[1][1] = 2;
        w.pages[4][7] = 20;
        w.pages[4][76..78].copy_from_slice(&[20, 20]);
        w.offset_raw = 51;
    });
    let performance = fanctl::read_profile(&hal).unwrap();
    assert_eq!(performance.offset_slot, Some(2));
    wire(|w| w.pages[1][1] = 3);
    let entertainment = fanctl::read_profile(&hal).unwrap();
    assert_eq!(entertainment.offset_slot, Some(3));
    assert_eq!(performance.current_mode, entertainment.current_mode);
    assert_eq!(performance.offset_pct, entertainment.offset_pct);
    let error =
        fanctl::set_manual_offset(&hal, source(FAN_MODE_AUTO, Some(2), 20), 50, false).unwrap_err();
    assert!(error.to_string().contains("记忆槽已变化"));
    wire(|w| {
        assert!(w.writes.is_empty());
        assert_eq!(w.pages[4][7], 20);
        assert_eq!(&w.pages[4][76..78], &[20, 20]);
    });
    fanctl::set_manual_offset(&hal, source(FAN_MODE_AUTO, Some(3), 20), 50, false).unwrap();
    wire(|w| assert_eq!(&w.pages[4][76..78], &[20, 50]));
}

#[test]
fn partial_slot_save_failure_reissues_the_previous_offset() {
    let hal = hal();
    let _gate = hal.begin_write().unwrap();
    wire(|w| {
        w.pages[7][20] = 1;
        w.pages[7][21] = 1;
        w.pages[1][1] = 2;
        w.pages[4][5] = FAN_MODE_NOISELESS;
        w.fan_mode_bits = 0x40;
        w.offset_raw = 77;
        w.pages[4][7] = 20;
        w.pages[4][76] = 20;
        w.offset_fan_response = Some(OffsetFanResponse {
            noiseless: true,
            ..Default::default()
        });
    });
    fanctl::set_manual_offset(&hal, source(FAN_MODE_NOISELESS, Some(2), 30), 40, false).unwrap();
    wire(|w| {
        w.writes.clear();
        w.offset_save_failure = Some(76);
    });
    let error = fanctl::set_manual_offset(&hal, source(FAN_MODE_NOISELESS, Some(2), 40), 50, false)
        .unwrap_err();
    assert!(error.to_string().contains("已恢复"));
    wire(|w| {
        assert_eq!((w.pages[4][5], w.pages[4][7], w.pages[4][76]), (8, 40, 40));
        assert_eq!(
            w.writes,
            [(121, vec![128, 0, 0, 14]), (121, vec![102, 0, 0, 14])]
        );
    });
}

#[test]
fn offset_compensation_failure_is_reported_alongside_the_save_error() {
    let hal = hal();
    let _gate = hal.begin_write().unwrap();
    wire(|w| {
        w.pages[4][7] = 20;
        w.offset_raw = 77;
        w.offset_save_failure = Some(7);
        w.offset_command_failure = Some(77);
    });
    let error =
        fanctl::set_manual_offset(&hal, source(FAN_MODE_AUTO, None, 30), 50, false).unwrap_err();
    let message = error.to_string();
    assert!(message.contains("offset=7"), "{message}");
    assert!(
        message.contains("即时偏移") && message.contains("恢复失败"),
        "{message}"
    );
    wire(|w| assert_eq!(w.pages[4][7], 20));
}

#[test]
fn entertainment_turbo_restores_auto_without_erasing_quiet_preference() {
    use std::sync::atomic::Ordering;

    let hal = hal();
    let _gate = hal.begin_write().unwrap();
    wire(|w| {
        w.pages[7][10] |= 4;
        w.pages[7][20] = 1;
        w.pages[1][1] = 3;
        w.pages[4][7..10].copy_from_slice(&[20, 1, 1]);
        w.offset_raw = 51;
    });
    hal.with_dchu(|d| {
        d.test_entertainment_options.store(true, Ordering::Relaxed);
        d.acknowledged_mode.store(0x43, Ordering::Relaxed);
        Ok(())
    })
    .unwrap();
    assert_eq!(
        fanctl::read_profile(&hal).unwrap().current_mode,
        FAN_MODE_AUTO
    );
    let before = fanctl::checkpoint(&hal, false).unwrap();
    assert_eq!(before.mode(), FAN_MODE_AUTO);
    fanctl::set_manual_offset(&hal, source(FAN_MODE_AUTO, None, 20), 50, false).unwrap();
    wire(|w| w.writes.clear());
    fanctl::restore_checkpoint(&hal, &before).unwrap();
    wire(|w| {
        assert_eq!(w.writes, [(121, vec![51, 0, 0, 14])]);
        assert_eq!(&w.pages[4][7..10], &[20, 1, 1]);
    });
}

#[test]
fn offset_source_requires_a_slot_and_the_observed_offset() {
    let shared =
        serde_json::from_str::<OffsetSource>(r#"{"mode":0,"slot":null,"offsetPct":20}"#).unwrap();
    assert_eq!(
        (shared.mode, shared.slot, shared.offset_pct),
        (FAN_MODE_AUTO, None, 20)
    );
    for obsolete in [
        r#"{"mode":0,"offsetPct":20}"#,
        r#"{"mode":0,"slot":null}"#,
        r#"{"expectedMode":0,"slot":null,"offsetPct":20}"#,
    ] {
        assert!(serde_json::from_str::<OffsetSource>(obsolete).is_err());
    }
}

#[test]
fn quiet_increase_rejects_a_stale_offset_before_touching_firmware() {
    let hal = hal();
    performance_quiet(OffsetFanResponse::default());
    let _gate = hal.begin_write().unwrap();
    let error = fanctl::set_manual_offset(&hal, source(FAN_MODE_NOISELESS, Some(2), 10), 50, true)
        .unwrap_err();
    assert!(error.to_string().contains("偏移已变化"));
    wire(|w| assert!(w.writes.is_empty()));
}

#[test]
fn quiet_cap_rolls_back_without_permission_to_change_mode() {
    let hal = hal();
    performance_quiet(OffsetFanResponse {
        automatic: true,
        full_speed: true,
        ..Default::default()
    });
    let _gate = hal.begin_write().unwrap();
    let error =
        fanctl::set_manual_offset(&hal, source(FAN_MODE_NOISELESS, Some(2), 20), 100, false)
            .unwrap_err();
    assert!(error.to_string().contains("寂静模式下未确认风扇提速"));
    wire(|w| {
        assert_eq!(
            w.writes,
            [(121, vec![255, 0, 0, 14]), (121, vec![51, 0, 0, 14])]
        );
        assert_eq!(
            (w.fan_mode_bits, w.offset_raw, w.pages[4][7], w.pages[4][76]),
            (0x40, 51, 20, 20)
        );
    });
    fanctl::set_manual_offset(&hal, source(FAN_MODE_NOISELESS, Some(2), 20), 10, false).unwrap();
    wire(|w| assert_eq!((w.fan_mode_bits, w.pages[4][7]), (0x40, 10)));
}

#[test]
fn confirmed_automatic_handoff_saves_only_after_a_speed_increase() {
    let hal = hal();
    performance_quiet(OffsetFanResponse {
        automatic: true,
        full_speed: true,
        ..Default::default()
    });
    let _gate = hal.begin_write().unwrap();
    fanctl::set_manual_offset(&hal, source(FAN_MODE_NOISELESS, Some(2), 20), 50, true).unwrap();
    wire(|w| {
        assert_eq!(
            w.writes,
            [
                (121, vec![128, 0, 0, 14]),
                (121, vec![0, 0, 0, 1]),
                (121, vec![128, 0, 0, 14])
            ]
        );
        assert_eq!((w.fan_mode_bits, w.pages[1][1]), (0x02, 2));
        assert_eq!(
            (w.pages[4][5], w.pages[4][7], w.pages[4][72], w.pages[4][76]),
            (0, 50, 0, 50)
        );
    });
}

#[test]
fn save_failure_after_automatic_handoff_restores_quiet_and_its_offset_slot() {
    let hal = hal();
    performance_quiet(OffsetFanResponse {
        automatic: true,
        ..Default::default()
    });
    wire(|w| w.offset_save_failure = Some(76));
    let _gate = hal.begin_write().unwrap();
    let error = fanctl::set_manual_offset(&hal, source(FAN_MODE_NOISELESS, Some(2), 20), 50, true)
        .unwrap_err();
    assert!(error.to_string().contains("已恢复写入前状态"));
    wire(|w| {
        assert_eq!((w.fan_mode_bits, w.offset_raw), (0x40, 51));
        assert_eq!(
            (w.pages[4][5], w.pages[4][7], w.pages[4][72], w.pages[4][76]),
            (8, 20, 8, 20)
        );
    });
}

#[test]
fn confirmed_full_speed_is_used_when_quiet_and_automatic_cannot_accelerate() {
    let hal = hal();
    performance_quiet(OffsetFanResponse {
        full_speed: true,
        ..Default::default()
    });
    let _gate = hal.begin_write().unwrap();
    fanctl::set_manual_offset(&hal, source(FAN_MODE_NOISELESS, Some(2), 20), 50, true).unwrap();
    wire(|w| {
        let modes: Vec<_> = w
            .writes
            .iter()
            .filter(|(_, payload)| payload[3] == 1)
            .map(|(_, payload)| payload[0])
            .collect();
        assert_eq!(modes, [FAN_MODE_AUTO, FAN_MODE_FULL_SPEED]);
        assert_eq!(
            (
                w.fan_mode_bits,
                w.pages[4][5],
                w.pages[4][72],
                w.pages[4][76]
            ),
            (0x10, 1, 0, 50)
        );
    });
}

#[test]
fn increasing_only_firmware_duty_with_stalled_tachometers_restores_quiet_state() {
    let hal = hal();
    performance_quiet(OffsetFanResponse {
        noiseless: true,
        automatic: true,
        full_speed: true,
        stalled: true,
    });
    let _gate = hal.begin_write().unwrap();
    let error = fanctl::set_manual_offset(&hal, source(FAN_MODE_NOISELESS, Some(2), 20), 50, true)
        .unwrap_err();
    assert!(error.to_string().contains("均未确认风扇提速"));
    wire(|w| {
        assert_eq!((w.fan_mode_bits, w.offset_raw), (0x40, 51));
        assert_eq!(
            (w.pages[4][5], w.pages[4][7], w.pages[4][72], w.pages[4][76]),
            (8, 20, 8, 20)
        );
    });
}
