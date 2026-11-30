use std::time::{Duration, Instant};

use anyhow::Result;
use hidapi::HidDevice;

use super::{Battery, exchange};

const LONG_REPORT: u8 = 0x11;
const SOFTWARE_ID: u8 = 0x0b;
const UNIFIED_BATTERY: u16 = 0x1004;
const BATTERY_STATUS: u16 = 0x1000;
const REPLY_TIMEOUT: Duration = Duration::from_millis(350);

// HID++ 2.0 features target the USB device itself or each paired receiver slot.
pub(super) fn read(device: &HidDevice, deadline: Instant) -> Result<Vec<(Option<u8>, Battery)>> {
    if let Some(battery) = read_device(device, 0xff, deadline)? {
        return Ok(vec![(None, battery)]);
    }
    let mut batteries = Vec::new();
    for slot in 1..=6 {
        if let Some(battery) = read_device(device, slot, deadline)? {
            batteries.push((Some(slot), battery));
        }
    }
    Ok(batteries)
}

fn read_device(device: &HidDevice, index: u8, deadline: Instant) -> Result<Option<Battery>> {
    let Some(unified) = call(
        device,
        index,
        0,
        0,
        &UNIFIED_BATTERY.to_be_bytes(),
        deadline,
    )?
    else {
        return Ok(None);
    };
    if unified[0] != 0 {
        let feature = unified[0];
        let caps = call(device, index, feature, 0, &[], deadline)?;
        if caps.is_some_and(|caps| caps[1] & 0x02 != 0) {
            if let Some(status) = call(device, index, feature, 1, &[], deadline)? {
                if let Some(battery) = battery_value(status, &[1, 2]) {
                    return Ok(Some(battery));
                }
            }
        }
    }

    let Some(status) = call(device, index, 0, 0, &BATTERY_STATUS.to_be_bytes(), deadline)? else {
        return Ok(None);
    };
    if status[0] == 0 {
        return Ok(None);
    }
    Ok(call(device, index, status[0], 0, &[], deadline)?
        .and_then(|status| battery_value(status, &[1, 2, 4])))
}

fn battery_value([percent, _, charging]: [u8; 3], charging_states: &[u8]) -> Option<Battery> {
    Battery::from_percent(percent, Some(charging_states.contains(&charging)))
}

fn call(
    device: &HidDevice,
    index: u8,
    feature: u8,
    function: u8,
    params: &[u8],
    deadline: Instant,
) -> Result<Option<[u8; 3]>> {
    let mut request = [0; 20];
    let header = [LONG_REPORT, index, feature, (function << 4) | SOFTWARE_ID];
    request[..4].copy_from_slice(&header);
    request[4..4 + params.len()].copy_from_slice(params);
    let reply = exchange(
        device,
        &request,
        deadline.min(Instant::now() + REPLY_TIMEOUT),
        |reply| reply.len() >= 7 && (reply.starts_with(&header) || error_reply(reply, &header)),
    )?;
    Ok(reply
        .filter(|reply| reply.starts_with(&header))
        .map(|reply| [reply[4], reply[5], reply[6]]))
}

fn error_reply(reply: &[u8], header: &[u8; 4]) -> bool {
    (reply[0] == LONG_REPORT && reply[2] == 0xff || reply[0] == 0x10 && reply[2] == 0x8f)
        && reply[1] == header[1]
        && reply[3..5] == header[2..4]
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn uses_percent_and_charge_status_from_their_own_fields() {
        assert!(matches!(
            battery_value([0, 30, 4], &[1, 2, 4]),
            Some(Battery::Measured {
                percent: 0,
                charging: Some(true)
            })
        ));
        assert!(matches!(
            battery_value([100, 1, 0], &[1, 2]),
            Some(Battery::Measured {
                percent: 100,
                charging: Some(false)
            })
        ));
        assert!(battery_value([255, 0, 0], &[1, 2]).is_none());
    }
}
