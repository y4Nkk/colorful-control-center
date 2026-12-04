use super::{OffsetCheckpoint, OffsetResult, read_fields, speed::Speeds};
use crate::{
    fanctl::{
        self, FAN_MODE_AUTO, FAN_MODE_FIRMWARE_SILENT, FAN_MODE_FULL_SPEED, checkpoint, custom,
        firmware_guard, saved,
    },
    hal::{Hal, oem_dchu::Dchu},
    powerctl::mode::{boost, current_mode},
};
use anyhow::{Context, Result, ensure};
use ccc_core::{
    fan::oem_duty_byte,
    msr::with_recovery,
    settings::{self, Patch},
};

struct Trial<'a> {
    hal: &'a Hal,
    before: &'a OffsetCheckpoint,
    preset: u8,
    was_automatic: bool,
    pct: u8,
    mode: Option<u8>,
    original: Vec<Patch>,
    target: Vec<Patch>,
}

#[derive(Default)]
struct Writes {
    offset: bool,
    mode: bool,
    mode_confirmed: bool,
    saved: usize,
}

pub(super) fn run(
    hal: &Hal,
    before: &OffsetCheckpoint,
    pct: u8,
    change: Option<&custom::ModeRequest>,
    closing: impl Fn() -> bool,
) -> Result<OffsetResult> {
    let trial = Trial::prepare(hal, before, pct, change)?;
    let sample = |started| {
        ensure!(!closing(), "应用正在退出，已停止风扇测速");
        hal.with_dchu(|io| {
            trial.check(io, started)?;
            Speeds::read(io)
        })
    };
    let baseline = Speeds::baseline(|| sample(false))?;
    if !baseline.has_running_fan() {
        return Ok(OffsetResult::Unreached {
            message: "起始转速为 0 RPM，无法计算提速幅度。已保留原设置。".into(),
            can_try_mode: false,
        });
    }
    let mut writes = Writes::default();
    let attempt = (|| -> Result<OffsetResult> {
        ensure!(!closing(), "应用正在退出，已停止风扇试调");
        trial.start(&mut writes)?;
        let from = before.source().offset_pct;
        let (met, after) = baseline.observe(from, pct, || sample(true))?;
        let readings = baseline.describe(&after, from, pct);
        if !met {
            return Ok(OffsetResult::Unreached {
                message: format!("实测转速未达目标。{readings}。"),
                can_try_mode: true,
            });
        }
        ensure!(!closing(), "应用正在退出，已停止风扇试调");
        trial.save(&mut writes)?;
        let applied = match trial.mode {
            Some(FAN_MODE_FULL_SPEED) => "已切换到全速档".to_owned(),
            Some(_) => format!("已切换到自动档，偏移 {pct}%"),
            None => format!("已保存偏移 {pct}%"),
        };
        Ok(OffsetResult::Applied {
            message: format!("{applied}。实测转速已达目标。{readings}"),
        })
    })();
    match attempt {
        Ok(OffsetResult::Unreached {
            message,
            can_try_mode,
        }) => {
            trial
                .restore(&writes)
                .map_err(|e| anyhow::anyhow!("{message}恢复原设置失败：{e:#}"))?;
            Ok(OffsetResult::Unreached {
                message: format!("{message}已恢复原设置。"),
                can_try_mode,
            })
        }
        Err(e) if writes.offset || writes.mode => Err(anyhow::anyhow!(with_recovery(
            format!("{e:#}"),
            trial.restore(&writes).map_err(|e| format!("{e:#}"))
        ))),
        other => other,
    }
}

impl<'a> Trial<'a> {
    fn prepare(
        hal: &'a Hal,
        before: &'a OffsetCheckpoint,
        pct: u8,
        change: Option<&custom::ModeRequest>,
    ) -> Result<Self> {
        let (preset, was_automatic) = hal.with_dchu(|io| {
            Ok((
                current_mode(io)?,
                hal.reviewed_dsdt
                    && matches!(before.mode, FAN_MODE_AUTO | FAN_MODE_FIRMWARE_SILENT)
                    && saved::automatic(io),
            ))
        })?;
        let mode = change.map(|request| request.mode);
        let (mut original, mut target) = if mode == Some(FAN_MODE_FULL_SPEED) {
            (Vec::new(), Vec::new())
        } else {
            (before.fields.clone(), saved::offset(before.slot, pct))
        };
        if let Some(request) = change {
            let current = fanctl::read_firmware_profile(hal)?;
            ensure!(
                current.current_mode == before.mode
                    && request.expected_revision == custom::mode_revision(hal, &current, preset)?,
                "风扇控制来源已变化，请重新调整"
            );
            ensure!(
                request.custom_revision.is_none()
                    && matches!(request.mode, FAN_MODE_AUTO | FAN_MODE_FULL_SPEED)
                    && request.mode != current.selected_mode
                    && current.available_modes.contains(&request.mode),
                "所选档位不适用于本次提速"
            );
            boost::ensure_fan_allowed(hal, boost::FanTarget::Firmware(request.mode))?;
            let mode_fields = saved::mode_at_slot(before.slot, request.mode);
            original.extend(hal.with_dchu(|io| {
                before.check_owner(io)?;
                fanctl::ensure_preset(io, preset)?;
                read_fields(io, &mode_fields)
            })?);
            target.extend(mode_fields);
        }
        Ok(Self {
            hal,
            before,
            preset,
            was_automatic,
            pct,
            mode,
            original,
            target,
        })
    }

    fn raw(&self) -> u8 {
        if self.mode == Some(FAN_MODE_FULL_SPEED) {
            self.before.raw
        } else {
            oem_duty_byte(f64::from(self.pct))
        }
    }

    fn check_preset(&self, io: &Dchu) -> Result<()> {
        firmware_guard::ensure_idle(io)?;
        fanctl::ensure_preset(io, self.preset)?;
        ensure!(saved::slot(io)? == self.before.slot, "风扇偏移记忆槽已变化");
        Ok(())
    }

    fn original_mode(&self, actual: u8) -> bool {
        actual == self.before.mode
            || self.was_automatic && matches!(actual, FAN_MODE_AUTO | FAN_MODE_FIRMWARE_SILENT)
    }

    fn target_mode(&self, io: &Dchu, actual: u8) -> bool {
        match self.mode {
            None => self.original_mode(actual) && (!self.was_automatic || saved::automatic(io)),
            Some(mode) => {
                actual == mode
                    || self.hal.reviewed_dsdt
                        && mode == FAN_MODE_AUTO
                        && actual == FAN_MODE_FIRMWARE_SILENT
            }
        }
    }

    fn check(&self, io: &Dchu, started: bool) -> Result<()> {
        self.check_preset(io)?;
        let mode = io.read_fan_mode()?;
        ensure!(
            if started {
                self.target_mode(io, mode)
            } else {
                self.original_mode(mode) && (!self.was_automatic || saved::automatic(io))
            },
            "测速期间风扇档位已变化"
        );
        let raw = if started { self.raw() } else { self.before.raw };
        ensure!(
            io.read_fan_offset(self.hal.reviewed_dsdt)? == raw,
            "测速期间风扇偏移已变化"
        );
        Ok(())
    }

    fn start(&self, writes: &mut Writes) -> Result<()> {
        self.hal.with_dchu(|io| {
            self.check(io, false)?;
            ensure!(
                read_fields(io, &self.original)? == self.original,
                "风扇保存值已变化，请重新读取"
            );
            if let Some(mode) = self.mode {
                boost::ensure_fan_allowed_on(io, boost::FanTarget::Firmware(mode))?;
            }
            if self.raw() != self.before.raw {
                writes.offset = true;
                io.set_fan_offset_verified(self.hal.reviewed_dsdt, self.raw())?;
            }
            if let Some(mode) = self.mode {
                self.check_preset(io)?;
                ensure!(self.original_mode(io.read_fan_mode()?), "风扇档位已变化");
                writes.mode = true;
                io.set_fan_policy_verified(mode, self.hal.reviewed_dsdt, false)?;
                writes.mode_confirmed = true;
            }
            self.check(io, true)
        })
    }

    fn save(&self, writes: &mut Writes) -> Result<()> {
        self.hal.with_dchu(|io| {
            for (original, target) in self.original.iter().zip(&self.target) {
                self.check(io, true)?;
                ensure!(
                    io.read_settings(4, original.offset as i32, original.data.len())?
                        == original.data,
                    "风扇保存值已变化，请重新读取"
                );
                writes.saved += 1;
                settings::write_verified(io, 4, std::slice::from_ref(target), None)
                    .map_err(anyhow::Error::msg)?;
            }
            self.check(io, true)?;
            ensure!(
                read_fields(io, &self.target)? == self.target,
                "保存后的风扇设置回读与目标不一致"
            );
            Ok(())
        })
    }

    fn check_recovery_owner(&self, io: &Dchu, writes: &Writes) -> Result<()> {
        self.check_preset(io)?;
        match io.read_fan_mode() {
            Ok(actual) => ensure!(
                self.original_mode(actual) || writes.mode && self.target_mode(io, actual),
                "风扇档位被其他操作修改，停止恢复"
            ),
            Err(_) if writes.mode && !writes.mode_confirmed => (),
            Err(e) => return Err(e),
        }
        let raw = io.read_fan_offset(self.hal.reviewed_dsdt)?;
        ensure!(
            raw == self.before.raw || writes.offset && raw == self.raw(),
            "风扇偏移被其他操作修改，停止恢复"
        );
        Ok(())
    }

    fn restore(&self, writes: &Writes) -> Result<()> {
        self.hal.with_dchu(|io| {
            let check = || self.check_recovery_owner(io, writes);
            check()?;
            let mut errors = Vec::new();
            if writes.mode
                && let Err(e) =
                    checkpoint::restore_policy(self.hal, io, self.before.mode, &self.original)
            {
                errors.push(format!("恢复即时风扇策略：{e:#}"));
            }
            for (original, target) in self.original.iter().zip(&self.target).take(writes.saved) {
                let restore = || -> Result<()> {
                    check()?;
                    let data = io.read_settings(4, original.offset as i32, original.data.len())?;
                    if data == original.data {
                        return Ok(());
                    }
                    ensure!(data == target.data, "保存字段被其他操作修改");
                    settings::write_verified(io, 4, std::slice::from_ref(original), None)
                        .map_err(anyhow::Error::msg)
                };
                if let Err(e) =
                    restore().with_context(|| format!("恢复保存字段 {}", original.offset))
                {
                    errors.push(format!("{e:#}"));
                }
            }
            errors.extend(checkpoint::restore_settings_and_offset(
                io,
                self.hal.reviewed_dsdt,
                &[],
                writes.offset.then_some(self.before.raw),
                check,
            ));
            ensure!(errors.is_empty(), "{}", errors.join("；"));
            self.check_preset(io)?;
            ensure!(
                self.original_mode(io.read_fan_mode()?)
                    && io.read_fan_offset(self.hal.reviewed_dsdt)? == self.before.raw
                    && read_fields(io, &self.original[..writes.saved])?
                        == self.original[..writes.saved],
                "恢复后的风扇档位、偏移或保存值与原设置不一致"
            );
            Ok(())
        })
    }
}
