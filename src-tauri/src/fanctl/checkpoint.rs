use super::{CurveKind, FAN_MODE_AUTO, FanProfile, saved, software};
use crate::{
    hal::{Hal, oem_dchu::Dchu},
    powerctl::mode::boost::{self, FanTarget},
};
use anyhow::{Result, anyhow, bail, ensure};
use ccc_core::{
    fan::{OemCurveTable, oem_duty_percent, oem_page4_offsets},
    msr::with_recovery,
    settings::{self, Patch},
};
mod storage;
pub(crate) use storage::StoredCheckpoint;

#[derive(Clone, PartialEq)]
pub struct FanCheckpoint {
    software: Option<ccc_core::software_fan::Curves>,
    table: Option<OemCurveTable>,
    rpm_pairs: Option<Vec<ccc_core::rpm::Pair>>,
    fields: Vec<Patch>,
    mode: u8,
    offset_raw: Option<u8>,
}

impl FanCheckpoint {
    pub(crate) fn software_curves(&self) -> Option<&ccc_core::software_fan::Curves> {
        self.software.as_ref()
    }
    pub(crate) fn mode(&self) -> u8 {
        self.mode
    }
    pub(crate) fn offset(&self) -> Option<u8> {
        self.offset_raw.map(oem_duty_percent)
    }
    pub(crate) fn entertainment_quiet(&self) -> Option<bool> {
        self.fields
            .iter()
            .find(|patch| patch.offset == saved::ENTERTAINMENT_QUIET_OFFSET)
            .map(|patch| patch.data == [1])
    }
    pub(crate) fn remember_entertainment_quiet(&mut self, enabled: bool) {
        settings::remember(
            &mut self.fields,
            vec![Patch::new(
                saved::ENTERTAINMENT_QUIET_OFFSET,
                [u8::from(enabled)],
            )],
        );
    }
    pub(crate) fn saved_settings_differ(&self, other: &Self) -> bool {
        self.table != other.table
            || self.rpm_pairs != other.rpm_pairs
            || self
                .fields
                .iter()
                .filter(|patch| patch.offset >= 16)
                .ne(other.fields.iter().filter(|patch| patch.offset >= 16))
    }
    pub(super) fn curve_table(&self) -> Result<OemCurveTable> {
        self.table
            .ok_or_else(|| anyhow!("缺少已读取的即时固件曲线"))
    }
}

pub fn checkpoint(hal: &Hal, include_curve: bool) -> Result<FanCheckpoint> {
    capture(hal, &super::read_profile(hal)?, include_curve)
}

pub(super) fn capture(
    hal: &Hal,
    current: &FanProfile,
    include_curve: bool,
) -> Result<FanCheckpoint> {
    let custom = include_curve && current.custom_supported;
    let rpm_pairs = (custom && current.curve_kind == CurveKind::RpmTable)
        .then(|| super::rpm::checkpoint(hal).map(|snapshot| snapshot.pairs))
        .transpose()?;
    let (table, fields, offset_raw) = hal.with_dchu(|io| {
        ensure!(
            io.read_fan_mode()? == current.current_mode,
            "EC 风扇档位已变化，请重新读取"
        );
        let table = (custom && current.curve_kind == CurveKind::TwoPoint)
            .then(|| io.read_fan_curve_table(hal.reviewed_dsdt))
            .transpose()?;
        let page = io.read_settings(4, 0, 256)?;
        let mut fields = [saved::MODE_OFFSET, saved::FAN_OFFSET]
            .map(|offset| Patch::new(offset, [page[offset]]))
            .to_vec();
        if table.is_some() {
            for (index, _) in current
                .fans
                .iter()
                .enumerate()
                .filter(|(_, fan)| fan.present)
            {
                let (duty, temp, slope) = oem_page4_offsets(index);
                fields.extend([
                    Patch::new(duty, page[duty..duty + 4].to_vec()),
                    Patch::new(temp, page[temp..temp + 4].to_vec()),
                    Patch::new(slope, page[slope..slope + 6].to_vec()),
                ]);
            }
        }
        fields.extend(saved::capture_slots(io)?);
        let offset_raw = current
            .offset_raw
            .map(|_| io.read_fan_offset(hal.reviewed_dsdt))
            .transpose()?;
        Ok((table, fields, offset_raw))
    })?;
    Ok(FanCheckpoint {
        software: current.software.clone(),
        table,
        rpm_pairs,
        fields,
        mode: current.current_mode,
        offset_raw,
    })
}

pub(super) fn edit_curve_table(
    hal: &Hal,
    before: &FanCheckpoint,
    table: &OemCurveTable,
    patches: &[Patch],
) -> Result<()> {
    let original = before.curve_table()?;
    hal.with_dchu(|io| {
        super::require_custom_mode(io.read_fan_mode()?)?;
        let result = (|| -> Result<()> {
            io.write_fan_curve_table(hal.reviewed_dsdt, table)?;
            super::require_custom_mode(io.read_fan_mode()?)?;
            settings::apply(io, 4, patches, None).map_err(anyhow::Error::msg)?;
            Ok(())
        })();
        if let Err(error) = result {
            let recovery = io
                .write_fan_curve_table(hal.reviewed_dsdt, &original)
                .map_err(|error| format!("恢复即时曲线：{error:#}"));
            bail!(with_recovery(format!("{error:#}"), recovery));
        }
        Ok(())
    })
}

pub(super) fn transact(
    hal: &Hal,
    before: &FanCheckpoint,
    attempt: impl FnOnce(&Dchu) -> Result<()>,
) -> Result<()> {
    software::stop_safely(hal)?;
    if let Err(error) = hal.with_dchu(attempt) {
        let recovery = restore_checkpoint(hal, before).map_err(|error| format!("{error:#}"));
        bail!(with_recovery(format!("{error:#}"), recovery));
    }
    Ok(())
}

pub fn restore_checkpoint(hal: &Hal, before: &FanCheckpoint) -> Result<()> {
    super::ensure_manual_allowed(hal)?;
    software::stop_safely(hal)?;
    let errors = hal.with_dchu(|io| Ok(restore_hardware(hal, io, before)))?;
    if !errors.is_empty() {
        bail!(errors.join("；"));
    }
    if let Some(curves) = &before.software {
        software::apply(hal, curves)?;
    }
    Ok(())
}

fn restore_hardware(hal: &Hal, io: &Dchu, before: &FanCheckpoint) -> Vec<String> {
    let mut errors = Vec::new();
    let mut record = |label: &str, result: Result<()>| {
        if let Err(error) = result {
            errors.push(format!("{label}：{error:#}"));
        }
    };
    if let Some(pairs) = &before.rpm_pairs {
        record("十级 RPM 表", super::rpm::restore_pairs(io, pairs));
    }
    if let Some(table) = &before.table {
        record(
            "固件曲线",
            io.write_fan_curve_table(hal.reviewed_dsdt, table),
        );
    }
    for field in &before.fields {
        let current = io.read_settings(4, field.offset as i32, field.data.len());
        if current.is_ok_and(|data| data == field.data) {
            continue;
        }
        record(
            &format!("保存字段 {}", field.offset),
            settings::write_verified(io, 4, std::slice::from_ref(field), None)
                .map_err(anyhow::Error::msg),
        );
    }
    if let Some(offset) = before.offset_raw {
        if !io
            .read_fan_offset(hal.reviewed_dsdt)
            .is_ok_and(|raw| raw == offset)
        {
            record(
                "即时偏移",
                io.set_fan_offset_verified(hal.reviewed_dsdt, offset),
            );
        }
    }
    record("即时风扇策略", restore_policy(hal, io, before));
    if let Some(table) = &before.table {
        record(
            "复核即时固件曲线",
            io.write_fan_curve_table(hal.reviewed_dsdt, table),
        );
    }
    errors
}

fn restore_policy(hal: &Hal, io: &Dchu, before: &FanCheckpoint) -> Result<()> {
    let automatic = super::is_silent_automatic(before.mode, hal.reviewed_dsdt, || {
        before
            .fields
            .iter()
            .any(|field| field.offset == saved::MODE_OFFSET && field.data == [FAN_MODE_AUTO])
    });
    let target = if automatic {
        FAN_MODE_AUTO
    } else {
        before.mode
    };
    boost::ensure_fan_allowed_on(io, FanTarget::Firmware(target))?;
    if automatic {
        io.restore_automatic_policy()
    } else {
        io.restore_fan_mode(target)
    }
}
