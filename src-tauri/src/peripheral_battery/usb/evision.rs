use std::{
    sync::atomic::{AtomicU16, Ordering},
    time::{Duration, Instant},
};

use anyhow::Result;
use hidapi::HidDevice;

use super::{Battery, exchange};

const REPORT_ID: u8 = 0x04;
const READ_POWER_INFO: u8 = 0x1a;
static REQUEST_SEQUENCE: AtomicU16 = AtomicU16::new(1);

pub(super) fn read(device: &HidDevice, deadline: Instant) -> Result<Option<Battery>> {
    let sequence = REQUEST_SEQUENCE
        .fetch_update(Ordering::Relaxed, Ordering::Relaxed, |value| {
            Some(value.wrapping_add(1).max(1))
        })
        .expect("序列更新始终成功");
    let [low, high] = sequence.to_le_bytes();
    let header = [REPORT_ID, low, high, READ_POWER_INFO];
    let mut request = [0; 64];
    request[..header.len()].copy_from_slice(&header);
    let reply = exchange(
        device,
        &request,
        deadline.min(Instant::now() + Duration::from_secs(1)),
        |reply| matches_reply(reply, &header),
    )?;
    Ok(reply.and_then(|reply| decode(&reply, &header)))
}

fn matches_reply(reply: &[u8], header: &[u8; 4]) -> bool {
    reply.len() >= 10 && reply.starts_with(header)
}

fn decode(reply: &[u8], header: &[u8; 4]) -> Option<Battery> {
    if !matches_reply(reply, header) {
        return None;
    }
    let charging = match reply[9] {
        0 => Some(false),
        1 => Some(true),
        _ => None,
    };
    Battery::from_percent(reply[8], charging)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_uses_power_info_response_matching_the_transaction() {
        let header = [0x04, 0x01, 0x00, 0x1a];
        let mut reply = [0x04, 0x01, 0x00, 0x1a, 0, 0, 0, 0, 99, 1];
        assert!(matches!(
            decode(&reply, &header),
            Some(Battery::Measured {
                percent: 99,
                charging: Some(true)
            })
        ));
        assert!(decode(&reply[..9], &header).is_none());
        reply[8] = 101;
        assert!(decode(&reply, &header).is_none());
        reply[8] = 0;
        reply[1] = 2;
        assert!(decode(&reply, &header).is_none());
    }
}
