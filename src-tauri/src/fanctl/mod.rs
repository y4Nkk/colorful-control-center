//! 固件风扇事务、即时状态及独立进程监护。
mod checkpoint;
pub(crate) mod custom;
mod firmware_guard;
mod offset;
mod policy;
mod profile;
pub mod rpm;
pub(crate) mod saved;
pub mod software;
#[cfg(test)]
mod tests;

use crate::{
    hal::{Hal, oem_dchu::Dchu},
    powerctl::mode::boost::{self, FanTarget},
};
use anyhow::{Context, Result, ensure};
use ccc_core::{
    fan::{OemCurvePoints, oem_fan_mode_bits},
    settings,
};
pub(crate) use checkpoint::StoredCheckpoint;
pub use checkpoint::{FanCheckpoint, checkpoint, restore_checkpoint};
pub(crate) use checkpoint::{
    checkpoint_for_options, preserve_after_mode_command, preserve_option_values,
};
use firmware_guard::ensure_software_control_allowed;
pub(crate) use offset::{OffsetCheckpoint, OffsetResult, set_manual_offset};
pub(crate) use policy::ModePolicy;
pub use profile::{CurveKind, CurvePoints, FanProfile};
pub(crate) use profile::{OffsetSource, supports_noiseless};

pub const FAN_MODE_AUTO: u8 = 0;
pub(crate) const FAN_MODE_FULL_SPEED: u8 = 1;
pub(crate) const FAN_MODE_FIRMWARE_SILENT: u8 = 2;
pub(crate) const FAN_MODE_MAXQ: u8 = 5;
pub const FAN_MODE_CUSTOM: u8 = 6;
pub(crate) const FAN_MODE_NOISELESS: u8 = 8;
pub(crate) const NOISELESS_FAN_LABEL: &str = "寂静模式";

pub(crate) fn ensure_manual_allowed(hal: &Hal) -> Result<()> {
    ensure!(
        !hal.fan_recovery_pending()
            && (!hal.software_fan_release_unverified()? || software::read(hal)?.is_some()),
        "尚未确认风扇已退出软件调速，暂不能修改风扇设置"
    );
    hal.with_dchu(|io| firmware_guard::ensure_idle(io).map(|_| ()))
}

pub(crate) fn offset_supported(
    io: &impl crate::powerctl::mode::ModeIo,
    caps: &[u8],
) -> Result<bool> {
    if rpm::supported(caps) {
        return Ok(false);
    }
    crate::powerctl::mode::feature_flags(io, caps, 96).map(|flags| flags & (1 << 10) == 0)
}

fn is_silent_automatic(mode: u8, reviewed_dsdt: bool, automatic: impl FnOnce() -> bool) -> bool {
    reviewed_dsdt && mode == FAN_MODE_FIRMWARE_SILENT && automatic()
}

pub(crate) fn selected_firmware_mode(io: &Dchu, mode: u8, reviewed_dsdt: bool) -> u8 {
    if is_silent_automatic(mode, reviewed_dsdt, || saved::automatic(io)) {
        FAN_MODE_AUTO
    } else {
        mode
    }
}

pub(crate) fn read_firmware_profile(hal: &Hal) -> Result<FanProfile> {
    hal.with_dchu(|io| {
        let caps = io.read_bios_capabilities(0, 256)?;
        let mut profile = profile::decode(&io.read_fan_info()?, &caps)?;
        if !profile.available_modes.contains(&FAN_MODE_MAXQ)
            && io
                .read_settings(4, 4, 1)
                .is_ok_and(|initial| initial == [FAN_MODE_MAXQ])
        {
            profile.available_modes.push(FAN_MODE_MAXQ);
            profile.available_modes.sort_unstable();
        }
        profile.selected_mode = selected_firmware_mode(io, profile.current_mode, hal.reviewed_dsdt);
        if profile.custom_supported
            && profile.curve_kind == CurveKind::TwoPoint
            && !hal.reviewed_dsdt
        {
            profile.custom_blocked_reason = Some("当前固件未确认两点曲线的原始回读通道。".into());
        }
        profile.offset_blocked_reason = match offset_supported(io, &caps) {
            Ok(true) => offset::read_state(io, hal.reviewed_dsdt, &caps, &mut profile)
                .err()
                .map(|error| format!("{error:#}")),
            Ok(false) => Some("此机型不支持风扇加速偏移。".into()),
            Err(error) => Some(format!("风扇偏移能力未知：{error:#}")),
        };
        Ok(profile)
    })
}

pub fn read_profile(hal: &Hal) -> Result<FanProfile> {
    let mut profile = read_firmware_profile(hal)?;
    if profile.curve_kind == CurveKind::RpmTable && profile.custom_supported {
        match rpm::read(hal) {
            Ok(fans) => profile.rpm_fans = fans,
            Err(error) => {
                let reason = format!("读取十级 RPM 曲线失败：{error:#}");
                profile.curve_read_error = Some(reason.clone());
                profile.custom_blocked_reason = Some(reason);
            }
        }
    }
    profile.safety_status = hal.safety_status();
    profile.software_supported = hal.software_fan_supported()
        && profile.fan_count == 2
        && ["cpu", "gpu1"].iter().all(|id| {
            profile.fans.iter().any(|f| f.present && f.id == *id)
                || profile.rpm_fans.iter().any(|f| f.id == *id)
        });
    profile.software = software::read(hal)?;
    profile.blocked_reason = ensure_manual_allowed(hal).err().map(|e| format!("{e:#}"));
    if profile.custom_supported && profile.custom_blocked_reason.is_none() {
        profile.custom_blocked_reason =
            boost::ensure_fan_allowed(hal, FanTarget::Firmware(FAN_MODE_CUSTOM))
                .err()
                .map(|error| format!("{error:#}"));
    }
    update_offset_availability(&mut profile);
    Ok(profile)
}

fn update_offset_availability(profile: &mut FanProfile) {
    if profile.offset_blocked_reason.is_none() {
        profile.offset_blocked_reason = if let Some(reason) = &profile.blocked_reason {
            Some(reason.clone())
        } else if profile.software.is_some() {
            Some("软件接管期间无法调节加速偏移。".into())
        } else if !matches!(profile.selected_mode, FAN_MODE_AUTO | FAN_MODE_NOISELESS)
            || !profile.available_modes.contains(&profile.selected_mode)
        {
            Some("仅自动或寂静模式可调节加速偏移。".into())
        } else {
            None
        };
    }
}

pub fn validate_mode(mode: u8) -> Result<()> {
    ensure!(oem_fan_mode_bits(mode).is_some(), "不支持此风扇模式");
    Ok(())
}

pub fn validate_curve(hal: &Hal, points: [Option<OemCurvePoints>; 3]) -> Result<()> {
    let current = read_firmware_profile(hal)?;
    profile::prepare(&current, points)?;
    hal.with_dchu(|io| io.read_fan_curve_table(hal.reviewed_dsdt).map(|_| ()))
}

pub(crate) fn validate_custom_table(hal: &Hal, profile: &FanProfile) -> Result<()> {
    ensure!(profile.custom_supported, "固件未声明支持自定义风扇表");
    match profile.curve_kind {
        CurveKind::TwoPoint => {
            hal.with_dchu(|io| io.read_fan_curve_table(hal.reviewed_dsdt).map(|_| ()))
        }
        CurveKind::RpmTable => rpm::checkpoint(hal).map(|_| ()),
    }
}

pub(crate) fn release_on_exit(hal: &Hal) -> Result<()> {
    hal.close_software_fan_session()?;
    let _gate = hal.begin_write()?;
    software::stop_safely(hal)
}

pub fn apply_curve(
    hal: &Hal,
    cpu: Option<OemCurvePoints>,
    gpu1: Option<OemCurvePoints>,
    gpu2: Option<OemCurvePoints>,
) -> Result<()> {
    write_curve(hal, [cpu, gpu1, gpu2], true)
}

pub(crate) fn edit_curve(hal: &Hal, points: [Option<OemCurvePoints>; 3]) -> Result<()> {
    write_curve(hal, points, false)
}

pub(super) fn require_custom_mode(mode: u8) -> Result<()> {
    ensure!(
        mode == FAN_MODE_CUSTOM,
        "请手动选择自定义风扇模式后再应用曲线"
    );
    Ok(())
}

fn write_curve(hal: &Hal, points: [Option<OemCurvePoints>; 3], activate: bool) -> Result<()> {
    ensure_manual_allowed(hal)?;
    let power_mode = hal.with_dchu(|io| crate::powerctl::mode::current_mode(io))?;
    boost::ensure_fan_allowed(hal, FanTarget::Firmware(FAN_MODE_CUSTOM))?;
    let current = read_profile(hal)?;
    if !activate {
        ensure!(current.software.is_none(), "软件风扇正在接管");
        require_custom_mode(current.current_mode)?;
    }
    let updates = profile::prepare(&current, points)?;
    ensure!(
        updates.iter().any(Option::is_some),
        "没有提供要写入的风扇曲线"
    );
    let before = checkpoint::capture(hal, &current, true)?;
    let table = profile::edit_table(before.curve_table()?, &updates);
    let mut patches = profile::page_patches(&updates);
    if !activate {
        return checkpoint::edit_curve_table(hal, power_mode, &before, &table, &patches);
    }
    patches.extend(saved::mode_at_slot(
        hal.with_dchu(|io| preset_slot(io, power_mode))?,
        FAN_MODE_CUSTOM,
    ));
    checkpoint::transact(hal, power_mode, &before, |io| {
        io.write_fan_curve_table(hal.reviewed_dsdt, &table)?;
        ensure_preset(io, power_mode)?;
        io.set_fan_mode_verified(FAN_MODE_CUSTOM)?;
        ensure!(
            io.read_fan_curve_table(hal.reviewed_dsdt)? == table,
            "切换自定义档后曲线回读与目标不一致"
        );
        ensure_preset(io, power_mode)?;
        settings::apply(io, 4, &patches, None).map_err(anyhow::Error::msg)?;
        ensure_preset(io, power_mode)
    })
}

pub fn set_mode(hal: &Hal, mode: u8) -> Result<u8> {
    let power_mode = hal.with_dchu(|io| crate::powerctl::mode::current_mode(io))?;
    set_mode_from(hal, mode, power_mode, &read_firmware_profile(hal)?)
}

pub(super) fn set_mode_from(
    hal: &Hal,
    mode: u8,
    power_mode: u8,
    current: &FanProfile,
) -> Result<u8> {
    ensure_manual_allowed(hal)?;
    hal.with_dchu(|io| ensure_preset(io, power_mode))?;
    let saved = if mode == FAN_MODE_NOISELESS && power_mode == 3 {
        FAN_MODE_AUTO
    } else {
        mode
    };
    let policy = ModePolicy::explicit(mode, saved, None);
    policy.validate()?;
    boost::ensure_fan_allowed(hal, FanTarget::Firmware(mode))?;
    ensure!(
        current.available_modes.contains(&mode),
        "固件未声明支持此风扇模式"
    );
    let curves = if mode == FAN_MODE_CUSTOM {
        validate_custom_table(hal, current)?;
        rpm::preset_curves(hal, power_mode)?
    } else {
        None
    };
    let before = checkpoint::capture(hal, current, mode == FAN_MODE_CUSTOM)?;
    checkpoint::transact(hal, power_mode, &before, |io| {
        write_mode_policy(
            io,
            hal.reviewed_dsdt,
            power_mode,
            policy,
            false,
            curves.as_ref(),
        )
        .with_context(|| format!("写入前 EC 风扇档位 {}", before.mode()))?;
        if mode == FAN_MODE_CUSTOM && current.curve_kind == CurveKind::TwoPoint {
            io.write_fan_curve_table(hal.reviewed_dsdt, &before.curve_table()?)?;
        }
        ensure_preset(io, power_mode)
    })?;
    Ok(mode)
}

pub(crate) fn apply_preset_policy(
    hal: &Hal,
    power_mode: u8,
    policy: ModePolicy,
    automatic_handoff: bool,
) -> Result<()> {
    ensure_manual_allowed(hal)?;
    policy.validate()?;
    if let Some(mode) = policy.mode() {
        boost::ensure_fan_allowed(hal, FanTarget::Firmware(mode))?;
    }
    let curves = policy.reviewed_curves(hal, power_mode)?;
    hal.with_dchu(|io| {
        ensure_preset(io, power_mode)?;
        if policy.mode().is_some() {
            io.wait_preset_fan_mode()
                .context("读取预设切换后的即时风扇档位")?;
        }
        let reviewed_dsdt = hal.reviewed_dsdt;
        let offset_raw = policy
            .offset_pct()
            .map(|pct| {
                let slot =
                    preset_slot(io, power_mode)?.context("当前固件未声明分模式风扇偏移记忆")?;
                offset::write_offset_target(
                    io,
                    reviewed_dsdt,
                    pct,
                    &saved::offset(Some(slot), pct),
                    || ensure_preset(io, power_mode),
                )
                .context("应用预设风扇加速偏移")
            })
            .transpose()?;
        write_mode_policy(
            io,
            reviewed_dsdt,
            power_mode,
            policy,
            automatic_handoff,
            curves.as_ref(),
        )?;
        if let Some(expected) = offset_raw {
            let actual = io
                .read_fan_offset(reviewed_dsdt)
                .context("读取切档后的风扇偏移")?;
            ensure!(
                actual == expected,
                "切换风扇档位后偏移回读为 {actual}，目标为 {expected}"
            );
        }
        ensure_preset(io, power_mode)
    })
}

fn write_mode_policy(
    io: &Dchu,
    reviewed_dsdt: bool,
    power_mode: u8,
    policy: ModePolicy,
    automatic_handoff: bool,
    curves: Option<&rpm::Curves>,
) -> Result<()> {
    ensure_preset(io, power_mode)?;
    let patches = if let Some(mode) = policy.mode() {
        let patches = saved::mode_at_slot(preset_slot(io, power_mode)?, policy.saved_mode());
        let known_automatic =
            reviewed_dsdt && mode == FAN_MODE_AUTO && (automatic_handoff || saved::automatic(io));
        io.set_fan_policy_verified(mode, reviewed_dsdt, known_automatic)
            .context("确认目标风扇策略")?;
        if let Some(curves) = curves {
            rpm::replay(io, power_mode, curves).context("恢复目标预设的 RPM 曲线")?;
        }
        patches
    } else {
        vec![settings::Patch::new(
            saved::MODE_OFFSET,
            [policy.saved_mode()],
        )]
    };
    ensure_preset(io, power_mode)?;
    settings::write_verified(io, 4, &patches, None)
        .map_err(anyhow::Error::msg)
        .context("保存风扇档位")?;
    ensure_preset(io, power_mode)
}

fn ensure_preset(io: &Dchu, expected: u8) -> Result<()> {
    ensure!(
        crate::powerctl::mode::current_mode(io)? == expected,
        "电源预设已变化，请重新读取后再应用风扇设置"
    );
    Ok(())
}

fn preset_slot(io: &Dchu, expected: u8) -> Result<Option<usize>> {
    ensure_preset(io, expected)?;
    saved::keeps_mode(&io.read_bios_capabilities(0, 22)?)
        .then(|| saved::mode_slot(expected))
        .transpose()
}

pub(crate) fn handoff_for_turbo(hal: &Hal, attempted: &mut bool) -> Result<bool> {
    ensure_manual_allowed(hal)?;
    hal.with_dchu(|io| {
        let current = io.read_fan_mode()?;
        if matches!(current, FAN_MODE_CUSTOM | FAN_MODE_NOISELESS) {
            // 先交接即时档位，目标预设随后提交自己的记忆槽。
            *attempted = true;
            io.set_fan_policy_verified(FAN_MODE_AUTO, hal.reviewed_dsdt, false)?;
            return Ok(true);
        }
        Ok(false)
    })
}
