use super::*;

#[test]
fn returning_to_custom_replays_only_applied_channels_and_keeps_pending_edits() {
    let f = Fixture::new();
    let factory = install_rpm_tables(&f);
    let dir = tempfile::tempdir().unwrap();
    let store = Store(dir.path().join("draft.json"));
    let _gate = f.hal.begin_write().unwrap();
    let mut points = fanctl::read_profile(&f.hal).unwrap().rpm_fans[0].points;
    let save = |points| {
        let revision = store.read(&f.hal).unwrap().custom.unwrap().revision;
        store
            .save(
                &f.hal,
                &revision,
                Curves::RpmTable {
                    curves: [("cpu".into(), points)].into(),
                },
            )
            .unwrap();
    };
    points[0].rpm_pct = 20;
    save(points);
    store.select_mode(&f.hal, 6).unwrap();
    points[0].rpm_pct = 25;
    save(points);
    powerctl::mode::checkpoint(&f.hal, 2)
        .unwrap()
        .execute(&f.hal)
        .unwrap();
    f.device.0.lock().unwrap().policy_tables.insert(40, factory);
    let back = powerctl::mode::checkpoint(&f.hal, 3).unwrap();
    assert_eq!(back.target.fan.mode(), Some(6));
    back.execute(&f.hal).unwrap();
    let actual = fanctl::read_profile(&f.hal).unwrap();
    assert_eq!(actual.rpm_fans[0].points[0].rpm_pct, 20);
    assert!(store.read(&f.hal).unwrap().custom.unwrap().pending);
    let d = f.device.0.lock().unwrap();
    assert_eq!(d.policy_tables[&40][128..240], factory[128..240]);
}

#[test]
fn unreadable_rpm_table_blocks_custom_but_full_speed_stays_available() {
    let f = Fixture::new();
    install_rpm_tables(&f);
    f.device.0.lock().unwrap().policy_tables.remove(&40);
    let _gate = f.hal.begin_write().unwrap();
    let profile = fanctl::read_profile(&f.hal).unwrap();
    assert!(profile.curve_read_error.is_some());
    assert!(fanctl::set_mode(&f.hal, 6).is_err());
    assert!(f.device.0.lock().unwrap().events.is_empty());
    assert_eq!(fanctl::set_mode(&f.hal, 1).unwrap(), 1);
}

#[test]
fn changed_applied_curve_rejects_previously_reviewed_custom_preset() {
    let f = Fixture::new();
    install_rpm_tables(&f);
    let _gate = f.hal.begin_write().unwrap();
    let mut points = fanctl::read_profile(&f.hal).unwrap().rpm_fans[0].points;
    points[0].rpm_pct = 20;
    fanctl::rpm::apply(&f.hal, &[("cpu".into(), points)].into()).unwrap();
    let plan = powerctl::mode::checkpoint(&f.hal, 3).unwrap();
    points[0].rpm_pct = 25;
    fanctl::rpm::edit(&f.hal, &[("cpu".into(), points)].into()).unwrap();
    f.device.0.lock().unwrap().events.clear();
    assert!(plan.execute(&f.hal).is_err());
    assert!(f.device.0.lock().unwrap().events.is_empty());
}
