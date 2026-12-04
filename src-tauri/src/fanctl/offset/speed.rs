use crate::hal::oem_dchu::Dchu;
use anyhow::{Context, Result, ensure};
use ccc_core::fan_sensors::{FanReadings, fan_channels};
use std::time::{Duration, Instant};

const SAMPLE_INTERVAL: Duration = Duration::from_millis(500);
const RESPONSE_WINDOW: Duration = Duration::from_secs(60);
const OBSERVATION_SAMPLES: usize =
    (RESPONSE_WINDOW.as_millis() / SAMPLE_INTERVAL.as_millis()) as usize;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) struct Speeds([Option<u32>; 4]);

impl Speeds {
    pub(super) fn read(io: &Dchu) -> Result<Self> {
        let channels = fan_channels(&io.read_fan_info()?).context("无法确认测速的风扇通道")?;
        let data = io.read_package(12).context("读取风扇测速计数失败")?;
        let fans = FanReadings::decode(&data, channels).context("风扇测速数据无效")?;
        Ok(Self(
            [fans.cpu, fans.gpu1, fans.gpu2, fans.sys].map(|fan| fan.rpm.map(|rpm| rpm as u32)),
        ))
    }

    fn comparable(&self, other: &Self) -> Result<()> {
        ensure!(
            self.0.map(|rpm| rpm.is_some()) == other.0.map(|rpm| rpm.is_some()),
            "采样期间风扇通道已变化"
        );
        Ok(())
    }

    pub(super) fn has_running_fan(&self) -> bool {
        self.0.iter().flatten().any(|rpm| *rpm > 0)
    }

    fn reaches(&self, after: &Self, from_pct: u8, to_pct: u8) -> bool {
        self.has_running_fan()
            && self
                .0
                .iter()
                .zip(after.0)
                .all(|(before, now)| match (*before, now) {
                    (Some(before), Some(now)) => {
                        u64::from(now) >= target_rpm(before, from_pct, to_pct)
                    }
                    (None, None) => true,
                    _ => false,
                })
    }

    pub(super) fn baseline(mut read: impl FnMut() -> Result<Self>) -> Result<Self> {
        let first = read()?;
        wait_for_sample(SAMPLE_INTERVAL);
        let second = read()?;
        wait_for_sample(SAMPLE_INTERVAL);
        let third = read()?;
        first.comparable(&second)?;
        first.comparable(&third)?;
        Ok(Self(std::array::from_fn(|i| {
            let mut values = [first.0[i]?, second.0[i]?, third.0[i]?];
            values.sort_unstable();
            Some(values[1])
        })))
    }

    pub(super) fn observe(
        &self,
        from_pct: u8,
        to_pct: u8,
        mut read: impl FnMut() -> Result<Self>,
    ) -> Result<(bool, Self)> {
        let mut last = *self;
        let mut consecutive = 0;
        let start = Instant::now();
        let deadline = start + RESPONSE_WINDOW;
        let mut next = start + SAMPLE_INTERVAL;
        for _ in 0..OBSERVATION_SAMPLES {
            wait_for_sample(next.min(deadline).saturating_duration_since(Instant::now()));
            next = Instant::now() + SAMPLE_INTERVAL;
            last = read()?;
            self.comparable(&last)?;
            consecutive = if self.reaches(&last, from_pct, to_pct) {
                consecutive + 1
            } else {
                0
            };
            if consecutive == 3 {
                return Ok((true, last));
            }
            if Instant::now() >= deadline {
                break;
            }
        }
        Ok((false, last))
    }

    pub(super) fn describe(&self, after: &Self, from_pct: u8, to_pct: u8) -> String {
        ["CPU", "GPU 1", "GPU 2", "系统"]
            .into_iter()
            .zip(self.0.into_iter().zip(after.0))
            .filter_map(|(name, (before, now))| {
                let rpm = before?;
                let now = now?;
                Some(if rpm > 0 {
                    format!(
                        "{name} {rpm} → {now} RPM（目标 {}）",
                        target_rpm(rpm, from_pct, to_pct)
                    )
                } else {
                    format!("{name} 0 → {now} RPM")
                })
            })
            .collect::<Vec<_>>()
            .join("，")
    }
}

fn target_rpm(before: u32, from_pct: u8, to_pct: u8) -> u64 {
    (u64::from(before) * (100 + u64::from(to_pct))).div_ceil(100 + u64::from(from_pct))
}

fn wait_for_sample(duration: Duration) {
    if !cfg!(test) {
        std::thread::sleep(duration);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn pair(cpu: u32, gpu: u32) -> Speeds {
        Speeds([Some(cpu), Some(gpu), None, None])
    }

    #[test]
    fn every_increasing_slider_pair_uses_the_observed_starting_offset() {
        for from in 0u8..100 {
            for to in from + 1..=100 {
                let base_rpm = 4399;
                let target = target_rpm(base_rpm, from, to);
                let required = u64::from(base_rpm) * (100 + u64::from(to));
                let denominator = 100 + u64::from(from);
                assert!((target - 1) * denominator < required && required <= target * denominator);
                let before = pair(base_rpm, base_rpm);
                let target = u32::try_from(target).unwrap();
                assert!(before.reaches(&pair(target, target), from, to));
                assert!(!before.reaches(&pair(target, target - 1), from, to));
            }
        }
    }

    #[test]
    fn a_late_response_still_needs_three_consecutive_samples_on_both_channels() {
        let baseline = pair(4383, 5704);
        for (at, expected_met, expected_reads) in [
            (68, true, 70),
            (OBSERVATION_SAMPLES - 1, false, OBSERVATION_SAMPLES),
        ] {
            let mut reads = 0;
            let (met, _) = baseline
                .observe(20, 40, || {
                    reads += 1;
                    Ok(pair(if reads >= at { 5114 } else { 4383 }, 6867))
                })
                .unwrap();
            assert_eq!((met, reads), (expected_met, expected_reads));
        }
    }

    #[test]
    fn each_running_fan_needs_the_full_relative_target_in_three_successive_samples() {
        let before = pair(4700, 4000);
        assert_eq!(target_rpm(4700, 0, 30), 6110);
        assert_eq!(target_rpm(4000, 20, 30), 4334);
        assert!(!before.reaches(&pair(6110, 5199), 0, 30));
        let mut rounds = [pair(6110, 5200), pair(6110, 5200), pair(4700, 5200)]
            .into_iter()
            .cycle();
        assert!(
            !before
                .observe(0, 30, || Ok(rounds.next().unwrap()))
                .unwrap()
                .0
        );
        assert!(before.observe(0, 30, || Ok(pair(6110, 5200))).unwrap().0);
        assert!(
            before
                .observe(0, 30, || Ok(Speeds([Some(6110), None, None, None])))
                .is_err()
        );
    }

    #[test]
    fn baseline_uses_the_middle_sample_of_each_channel() {
        let mut frames = [pair(1000, 8000), pair(4700, 4000), pair(4800, 4100)].into_iter();
        assert_eq!(
            Speeds::baseline(|| Ok(frames.next().unwrap())).unwrap(),
            pair(4700, 4100)
        );
    }
}
