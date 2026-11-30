use super::{model::*, transaction::Plan};
use anyhow::{Result, ensure};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DeviceTarget {
    pub identity: Identity,
    pub name: String,
    pub values: BTreeMap<Field, bool>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Target {
    pub devices: Vec<DeviceTarget>,
}

impl Target {
    pub fn validate(&self) -> Result<()> {
        ensure!(
            (1..=256).contains(&self.devices.len()),
            "网络电源档案设备数量无效"
        );
        let mut ids = BTreeSet::new();
        for device in &self.devices {
            device.identity.validate()?;
            ensure!(
                !device.name.trim().is_empty()
                    && device.name.len() <= 1024
                    && !device.values.is_empty()
                    && ids.insert(&device.identity.instance),
                "网络电源档案设备、名称或设置无效"
            );
        }
        Ok(())
    }

    pub fn capture(frame: &Frame) -> Result<Option<Self>> {
        frame.validate()?;
        let devices: Vec<_> = frame
            .devices
            .iter()
            .filter_map(|device| {
                let values: BTreeMap<_, _> = device
                    .values
                    .iter()
                    .filter_map(|(&field, &value)| value.map(|enabled| (field, enabled)))
                    .collect();
                (!values.is_empty()).then(|| DeviceTarget {
                    identity: device.identity.clone(),
                    name: device.name.clone(),
                    values,
                })
            })
            .collect();
        Ok((!devices.is_empty()).then_some(Self { devices }))
    }

    pub fn plans(&self, frame: &Frame) -> Result<Vec<Plan>> {
        self.validate()?;
        frame.validate()?;
        self.devices
            .iter()
            .filter_map(|target| {
                let make = || -> Result<Option<Plan>> {
                    let device = frame.device(&target.identity.instance)?;
                    ensure!(
                        device.identity == target.identity,
                        "网络电源档案的驱动身份已变化"
                    );
                    let changes = changes_for(device, &target.values)?;
                    Ok((!changes.is_empty()).then(|| Plan {
                        expected: device.clone(),
                        changes,
                    }))
                };
                make().transpose()
            })
            .collect()
    }
}
