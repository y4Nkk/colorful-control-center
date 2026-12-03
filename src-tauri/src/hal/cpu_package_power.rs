mod emi;

use anyhow::Result;
use serde::Serialize;
use std::time::{Duration, Instant};

const RETRY_DELAY: Duration = Duration::from_secs(5);
const MAX_SAMPLE_INTERVAL: Duration = Duration::from_secs(3);

#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub(crate) enum Reading {
    Measured {
        watts: f64,
    },
    Sampling,
    NotReported,
    ReadFailed,
    #[default]
    Unavailable,
}

trait Counter: Send {
    fn read(&mut self) -> Result<Option<f64>>;
}

#[cfg(not(test))]
impl Counter for emi::Meter {
    fn read(&mut self) -> Result<Option<f64>> {
        emi::Meter::read(self)
    }
}

#[derive(Default)]
enum State {
    #[default]
    Closed,
    Open(Box<dyn Counter>),
    Retry {
        at: Instant,
        last: Reading,
    },
}

#[derive(Default)]
pub(super) struct Sampler {
    state: State,
}

impl Sampler {
    pub(super) fn stop(&mut self) {
        self.state = State::Closed;
    }

    pub(super) fn sample(&mut self, now: Instant) -> Reading {
        self.sample_from(now, || {
            #[cfg(not(test))]
            return Ok(emi::Meter::discover()?.map(|meter| Box::new(meter) as Box<dyn Counter>));
            #[cfg(test)]
            Ok(None)
        })
    }

    fn sample_from(
        &mut self,
        now: Instant,
        discover: impl FnOnce() -> Result<Option<Box<dyn Counter>>>,
    ) -> Reading {
        let result = match &mut self.state {
            State::Open(counter) => counter.read().map(|value| {
                value.map_or(Reading::Unavailable, |watts| Reading::Measured { watts })
            }),
            State::Retry { at, last } if now < *at => return *last,
            _ => discover().map(|counter| {
                let Some(counter) = counter else {
                    return Reading::NotReported;
                };
                self.state = State::Open(counter);
                Reading::Sampling
            }),
        };
        let reading = match result {
            Ok(reading) => reading,
            Err(error) => {
                log::debug!("[monitoring] CPU 封装功耗读取失败：{error:#}");
                Reading::ReadFailed
            }
        };
        if matches!(reading, Reading::NotReported | Reading::ReadFailed) {
            self.state = State::Retry {
                at: now + RETRY_DELAY,
                last: reading,
            };
        }
        reading
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{cell::Cell, collections::VecDeque};

    struct Sequence(VecDeque<Result<Option<f64>>>);

    impl Counter for Sequence {
        fn read(&mut self) -> Result<Option<f64>> {
            self.0
                .pop_front()
                .expect("test counter should have a sample")
        }
    }

    #[test]
    fn package_power_recovers_from_failed_samples_with_a_new_baseline() {
        let mut sampler = Sampler::default();
        let attempts = Cell::new(0);
        let discover = || -> Result<Option<Box<dyn Counter>>> {
            attempts.set(attempts.get() + 1);
            Ok(Some(Box::new(Sequence(VecDeque::from([
                Ok(None),
                Ok(Some(0.0)),
                Err(anyhow::anyhow!("隔离读取失败")),
            ])))))
        };
        let start = Instant::now();
        let mut sample =
            |second| sampler.sample_from(start + Duration::from_secs(second), discover);
        assert_eq!(sample(0), Reading::Sampling);
        assert_eq!(sample(1), Reading::Unavailable);
        assert_eq!(sample(2), Reading::Measured { watts: 0.0 });
        assert_eq!(sample(3), Reading::ReadFailed);
        assert_eq!(sample(7), Reading::ReadFailed);
        assert_eq!(attempts.get(), 1);
        assert_eq!(sample(8), Reading::Sampling);
        assert_eq!(attempts.get(), 2);
        sampler.stop();
        assert_eq!(
            sampler.sample_from(start + Duration::from_secs(9), discover),
            Reading::Sampling
        );
        assert_eq!(attempts.get(), 3);
    }

    #[test]
    fn package_power_reports_missing_meter_and_resets_the_retry_when_paused() {
        let mut sampler = Sampler::default();
        let now = Instant::now();
        assert_eq!(sampler.sample_from(now, || Ok(None)), Reading::NotReported);
        assert_eq!(
            sampler.sample_from(now, || panic!("retried early")),
            Reading::NotReported
        );
        sampler.stop();
        assert_eq!(
            sampler.sample_from(now, || Err(anyhow::anyhow!("隔离枚举失败"))),
            Reading::ReadFailed
        );
    }
}
