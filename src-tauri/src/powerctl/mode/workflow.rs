use super::*;
use crate::fanctl;
use anyhow::Context;
mod failure;
mod storage;
pub(super) use failure::Failure;
pub(crate) use storage::{RecoveryPreview, StoredModeSnapshot};

#[derive(Clone, PartialEq)]
pub struct Snapshot {
    pub(super) core: CoreSnapshot,
    pub(super) fan: fanctl::FanCheckpoint,
    system: Option<system::Snapshot>,
    pub(super) energy: Option<energy::State>,
    pub(super) links: Option<links::Initial>,
}
pub struct Plan {
    pub target: Target,
    pub(super) before: Snapshot,
    pub(super) preferences: [u8; 2],
    pub(super) options: Option<boost::Values>,
    pub(super) options_revision: Option<String>,
    entry: Entry,
    attempted: std::cell::Cell<bool>,
}
#[derive(Clone, Copy)]
enum Entry {
    Selection,
    Supply {
        activate_plan: bool,
    },
    Options {
        target: CoreSnapshot,
        fan: Option<fanctl::ModePolicy>,
        remember_quiet: bool,
    },
}
impl Entry {
    fn remembers_ac(self) -> bool {
        matches!(self, Self::Selection)
    }
    fn activates_plan(self) -> bool {
        match self {
            Self::Supply { activate_plan } => activate_plan,
            _ => true,
        }
    }
}
#[derive(Default)]
struct Progress {
    wrote: bool,
    effects_started: bool,
}

#[cfg(test)]
pub fn checkpoint(hal: &Hal, wanted: u8) -> Result<Plan> {
    checkpoint_for_profile(hal, wanted, None)
}
pub(crate) fn checkpoint_for_profile(
    hal: &Hal,
    wanted: u8,
    options: Option<&boost::Values>,
) -> Result<Plan> {
    prepare(hal, wanted, options, Entry::Selection)
}
pub(crate) fn checkpoint_for_supply(hal: &Hal, wanted: u8, activate_plan: bool) -> Result<Plan> {
    prepare(hal, wanted, None, Entry::Supply { activate_plan })
}
pub(super) fn checkpoint_options(
    hal: &Hal,
    target: CoreSnapshot,
    fan: Option<u8>,
    remember_quiet: bool,
) -> Result<Plan> {
    let fan = fan.map(|mode| {
        let saved = if target.mode == 3 && mode == fanctl::FAN_MODE_NOISELESS {
            fanctl::FAN_MODE_AUTO
        } else {
            mode
        };
        fanctl::ModePolicy::explicit(mode, saved, None)
    });
    prepare(
        hal,
        target.mode,
        None,
        Entry::Options {
            target,
            fan,
            remember_quiet,
        },
    )
}
fn prepare(hal: &Hal, wanted: u8, options: Option<&boost::Values>, entry: Entry) -> Result<Plan> {
    hal.ensure_mode_change_allowed()?;
    fanctl::ensure_manual_allowed(hal)?;
    let (core, target, preferences, energy) = configured(hal, wanted, options, entry)?;
    if target.dtt
        && (!matches!(entry, Entry::Options { .. })
            || preferences != core.preferences
            || target.command() != core.command)
    {
        boost::require_driver(hal)?;
    }
    let options_revision = options.map(|_| boost::revision(hal)).transpose()?;
    if !matches!(entry, Entry::Options { fan: None, .. }) {
        validate_fan_policy(hal, target.fan, target.turbo)?;
    }
    let fan = fan_checkpoint(hal, core.mode, entry)?;
    if !matches!(entry, Entry::Options { .. })
        && target.fan.offset_pct().is_some()
        && fan.offset().is_none()
    {
        bail!("无法确认切换前的 EC 风扇偏移");
    }
    let system = system::capture(hal.system_power.as_ref(), &target)?;
    Ok(Plan {
        target,
        before: Snapshot {
            core,
            fan,
            system,
            energy,
            links: None,
        },
        preferences,
        options: options.cloned(),
        options_revision,
        entry,
        attempted: std::cell::Cell::new(false),
    })
}

fn validate_fan_policy(hal: &Hal, fan: fanctl::ModePolicy, turbo: bool) -> Result<()> {
    fan.validate()?;
    fan.validate_turbo(turbo)?;
    if let Some(mode) = fan.mode() {
        let profile = fanctl::read_profile(hal).context("预检明确风扇档位")?;
        if !profile.available_modes.contains(&mode) {
            bail!("原厂预设风扇档位未被当前固件声明支持");
        }
        if mode == fanctl::FAN_MODE_CUSTOM {
            fanctl::validate_custom_table(hal, &profile)?;
        }
    }
    Ok(())
}

fn fan_checkpoint(hal: &Hal, mode: u8, entry: Entry) -> Result<fanctl::FanCheckpoint> {
    let mut checkpoint = fanctl::checkpoint(hal, true).context("读取切换前的风扇状态")?;
    if mode == 3
        && matches!(
            entry,
            Entry::Options {
                fan: Some(_),
                remember_quiet: true,
                ..
            }
        )
    {
        let quiet = hal.with_dchu(|io| {
            let caps = io.read_bios_capabilities(0, 22)?;
            fanctl::supports_noiseless(&caps)
                .then(|| fanctl::saved::entertainment_quiet(io))
                .transpose()
        })?;
        if let Some(enabled) = quiet {
            checkpoint.remember_entertainment_quiet(enabled);
        }
    }
    Ok(checkpoint)
}

impl Plan {
    pub(super) fn option_fan(&self) -> Option<fanctl::ModePolicy> {
        match self.entry {
            Entry::Options { fan, .. } => fan,
            _ => None,
        }
    }

    pub(super) fn remember(&self, hal: &Hal) -> Result<()> {
        let mut recovery = hal.recovery()?;
        let initial = recovery.oem_mode.get_or_insert_with(|| self.before.clone());
        if initial.core.ac_mode.is_none() {
            initial.core.ac_mode = self.before.core.ac_mode;
        }
        if initial.energy.is_none() {
            initial.energy = self.before.energy;
        }
        if let Some(enabled) = self.before.fan.entertainment_quiet() {
            initial.fan.remember_entertainment_quiet(enabled);
        }
        if let Some(before) = &self.before.system {
            if let Some(system) = &mut initial.system {
                system.merge(before);
            } else {
                initial.system = Some(before.clone());
            }
        }
        Ok(())
    }
    pub(super) fn review(&self, hal: &Hal) -> Result<()> {
        let (core, target, preferences, energy) =
            configured(hal, self.target.mode, self.options.as_ref(), self.entry)?;
        if core != self.before.core
            || target != self.target
            || preferences != self.preferences
            || energy != self.before.energy
        {
            bail!("原厂模式、选项或联动已变化，请重新预览");
        }
        if let Some(expected) = &self.options_revision {
            if boost::revision(hal)? != *expected {
                bail!("性能选项或驱动已变化，请重新预览");
            }
        }
        if self.target.dtt
            && (!matches!(self.entry, Entry::Options { .. })
                || preferences != core.preferences
                || target.command() != core.command)
        {
            boost::require_driver(hal)?;
        }
        if fan_checkpoint(hal, core.mode, self.entry)? != self.before.fan {
            bail!("模式恢复所需的风扇状态已变化，请重新预览");
        }
        if !matches!(self.entry, Entry::Options { fan: None, .. }) {
            validate_fan_policy(hal, self.target.fan, self.target.turbo)?;
        }
        system::review(hal.system_power.as_ref(), &self.before.system, &self.target)
    }
    #[cfg(test)]
    pub fn execute(&self, hal: &Hal) -> Result<()> {
        self.execute_guarded(hal, &mut || Ok(()))
    }
    #[cfg(test)]
    pub(crate) fn execute_guarded(
        &self,
        hal: &Hal,
        permit: &mut dyn FnMut() -> Result<()>,
    ) -> Result<()> {
        self.execute_linked(
            hal,
            permit,
            &mut |_| Ok(()),
            &mut |_| Ok(()),
            &mut || Ok(()),
        )
        .map_err(|failure| anyhow!("{failure}"))
    }
    // 调用方许可可以读取设备，必须在 DCHU 锁外执行。
    pub(super) fn execute_linked(
        &self,
        hal: &Hal,
        permit: &mut dyn FnMut() -> Result<()>,
        after_mode: &mut dyn FnMut(&mut dyn FnMut() -> Result<()>) -> Result<()>,
        after_energy: &mut dyn FnMut(&mut dyn FnMut() -> Result<()>) -> Result<()>,
        compensate: &mut dyn FnMut() -> Result<()>,
    ) -> Result<(), Failure> {
        self.reset_attempted();
        hal.ensure_mode_change_allowed()?;
        fanctl::ensure_manual_allowed(hal)?;
        self.review(hal)?;
        permit()?;
        let previous_baseline = hal.recovery()?.oem_mode.clone();
        self.remember(hal)?;
        let mut progress = Progress::default();
        let result = self.execute_stages(hal, permit, after_mode, after_energy, &mut progress);
        self.attempted.set(progress.wrote);
        if let Err(error) = result {
            let mut failure = Failure::from(error);
            if progress.effects_started {
                failure.record_recovery("模式关联设置", compensate());
            }
            if progress.wrote {
                failure.record_recovery("预设及关联设置", recover_snapshot(hal, &self.before));
            } else {
                failure.record_error(
                    "恢复记录",
                    hal.recovery()
                        .map(|mut state| state.oem_mode = previous_baseline),
                );
            }
            return Err(failure);
        }
        Ok(())
    }
    pub(crate) fn attempted(&self) -> bool {
        self.attempted.get()
    }
    pub(super) fn reset_attempted(&self) {
        self.attempted.set(false);
    }
    fn execute_stages(
        &self,
        hal: &Hal,
        permit: &mut dyn FnMut() -> Result<()>,
        after_mode: &mut dyn FnMut(&mut dyn FnMut() -> Result<()>) -> Result<()>,
        after_energy: &mut dyn FnMut(&mut dyn FnMut() -> Result<()>) -> Result<()>,
        progress: &mut Progress,
    ) -> Result<()> {
        permit()?;
        progress.wrote = self.before.fan.software_curves().is_some();
        fanctl::software::stop_safely(hal)?;
        let automatic_handoff = if self.target.turbo {
            permit()?;
            fanctl::handoff_for_turbo(hal, &mut progress.wrote)?
        } else {
            false
        };
        if self.preferences != self.before.core.preferences {
            permit()?;
            hal.with_dchu(|io| {
                progress.wrote = true;
                boost::write_saved(io, self.preferences)
            })?;
        }
        write_core(hal, &self.target, permit, &mut progress.wrote)?;
        permit()?;
        progress.effects_started = true;
        after_mode(permit)?;
        energy::apply(hal, self.before.energy, self.target.energy, permit)?;
        after_energy(permit)?;
        system::apply(
            hal.system_power.as_ref(),
            &self.before.system,
            &self.target,
            permit,
        )?;
        permit()?;
        fanctl::apply_preset_policy(hal, self.target.fan, automatic_handoff)?;
        if let Some(offset) = self.target.fan.offset_pct() {
            permit()?;
            fanctl::apply_preset_offset(hal, offset).context("应用预设风扇加速偏移")?;
        }
        Ok(())
    }
    pub fn restore(&self, hal: &Hal) -> Result<()> {
        recover_snapshot(hal, &self.before)
    }
}

#[cfg(test)]
#[path = "workflow/ac_tests.rs"]
mod ac_tests;
#[cfg(test)]
#[path = "workflow/energy_tests.rs"]
mod energy_tests;
#[cfg(test)]
#[path = "workflow/linked_tests.rs"]
mod linked_tests;

fn configured(
    hal: &Hal,
    wanted: u8,
    options: Option<&boost::Values>,
    entry: Entry,
) -> Result<(CoreSnapshot, Target, [u8; 2], Option<energy::State>)> {
    hal.with_dchu(|io| {
        let core = capture(io, entry.remembers_ac())?;
        let energy = if matches!(entry, Entry::Options { .. }) {
            None
        } else {
            Some(energy::read(io, hal.reviewed_dsdt)?)
        };
        let (preferences, selected_options, fan) = match entry {
            Entry::Options { target, fan, .. } => {
                if core.mode != target.mode {
                    bail!("当前模式已变化，请重新预览");
                }
                let bits = [
                    u8::from(target.command & 0x40 != 0),
                    u8::from(target.command & 0x80 != 0),
                ];
                (target.preferences, bits, fan)
            }
            _ => {
                let preferences = boost::profile_preferences(io, core.preferences, options)?;
                (preferences, preferences, None)
            }
        };
        let mut target =
            policy::target_for(io, wanted, entry.activates_plan(), energy, selected_options)?;
        target.ac_mode = entry.remembers_ac().then_some(wanted);
        if let Some(fan) = fan {
            target.fan = fan;
        }
        Ok((core, target, preferences, energy))
    })
}

pub(super) fn restore_snapshot(hal: &Hal, before: &Snapshot) -> Result<()> {
    energy::review_restore(hal, before.energy)?;
    recover_snapshot(hal, before)
}
fn recover_snapshot(hal: &Hal, before: &Snapshot) -> Result<()> {
    hal.ensure_mode_change_allowed()?;
    fanctl::ensure_manual_allowed(hal)?;
    let current_energy = energy::review_restore(hal, before.energy);
    // 模式先恢复，风扇快照最后恢复；系统恢复的失败不跳过其他域。
    let mut errors = Vec::new();
    let core = boost::prepare_recovery(hal, before.core, &mut false)
        .and_then(|()| hal.with_dchu(|io| recover(io, before.core)));
    for (name, result) in [
        ("OEM 模式", core),
        (
            "EnergyStar",
            current_energy
                .and_then(|current| energy::apply(hal, current, before.energy, &mut || Ok(()))),
        ),
        (
            "Windows 电源策略",
            system::restore(hal.system_power.as_ref(), &before.system),
        ),
        ("关联风扇", fanctl::restore_checkpoint(hal, &before.fan)),
    ] {
        if let Err(error) = result {
            errors.push(format!("{name}：{error:#}"));
        }
    }
    if !errors.is_empty() {
        bail!(errors.join("；"));
    }
    Ok(())
}
#[cfg(test)]
pub fn apply_preview(hal: &Hal, expected: &Target) -> Result<()> {
    let plan = checkpoint(hal, expected.mode)?;
    if plan.target != *expected {
        bail!("模式联动已变化，请重新读取并确认");
    }
    plan.execute(hal)
}
pub fn restore_checkpoint(hal: &Hal, plan: &Plan) -> Result<()> {
    plan.restore(hal)
}
