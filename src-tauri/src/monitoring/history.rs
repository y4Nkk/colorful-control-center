use crate::hal::{HardwareSnapshot, overview::Capacity};
use serde::Serialize;
use std::collections::VecDeque;

const WINDOW_MS: u64 = 5 * 60_000;
const HARDWARE_LIMIT: usize = 301;
const MEMORY_LIMIT: usize = 61;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct MemorySample {
    pub(super) sampled_at_ms: u64,
    pub(super) capacity: Option<Capacity>,
}

#[derive(Clone, Serialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub(super) enum Update<'a> {
    History {
        hardware: &'a VecDeque<HardwareSnapshot>,
        memory: &'a VecDeque<MemorySample>,
    },
    Hardware {
        sample: &'a HardwareSnapshot,
        oldest_sampled_at_ms: u64,
    },
    Memory {
        sample: &'a MemorySample,
        oldest_sampled_at_ms: u64,
    },
}

#[derive(Default)]
pub(super) struct History {
    hardware: VecDeque<HardwareSnapshot>,
    memory: VecDeque<MemorySample>,
}

impl History {
    pub(super) fn record_hardware(&mut self, sample: HardwareSnapshot) {
        record(&mut self.hardware, sample, HARDWARE_LIMIT, |value| {
            value.sampled_at_ms
        });
    }

    pub(super) fn record_memory(&mut self, sample: MemorySample) {
        record(&mut self.memory, sample, MEMORY_LIMIT, |value| {
            value.sampled_at_ms
        });
    }

    pub(super) fn latest_hardware(&self) -> Option<&HardwareSnapshot> {
        self.hardware.back()
    }

    pub(super) fn initial(&self) -> Update<'_> {
        Update::History {
            hardware: &self.hardware,
            memory: &self.memory,
        }
    }

    pub(super) fn hardware_update(&self) -> Option<Update<'_>> {
        Some(Update::Hardware {
            sample: self.hardware.back()?,
            oldest_sampled_at_ms: self.hardware.front()?.sampled_at_ms,
        })
    }

    pub(super) fn memory_update(&self) -> Option<Update<'_>> {
        Some(Update::Memory {
            sample: self.memory.back()?,
            oldest_sampled_at_ms: self.memory.front()?.sampled_at_ms,
        })
    }
}

fn record<T>(history: &mut VecDeque<T>, sample: T, limit: usize, timestamp: impl Fn(&T) -> u64) {
    let now = timestamp(&sample);
    if let Some(last) = history.back().map(&timestamp) {
        if last > now {
            history.clear();
        } else if last == now {
            history.pop_back();
        }
    }
    let cutoff = now.saturating_sub(WINDOW_MS);
    while history.len() >= limit
        || history
            .front()
            .is_some_and(|value| timestamp(value) < cutoff)
    {
        history.pop_front();
    }
    history.push_back(sample);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bounded_history_preserves_real_timestamps_and_handles_clock_changes() {
        let mut values = VecDeque::new();
        for at in [1_000, 4_000, 7_000, 7_000, 10_000] {
            record(&mut values, at, 3, |value| *value);
        }
        assert_eq!(values, [4_000, 7_000, 10_000]);
        record(&mut values, 304_000, 4, |value| *value);
        assert_eq!(values, [4_000, 7_000, 10_000, 304_000]);
        record(&mut values, 311_000, 4, |value| *value);
        assert_eq!(values, [304_000, 311_000]);
        record(&mut values, 2_000, 4, |value| *value);
        assert_eq!(values, [2_000]);
    }

    #[test]
    fn replay_contains_native_hardware_and_memory_samples_in_order() {
        let mut history = History::default();
        for sampled_at_ms in [1_000, 4_000, 7_000] {
            history.record_hardware(HardwareSnapshot {
                sampled_at_ms,
                ..Default::default()
            });
        }
        history.record_memory(MemorySample {
            sampled_at_ms: 5_000,
            capacity: Some(Capacity {
                total_bytes: 16,
                available_bytes: 4,
            }),
        });
        history.record_memory(MemorySample {
            sampled_at_ms: 10_000,
            capacity: None,
        });
        let replay = serde_json::to_value(history.initial()).unwrap();
        assert_eq!(replay["kind"], "history");
        assert_eq!(replay["hardware"][1]["sampledAtMs"], 4_000);
        assert_eq!(replay["memory"][0]["capacity"]["availableBytes"], 4);
        assert!(replay["memory"][1]["capacity"].is_null());
        let update = serde_json::to_value(history.hardware_update().unwrap()).unwrap();
        assert_eq!(update["oldestSampledAtMs"], 1_000);
        assert_eq!(update["sample"]["sampledAtMs"], 7_000);
    }
}
