mod bluetooth;
mod usb;

use anyhow::{Result, anyhow};
use serde::Serialize;
use tokio::sync::Mutex;

#[derive(Clone, Copy, Serialize)]
#[serde(rename_all = "camelCase")]
enum Connection {
    Bluetooth,
    Receiver,
    Usb,
}

#[derive(Serialize)]
#[serde(tag = "status", rename_all = "camelCase")]
enum Battery {
    Measured { percent: u8, charging: Option<bool> },
    Unavailable { reason: String },
}

impl Battery {
    fn from_percent(percent: u8, charging: Option<bool>) -> Option<Self> {
        (percent <= 100).then_some(Self::Measured { percent, charging })
    }

    fn unavailable(reason: impl Into<String>) -> Self {
        Self::Unavailable {
            reason: reason.into(),
        }
    }
}

#[derive(Serialize)]
struct Device {
    id: String,
    name: String,
    connection: Connection,
    battery: Battery,
}

#[derive(Default, Serialize)]
pub(crate) struct Snapshot {
    devices: Vec<Device>,
    warnings: Vec<String>,
}

impl Snapshot {
    fn add_source(&mut self, name: &str, source: Result<Vec<Device>>) {
        match source {
            Ok(devices) => self.devices.extend(devices),
            Err(error) => self
                .warnings
                .push(format!("无法读取{name}设备（{error:#}）")),
        }
    }
}

#[derive(Default)]
pub(crate) struct Controller {
    scan: Mutex<()>,
}

impl Controller {
    pub(crate) async fn read(&self) -> Result<Snapshot> {
        let _scan = self
            .scan
            .try_lock()
            .map_err(|_| anyhow!("正在读取外设电量"))?;
        let _operation =
            crate::shutdown::enter().ok_or_else(|| anyhow!(crate::shutdown::CLOSING))?;
        let (low_energy, classic, usb) = tokio::join!(
            bluetooth::low_energy(),
            bluetooth::classic(),
            crate::shutdown::blocking(usb::read),
        );

        let mut snapshot = Snapshot::default();
        snapshot.add_source("低功耗蓝牙", low_energy);
        snapshot.add_source("经典蓝牙", classic);
        snapshot.add_source("USB", usb.and_then(|result| result));
        snapshot
            .devices
            .sort_by(|a, b| a.name.cmp(&b.name).then(a.id.cmp(&b.id)));
        Ok(snapshot)
    }
}
