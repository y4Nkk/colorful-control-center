use super::*;

#[test]
fn zone_restore_keeps_current_sleep_perkey_and_peripheral_values() {
    let io = io(preset());
    let mut baseline = None;
    assert!(
        LightingController::default()
            .apply_io(&io, &mut baseline, &rgb(Effect::Solid), Some(2))
            .ok
    );
    let changes = [
        (33, 1),
        (34, 2),
        (36, 1),
        (37, 1),
        (41, 1),
        (96, 0),
        (100, 0),
        (101, 99),
        (104, 1),
        (105, 87),
    ];
    for (at, value) in changes {
        io.page.lock().unwrap()[at] = value;
    }
    io.words.lock().unwrap().clear();
    assert!(transaction::restore_initial(&io, &baseline).ok);
    for (at, value) in changes {
        assert_eq!(io.page.lock().unwrap()[at], value);
    }
    assert_eq!(*words(&io).last().unwrap(), 0xE0051007);
}

#[test]
fn shared_bit15_uses_light_bar_status_when_that_device_is_declared() {
    let mut page = preset();
    page[96] = 1;
    page[104] = 0;
    let block =
        SavedBlock::from_bytes(page[BLOCK_OFFSET..BLOCK_OFFSET + BLOCK_LEN].to_vec()).unwrap();
    let zones = block.snapshot().zones;
    assert_eq!(
        encode_onoff_mask(&block, &zones, true, false).unwrap() & (1 << 15),
        1 << 15
    );
    assert_eq!(
        encode_onoff_mask(&block, &zones, true, true).unwrap() & (1 << 15),
        0
    );
}

#[test]
fn keyboard_off_and_restore_keep_the_current_ordinary_light_bar_switch() {
    let mut page = preset();
    page[104..108].copy_from_slice(&[1, 70, 80, 90]);
    let io = io(page);
    io.light_bar.set(true);
    let mut request = rgb(Effect::Solid);
    let LightingRequest::ZoneRgb { brightness, .. } = &mut request else {
        unreachable!()
    };
    *brightness = 0;
    let mut baseline = None;
    assert!(
        LightingController::default()
            .apply_io(&io, &mut baseline, &request, Some(22))
            .ok
    );
    assert_eq!(*words(&io).last().unwrap(), 0xE0008007);
    assert_eq!(&io.page.lock().unwrap()[104..108], [1, 70, 80, 90]);

    io.page.lock().unwrap()[104..108].copy_from_slice(&[0, 10, 20, 30]);
    assert!(transaction::restore_initial(&io, &baseline).ok);
    assert_eq!(*words(&io).last().unwrap() & (1 << 15), 0);
    assert_eq!(&io.page.lock().unwrap()[104..108], [0, 10, 20, 30]);
}

#[test]
fn rgb_target_needing_an_unknown_ordinary_light_bar_switch_never_writes() {
    let mut page = preset();
    page[104] = 255;
    let io = io(page);
    io.light_bar.set(true);
    let mut baseline = None;
    let result =
        LightingController::default().apply_io(&io, &mut baseline, &rgb(Effect::Solid), Some(22));
    assert!(!result.ok && result.message.contains("普通灯条保存开关未知"));
    assert!(baseline.is_none());
    assert!(words(&io).is_empty());
    assert_eq!(io.saved_writes.get(), 0);
}

#[test]
fn changed_peripheral_capability_rejects_both_raw_and_saved_initial_restore() {
    let io = io(preset());
    let mut baseline = None;
    assert!(
        LightingController::default()
            .apply_io(&io, &mut baseline, &rgb(Effect::Solid), Some(2))
            .ok
    );
    io.words.lock().unwrap().clear();
    let saved_writes = io.saved_writes.get();
    io.light_bar.set(true);
    assert!(!transaction::restore_initial(&io, &baseline).ok);
    assert!(words(&io).is_empty());
    assert_eq!(io.saved_writes.get(), saved_writes);
}
