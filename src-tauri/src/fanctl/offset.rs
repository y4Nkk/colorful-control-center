use super::{
    FAN_MODE_AUTO, FAN_MODE_FIRMWARE_SILENT, FAN_MODE_FULL_SPEED, FAN_MODE_NOISELESS, FanProfile,
    OffsetSource, boost, checkpoint, ensure_manual_allowed, read_profile, saved,
};
use crate::{
    hal::{Hal, oem_dchu::Dchu},
    powerctl::mode::current_mode,
};
use anyhow::{Context, Result, bail, ensure};
use ccc_core::{
    fan::{decode_oem_fan_mode, oem_duty_byte},
    fan_sensors::{FanReading, FanReadings, fan_channels},
    settings,
};

const OUTPUT_SAMPLES: usize = 20;

pub(crate) fn set_manual_offset(
    hal: &Hal,
    expected: OffsetSource,
    pct: u32,
    allow_mode_change: bool,
) -> Result<()> {
    ensure!(pct <= 100, "风扇偏移范围 0–100%");
    let current = read_profile(hal)?;
    if let Some(reason) = &current.offset_blocked_reason {
        bail!("{reason}");
    }
    ensure!(
        current.current_mode == expected.mode,
        "风扇档位已变化，请重新调整"
    );
    ensure!(
        current.offset_slot == expected.slot,
        "风扇偏移记忆槽已变化，请重新调整"
    );
    ensure!(
        current.offset_pct == Some(expected.offset_pct),
        "风扇偏移已变化，请重新调整"
    );
    let pct = pct as u8;
    let raise_quiet = current.current_mode == FAN_MODE_NOISELESS && pct > expected.offset_pct;
    ensure!(
        !allow_mode_change || raise_quiet,
        "当前风扇状态不适用寂静提速，请重新调整"
    );
    if pct == expected.offset_pct {
        return Ok(());
    }
    let before = checkpoint::capture(hal, &current, false)?;
    ensure!(
        before.offset() == current.offset_pct,
        "风扇偏移已变化，请重新调整"
    );
    checkpoint::transact(hal, &before, |io| {
        if raise_quiet {
            raise_quiet_offset(io, hal.reviewed_dsdt, &current, pct, allow_mode_change)
        } else {
            write_offset_target(io, hal.reviewed_dsdt, current.offset_slot, pct)
        }
    })
}

pub(crate) fn apply_preset_offset(hal: &Hal, pct: u8) -> Result<()> {
    ensure_manual_allowed(hal)?;
    ensure!(pct <= 100, "风扇偏移范围 0–100%");
    hal.with_dchu(|io| {
        let slot = saved::slot(io)?.context("当前固件未声明分模式风扇偏移记忆")?;
        write_offset_target(io, hal.reviewed_dsdt, Some(slot), pct)
    })
}

fn write_offset_target(io: &Dchu, reviewed_dsdt: bool, slot: Option<usize>, pct: u8) -> Result<()> {
    io.set_fan_offset_verified(reviewed_dsdt, oem_duty_byte(f64::from(pct)))?;
    settings::write_verified(io, 4, &saved::offset(slot, pct), None).map_err(anyhow::Error::msg)
}

fn raise_quiet_offset(
    io: &Dchu,
    reviewed_dsdt: bool,
    current: &FanProfile,
    pct: u8,
    allow_mode_change: bool,
) -> Result<()> {
    let preset = current_mode(io)?;
    let before = FanOutput::read(io, FAN_MODE_NOISELESS, reviewed_dsdt)?;
    let raw = oem_duty_byte(f64::from(pct));
    for mode in [FAN_MODE_NOISELESS, FAN_MODE_AUTO, FAN_MODE_FULL_SPEED] {
        ensure!(current_mode(io)? == preset, "电源预设已变化，请重新调整");
        if mode != FAN_MODE_NOISELESS {
            if !allow_mode_change || !current.available_modes.contains(&mode) {
                continue;
            }
            super::firmware_guard::ensure_idle(io)?;
            boost::ensure_fan_allowed_on(io, boost::FanTarget::Firmware(mode))?;
            io.set_fan_policy_verified(mode, reviewed_dsdt, false)?;
        }
        io.set_fan_offset_verified(reviewed_dsdt, raw)?;
        if !before.confirm_increase(io, mode, reviewed_dsdt)? {
            continue;
        }
        ensure!(
            current_mode(io)? == preset && saved::slot(io)? == current.offset_slot,
            "电源预设或风扇记忆槽已变化，请重新调整"
        );
        ensure!(
            io.read_fan_offset(reviewed_dsdt)? == raw,
            "提速确认期间风扇偏移已变化"
        );
        let mut patches = saved::offset(current.offset_slot, pct);
        if mode != FAN_MODE_NOISELESS {
            patches.extend(saved::mode_at_slot(current.offset_slot, mode));
        }
        return settings::write_verified(io, 4, &patches, None).map_err(anyhow::Error::msg);
    }
    bail!(if allow_mode_change {
        "已允许的固件档位均未确认风扇提速"
    } else {
        "寂静模式下未确认风扇提速"
    });
}

struct FanOutput {
    channels: u8,
    fans: [FanReading; 4],
}

impl FanOutput {
    fn read(io: &Dchu, mode: u8, reviewed_dsdt: bool) -> Result<Self> {
        let info = io.read_fan_info()?;
        let reported = decode_oem_fan_mode(info[14]).map_err(anyhow::Error::msg)?;
        ensure!(
            reported == mode
                || reviewed_dsdt && mode == FAN_MODE_AUTO && reported == FAN_MODE_FIRMWARE_SILENT,
            "提速确认期间风扇档位已变化"
        );
        let channels = fan_channels(&info).context("无法确认风扇通道")?;
        let readings =
            FanReadings::decode(&io.read_package(12)?, channels).context("无法读取实际风扇转速")?;
        Ok(Self {
            channels,
            fans: [readings.cpu, readings.gpu1, readings.gpu2, readings.sys],
        })
    }

    fn confirm_increase(&self, io: &Dchu, mode: u8, reviewed_dsdt: bool) -> Result<bool> {
        let mut previous_increase = false;
        for _ in 0..OUTPUT_SAMPLES {
            let current = Self::read(io, mode, reviewed_dsdt)?;
            ensure!(
                self.channels == current.channels,
                "提速确认期间风扇通道已变化"
            );
            let increased = self.increased(&current);
            if increased && previous_increase {
                return Ok(true);
            }
            previous_increase = increased;
            #[cfg(not(test))]
            std::thread::sleep(std::time::Duration::from_millis(150));
        }
        Ok(false)
    }

    fn increased(&self, current: &Self) -> bool {
        let mut increased = false;
        for (before, after) in self.fans.iter().zip(&current.fans) {
            let Some((rpm, duty)) = before.rpm.zip(before.duty_pct) else {
                continue;
            };
            let Some((actual_rpm, actual_duty)) = after.rpm.zip(after.duty_pct) else {
                return false;
            };
            let tolerance = (rpm * 0.02).max(80.0);
            if actual_rpm < rpm - tolerance || actual_duty < duty {
                return false;
            }
            increased |= actual_rpm >= rpm + tolerance && actual_duty > duty;
        }
        increased
    }
}
