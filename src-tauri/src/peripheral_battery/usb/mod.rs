mod evision;
mod hidpp;
mod standard;

use std::{
    collections::BTreeMap,
    time::{Duration, Instant},
};

use anyhow::{Context, Result, ensure};
use hidapi::{BusType, DeviceInfo, HidApi, HidDevice, HidResult};

use super::{Battery, Connection, Device};

const SCAN_BUDGET: Duration = Duration::from_secs(8);
const LOGITECH: u16 = 0x046d;
const EVISION_VENDORS: [u16; 2] = [0x320f, 0x373b];

#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
enum Channel {
    Evision,
    Hidpp,
    Standard,
    Visible,
}

struct Candidate<'a> {
    info: &'a DeviceInfo,
    channel: Channel,
    handle: HidResult<HidDevice>,
}

pub(super) fn read() -> Result<Vec<Device>> {
    let api = HidApi::new().context("无法枚举 HID 设备")?;
    let mut groups: BTreeMap<String, Vec<Candidate<'_>>> = BTreeMap::new();
    for info in api
        .device_list()
        .filter(|info| matches!(info.bus_type(), BusType::Usb))
    {
        let Some(channel) = channel(info) else {
            continue;
        };
        let handle = info.open_device(&api);
        let id = device_id(info, handle.as_ref().ok());
        groups.entry(id).or_default().push(Candidate {
            info,
            channel,
            handle,
        });
    }

    let deadline = Instant::now() + SCAN_BUDGET;
    Ok(groups
        .into_iter()
        .flat_map(|(id, group)| read_group(id, group, deadline))
        .collect())
}

fn channel(info: &DeviceInfo) -> Option<Channel> {
    let vendor = info.vendor_id();
    match (info.usage_page(), info.usage()) {
        (0xff1c, 0x92) if EVISION_VENDORS.contains(&vendor) => Some(Channel::Evision),
        (0xff00, _) if vendor == LOGITECH => Some(Channel::Hidpp),
        (0x85, _) => Some(Channel::Standard),
        (0x01, 0x01 | 0x02 | 0x06 | 0x07) if is_receiver(info) => Some(Channel::Visible),
        _ => None,
    }
}

fn is_receiver(info: &DeviceInfo) -> bool {
    let name = info.product_string().unwrap_or_default().to_lowercase();
    ["2.4g", "receiver", "dongle", "wireless", "接收器", "无线"]
        .iter()
        .any(|keyword| name.contains(keyword))
}

fn device_id(info: &DeviceInfo, device: Option<&HidDevice>) -> String {
    if let Some(container) = device.and_then(|handle| handle.get_container_id().ok()) {
        let guid = windows::core::GUID::from_values(
            container.data1,
            container.data2,
            container.data3,
            container.data4,
        );
        if guid != windows::core::GUID::zeroed() {
            return format!("usb:{guid:?}");
        }
    }
    if let Some(serial) = info
        .serial_number()
        .filter(|serial| !serial.trim().is_empty())
    {
        return format!(
            "usb:{:04x}:{:04x}:{serial}",
            info.vendor_id(),
            info.product_id()
        );
    }
    format!("usb:{}", info.path().to_string_lossy())
}

fn read_group(id: String, mut group: Vec<Candidate<'_>>, deadline: Instant) -> Vec<Device> {
    group.sort_by_key(|candidate| candidate.channel);
    let connection = if group.iter().any(|candidate| is_receiver(candidate.info)) {
        Connection::Receiver
    } else {
        Connection::Usb
    };
    let name = group
        .iter()
        .filter_map(|candidate| candidate.info.product_string())
        .map(str::trim)
        .find(|name| !name.is_empty())
        .unwrap_or("USB 外设");
    let mut reason = None;
    for candidate in &group {
        if candidate.channel == Channel::Visible {
            continue;
        }
        if Instant::now() >= deadline {
            reason.get_or_insert_with(|| "USB 电量读取超时".to_string());
            break;
        }
        match read_interface(candidate, deadline) {
            Ok(batteries) if !batteries.is_empty() => {
                return batteries
                    .into_iter()
                    .map(|(slot, battery)| {
                        let (id, name, connection) = match slot {
                            Some(slot) => (
                                format!("{id}:{slot}"),
                                format!("{name} · 设备 {slot}"),
                                Connection::Receiver,
                            ),
                            None => (id.clone(), name.to_owned(), connection),
                        };
                        Device {
                            id,
                            name,
                            connection,
                            battery,
                        }
                    })
                    .collect();
            }
            Ok(_) => {
                reason.get_or_insert_with(|| "设备未报告有效电量".to_string());
            }
            Err(error) => {
                reason.get_or_insert_with(|| format!("无法读取 USB 电量（{error:#}）"));
            }
        }
    }
    let battery = Battery::unavailable(reason.unwrap_or_else(|| "设备未提供电量读数".to_string()));
    vec![Device {
        id,
        name: name.to_owned(),
        connection,
        battery,
    }]
}

fn read_interface(
    candidate: &Candidate<'_>,
    deadline: Instant,
) -> Result<Vec<(Option<u8>, Battery)>> {
    let handle = candidate
        .handle
        .as_ref()
        .map_err(|error| anyhow::anyhow!("{error}"))
        .context("无法打开设备接口")?;
    let battery = match candidate.channel {
        Channel::Evision => evision::read(handle, deadline)?,
        Channel::Hidpp => return hidpp::read(handle, deadline),
        Channel::Standard => standard::read(handle, candidate.info)?,
        Channel::Visible => None,
    };
    Ok(battery.into_iter().map(|battery| (None, battery)).collect())
}

fn exchange(
    device: &HidDevice,
    request: &[u8],
    deadline: Instant,
    matches_request: impl Fn(&[u8]) -> bool,
) -> Result<Option<[u8; 64]>> {
    if Instant::now() >= deadline {
        return Ok(None);
    }
    let written = device.write(request).context("无法发送电量查询")?;
    ensure!(written >= request.len(), "电量查询发送不完整");
    let mut reply = [0; 64];
    while let Some(remaining) = deadline.checked_duration_since(Instant::now()) {
        let received = device
            .read_timeout(&mut reply, remaining.as_millis().max(1) as i32)
            .context("无法读取设备响应")?;
        if received == 0 {
            break;
        }
        if matches_request(&reply[..received]) {
            return Ok(Some(reply));
        }
    }
    Ok(None)
}
