use super::super::{Sample, Stage};
use super::fixture::{Rig, Write, average, limits};
use std::time::Duration;

#[test]
fn feedback_averages_sustained_load_obeys_floor_and_recovers_with_dwell() {
    let mut rig = Rig::new();
    rig.start(average(40.0, 45.0));
    rig.measured(1, 145.0);
    rig.measured(4, 90.0);
    assert_eq!(rig.engine.status().average_w, Some(101.0));
    assert_eq!(rig.device.cpu().limits, limits(40.0, 45.0));
    rig.measured(5, 130.0);
    assert_eq!(rig.device.cpu().limits, limits(35.0, 40.0));
    rig.measured(5, 130.0);
    assert_eq!(rig.device.cpu().limits, limits(35.0, 35.0));
    rig.measured(5, 130.0);
    assert_eq!(rig.engine.status().stage, Stage::Unreachable);
    rig.measured(5, 91.0);
    assert_eq!(rig.device.cpu().limits, limits(35.0, 35.0));
    rig.measured(5, 98.0);
    rig.measured(5, 91.0);
    assert_eq!(rig.device.cpu().limits, limits(35.0, 35.0));
    rig.measured(5, 91.0);
    assert_eq!(rig.device.cpu().limits, limits(37.0, 37.0));
    assert_eq!(rig.engine.status().stage, Stage::Running);
    rig.measured(60, 50.0);
    assert_eq!(rig.device.cpu().limits, limits(40.0, 45.0));
    let count = rig.device.writes.len();
    rig.measured(15, 90.0);
    assert_eq!(rig.device.writes.len(), count);
}

#[test]
fn missing_corrupt_and_interrupted_samples_never_drive_blind_adjustments() {
    for bad in [
        Sample::AccessDenied,
        Sample::Measured { watts: f64::NAN },
        Sample::Measured { watts: 0.0 },
        Sample::Measured {
            watts: f64::INFINITY,
        },
    ] {
        let mut rig = Rig::new();
        rig.start(average(45.0, 70.0));
        rig.ticks(1, bad);
        assert_eq!(rig.engine.status().stage, Stage::Idle);
        assert_eq!(
            rig.device.writes,
            [Write::Cpu(limits(45.0, 70.0)), Write::CpuRestore]
        );
    }
    let mut rig = Rig::new();
    rig.start(average(45.0, 70.0));
    rig.measured(4, 140.0);
    rig.ticks(1, Sample::Sampling);
    rig.measured(4, 140.0);
    assert_eq!(rig.device.writes.len(), 1);
    rig.ticks(3, Sample::Unavailable);
    assert_eq!(rig.engine.status().stage, Stage::Idle);
    assert_eq!(rig.device.cpu().limits, limits(60.0, 95.0));
    rig.device.sample = Sample::Measured { watts: 130.0 };
    rig.start(average(45.0, 70.0));
    rig.engine
        .tick_at(&mut rig.device, rig.clock + Duration::from_secs(6));
    assert_eq!(rig.engine.status().stage, Stage::Idle);
}

#[test]
fn fractional_rapl_ceilings_never_exceed_the_requested_watts() {
    let mut rig = Rig::new();
    rig.start(average(45.09, 70.09));
    assert_eq!(rig.device.cpu().limits, limits(45.0, 70.0));
    rig.measured(5, 130.0);
    rig.measured(60, 70.0);
    assert_eq!(rig.device.cpu().limits, limits(45.0, 70.0));
}

#[test]
fn average_start_rechecks_sample_validity_and_accepts_natural_variation() {
    let mut rig = Rig::new();
    let target = average(45.0, 70.0);
    let preview = rig.engine.preview(&mut rig.device, target.clone()).unwrap();
    rig.device.sample = Sample::AccessDenied;
    assert!(rig.engine.start(&mut rig.device, preview.token).is_err());
    assert!(rig.device.writes.is_empty() && !rig.path.exists());
    rig.device.sample = Sample::Measured { watts: 70.0 };
    let preview = rig.engine.preview(&mut rig.device, target).unwrap();
    rig.device.sample = Sample::Measured { watts: 145.0 };
    rig.engine.start(&mut rig.device, preview.token).unwrap();
    rig.engine.interrupt(&mut rig.device, "系统进入休眠");
    assert_eq!(rig.engine.status().stage, Stage::Idle);
    assert!(rig.engine.status().detail.unwrap().contains("系统进入休眠"));
    assert_eq!(rig.device.cpu().limits, limits(60.0, 95.0));
    assert_eq!(rig.device.resets, 1);
}

#[test]
fn unequal_sampling_intervals_contribute_energy_proportional_to_their_duration() {
    let mut rig = Rig::new();
    rig.start(average(45.0, 70.0));
    for (seconds, watts) in [(3, 120.0), (2, 80.0)] {
        rig.clock += Duration::from_secs(seconds);
        rig.device.sample = Sample::Measured { watts };
        rig.engine.tick_at(&mut rig.device, rig.clock);
    }
    assert_eq!(rig.engine.status().average_w, Some(104.0));
    assert_eq!(rig.device.cpu().limits, limits(43.0, 68.0));
}
