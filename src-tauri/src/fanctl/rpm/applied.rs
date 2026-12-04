use super::{Curves, Hal};
use anyhow::{Context, Result, ensure};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{io::ErrorKind, path::Path};

pub(crate) const RECORD_NAME: &str = "applied-fan-rpm.json";

#[derive(Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(transparent)]
pub(crate) struct AppliedCurves([Curves; ccc_core::oem_events::POWER_MODE_COUNT as usize]);

impl AppliedCurves {
    fn path(hal: &Hal) -> Result<&Path> {
        hal.applied_rpm_path
            .as_deref()
            .context("未配置已应用 RPM 曲线的保存位置")
    }

    pub(crate) fn load(hal: &Hal) -> Result<Self> {
        let data = match std::fs::read(Self::path(hal)?) {
            Ok(data) => data,
            Err(error) if error.kind() == ErrorKind::NotFound => return Ok(Self::default()),
            Err(error) => return Err(error).context("读取已应用 RPM 曲线"),
        };
        let record: Self = serde_json::from_slice(&data).context("解析已应用 RPM 曲线")?;
        for curves in &record.0 {
            for (id, points) in curves {
                ensure!(
                    ccc_core::rpm::FAN_IDS.contains(&id.as_str()),
                    "已应用 RPM 曲线包含未知风扇 {id}"
                );
                ccc_core::rpm::validate_curve(points).map_err(anyhow::Error::msg)?;
            }
        }
        Ok(record)
    }

    pub(crate) fn restore(&self, hal: &Hal) -> Result<()> {
        let path = Self::path(hal)?;
        std::fs::create_dir_all(path.parent().context("RPM 曲线记录缺少父目录")?)?;
        crate::storage::write(path, &serde_json::to_vec(self)?).context("保存已应用 RPM 曲线")
    }

    pub(super) fn update(&mut self, mode: u8, curves: &Curves) -> Result<()> {
        self.0[crate::fanctl::saved::mode_slot(mode)?].extend(curves.clone());
        Ok(())
    }

    pub(super) fn for_mode(mut self, mode: u8) -> Result<Curves> {
        Ok(std::mem::take(
            &mut self.0[crate::fanctl::saved::mode_slot(mode)?],
        ))
    }
}

pub(crate) fn revision(curves: &Curves) -> Result<Option<[u8; 32]>> {
    if curves.is_empty() {
        return Ok(None);
    }
    Ok(Some(Sha256::digest(serde_json::to_vec(curves)?).into()))
}
