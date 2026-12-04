use super::*;

#[test]
fn compensation_confirms_original_raw_offset_after_the_last_mode_command() {
    let f = setup();
    {
        let mut d = f.device.0.lock().unwrap();
        d.fan_mode = 1;
        d.pages[4][5] = 1;
        d.offset_raw = 61;
        d.pages[4][7] = 24;
    }
    let _gate = f.hal.begin_write().unwrap();
    let plan = checkpoint(&f.hal, 3).unwrap();
    let failure = plan
        .execute_linked(
            &f.hal,
            &mut || Ok(()),
            &mut |_| {
                let mut d = f.device.0.lock().unwrap();
                d.fan_mode = 2;
                d.offset_raw = 115;
                d.reset_offset_on_fan_command = true;
                bail!("模拟预设联动失败")
            },
            &mut |_| Ok(()),
            &mut || Ok(()),
        )
        .unwrap_err()
        .to_string();
    let d = f.device.0.lock().unwrap();
    assert!(failure.contains("已恢复写入前状态"), "{failure}");
    assert_eq!((d.fan_mode, d.offset_raw, d.pages[4][7]), (1, 61, 24));
}

#[test]
fn external_preset_change_cannot_redirect_writes_to_another_slot() {
    let f = setup();
    {
        let mut d = f.device.0.lock().unwrap();
        d.pages[4][76] = 30;
        d.pages[4][77] = 45;
    }
    let _gate = f.hal.begin_write().unwrap();
    let plan = checkpoint(&f.hal, 3).unwrap();
    let result = plan.execute_linked(
        &f.hal,
        &mut || Ok(()),
        &mut |_| Ok(()),
        &mut |_| {
            f.device.0.lock().unwrap().pages[1][1] = 2;
            Ok(())
        },
        &mut || Ok(()),
    );
    assert!(result.unwrap_err().to_string().contains("电源预设已变化"));
    let d = f.device.0.lock().unwrap();
    assert_eq!(&d.pages[4][76..78], &[30, 45]);
    assert!(!d.events.iter().any(|e| e.starts_with("PAGE4:76:")));
}

#[test]
fn entertainment_reenters_maxq_from_the_oem_initial_mode_record() {
    let f = setup();
    {
        let mut d = f.device.0.lock().unwrap();
        d.pages[4][4] = fanctl::FAN_MODE_MAXQ;
        d.pages[4][73] = fanctl::FAN_MODE_MAXQ;
    }
    let _gate = f.hal.begin_write().unwrap();
    checkpoint(&f.hal, 3).unwrap().execute(&f.hal).unwrap();
    assert_eq!(f.device.0.lock().unwrap().fan_mode, fanctl::FAN_MODE_MAXQ);
}
