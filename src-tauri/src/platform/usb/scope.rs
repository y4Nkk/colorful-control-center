use super::*;
use std::sync::MutexGuard;

pub(crate) struct Scope<'a> {
    controller: &'a Controller,
    _guard: MutexGuard<'a, ()>,
}

pub(crate) struct Plan {
    before: Frame,
    baseline: Baseline,
    changes: Vec<Change>,
    active_after_mode: SchemeId,
}

impl Controller {
    pub(crate) fn scope(&self) -> Result<Scope<'_>> {
        Ok(Scope {
            controller: self,
            _guard: self
                .mutation
                .lock()
                .map_err(|_| anyhow!("外设接口休眠事务状态异常"))?,
        })
    }

    pub(super) fn with_io<T>(&self, hal: &Hal, f: impl FnOnce(&dyn Io) -> Result<T>) -> Result<T> {
        #[cfg(test)]
        {
            let _ = hal;
            f(self
                .io
                .as_deref()
                .context("隔离外设接口休眠控制器未注入系统接口")?)
        }
        #[cfg(not(test))]
        f(&Native(hal))
    }

    #[cfg(test)]
    pub(crate) fn test(io: std::sync::Arc<dyn Io + Send + Sync>) -> Self {
        let temp = tempfile::tempdir().unwrap();
        let mut controller = Self::new(temp.path().join("usb-recovery.json"));
        controller.io = Some(io);
        controller._temp = Some(temp);
        controller
    }
}

impl Scope<'_> {
    pub fn capture(&self, hal: &Hal) -> Result<Option<Target>> {
        self.controller.with_io(hal, |io| {
            let (frame, _) = read_frame(io.power())?;
            let target = frame.profile_target();
            ensure!(
                frame.plans.is_empty() || !target.plans.is_empty(),
                "外设接口休眠档案没有已知目标字段"
            );
            Ok((!target.plans.is_empty()).then_some(target))
        })
    }

    pub fn prepare(
        &self,
        hal: &Hal,
        target: &Target,
        active_after_mode: Option<u128>,
    ) -> Result<Plan> {
        hal.ensure_mode_change_allowed()?;
        self.controller.with_io(hal, |io| {
            let power = io.power();
            let (mut before, _) = read_frame(power)?;
            let active_after_mode = active_after_mode.map(SchemeId).unwrap_or(before.active);
            ensure!(
                power.schemes()?.contains(&active_after_mode.0),
                "模式目标的电源计划不存在"
            );
            before.active = active_after_mode;
            let changes = before.changes_for(target)?;
            transaction::preflight(io, &before, &changes)?;
            Ok(Plan {
                before,
                changes,
                active_after_mode,
                baseline: store::read(&self.controller.path)?,
            })
        })
    }

    pub fn execute(&mut self, hal: &Hal, plan: &Plan, touched: &mut Vec<Change>) -> Result<()> {
        hal.ensure_mode_change_allowed()?;
        self.controller.with_io(hal, |io| {
            let (current, _) = read_frame(io.power())?;
            ensure!(
                current == plan.before && current.active == plan.active_after_mode,
                "外设接口休眠涉及的电源计划或设置已变化，未应用档案"
            );
            transaction::preflight(io, &current, &plan.changes)?;
            store::remember(&self.controller.path, &plan.baseline, &plan.changes)?;
            transaction::execute(io, &current, &plan.changes, touched)
        })
    }

    pub fn rollback(&self, hal: &Hal, touched: &[Change]) -> Result<()> {
        hal.ensure_mode_change_allowed()?;
        self.controller.with_io(hal, |io| {
            io.ensure_write()?;
            transaction::compensate(io.power(), touched)
        })
    }
}
