use anyhow::{Context, Result, ensure};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, BTreeSet};

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Field {
    ArpOffload,
    D0PacketCoalescing,
    SelectiveSuspend,
    DeviceSleepOnDisconnect,
    NsOffload,
    RsnRekeyOffload,
    WakeOnMagicPacket,
    WakeOnPattern,
}

impl Field {
    pub fn name(self) -> &'static str {
        match self {
            Self::ArpOffload => "IPv4 地址应答（ARP Offload）",
            Self::D0PacketCoalescing => "数据包合并（Packet Coalescing）",
            Self::SelectiveSuspend => "网卡按需休眠",
            Self::DeviceSleepOnDisconnect => "网卡断线休眠",
            Self::NsOffload => "IPv6 地址应答（NS Offload）",
            Self::RsnRekeyOffload => "睡眠时更新 Wi-Fi 密钥（GTK）",
            Self::WakeOnMagicPacket => "网络唤醒（Wake-on-LAN）",
            Self::WakeOnPattern => "按数据包规则唤醒（Pattern Match）",
        }
    }
}

pub const FIELDS: [Field; 8] = [
    Field::ArpOffload,
    Field::D0PacketCoalescing,
    Field::SelectiveSuspend,
    Field::DeviceSleepOnDisconnect,
    Field::NsOffload,
    Field::RsnRekeyOffload,
    Field::WakeOnMagicPacket,
    Field::WakeOnPattern,
];

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Identity {
    pub instance: String,
    pub pnp_id: String,
    pub driver: String,
}

impl Identity {
    pub fn validate(&self) -> Result<()> {
        crate::hal::power_plan::parse_guid(&self.instance).context("网卡接口 GUID 无效")?;
        ensure!(
            [&self.pnp_id, &self.driver]
                .into_iter()
                .all(|value| !value.trim().is_empty()
                    && value.len() <= 512
                    && !value.contains('\0')),
            "网卡设备或驱动身份无效"
        );
        Ok(())
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Device {
    pub identity: Identity,
    pub name: String,
    pub values: BTreeMap<Field, Option<bool>>,
    pub read_issue: Option<String>,
}

impl Device {
    pub fn validate(&self) -> Result<()> {
        self.identity.validate()?;
        ensure!(
            !self.name.trim().is_empty()
                && self.name.len() <= 1024
                && self.values.len() == FIELDS.len()
                && FIELDS.iter().all(|field| self.values.contains_key(field))
                && self
                    .read_issue
                    .as_ref()
                    .is_none_or(|issue| issue.len() <= 4096),
            "网卡名称或电源管理设置无效"
        );
        Ok(())
    }
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Frame {
    pub devices: Vec<Device>,
}

impl Frame {
    pub fn validate(&self) -> Result<()> {
        ensure!(self.devices.len() <= 256, "网络设备过多");
        let mut instances = BTreeSet::new();
        for device in &self.devices {
            device.validate()?;
            ensure!(
                instances.insert(&device.identity.instance),
                "Windows 返回了重复的网卡"
            );
        }
        Ok(())
    }

    pub fn device(&self, instance: &str) -> Result<&Device> {
        self.devices
            .iter()
            .find(|value| value.identity.instance == instance)
            .context("原网卡已移除或不再可配置")
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Request {
    pub expected_revision: String,
    pub device_id: String,
    pub values: BTreeMap<Field, bool>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Change {
    pub field: Field,
    pub before: bool,
    pub target: bool,
}

pub fn changes(frame: &Frame, request: &Request) -> Result<Vec<Change>> {
    frame.validate()?;
    changes_for(frame.device(&request.device_id)?, &request.values)
}

pub(super) fn changes_for(device: &Device, values: &BTreeMap<Field, bool>) -> Result<Vec<Change>> {
    ensure!(!values.is_empty(), "请选择至少一项网卡电源设置");
    values
        .iter()
        .filter_map(|(&field, &target)| match device.values[&field] {
            Some(before) if before == target => None,
            Some(before) => Some(Ok(Change {
                field,
                before,
                target,
            })),
            None => Some(Err(anyhow::anyhow!("该网卡未提供{}设置", field.name()))),
        })
        .collect()
}

pub fn digest(value: &impl Serialize) -> Result<String> {
    Ok(format!("{:x}", Sha256::digest(serde_json::to_vec(value)?)))
}

pub fn revision(frame: &Frame, record: &impl Serialize) -> Result<String> {
    digest(&(frame, record))
}
