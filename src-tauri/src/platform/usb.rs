//! Windows 外设接口按需休眠设置与原值恢复。
use crate::hal::{
    Hal,
    power_plan::{PowerAccess, SchemeId},
};
use anyhow::{Context, Result, anyhow, ensure};
use std::{
    collections::{BTreeMap, BTreeSet},
    path::PathBuf,
    sync::Mutex,
};
#[path = "usb/model.rs"]
mod model;
#[path = "usb/scope.rs"]
mod scope;
#[path = "usb/store.rs"]
mod store;
#[cfg(test)]
#[path = "usb/tests.rs"]
mod tests;
#[path = "usb/transaction.rs"]
mod transaction;
pub(crate) use model::Change;
use model::{Baseline, Frame, Initial, Targets};
pub use model::{Profile, Request, Target};
pub(crate) use scope::{Plan, Scope};

pub(crate) trait Io {
    fn power(&self) -> &dyn PowerAccess;
    fn ensure_write(&self) -> Result<()>;
}

fn read_frame(power: &dyn PowerAccess) -> Result<(Frame, Option<String>)> {
    let schemes = power.schemes()?;
    ensure!(
        schemes.iter().collect::<BTreeSet<_>>().len() == schemes.len(),
        "Windows 返回的电源计划重复"
    );
    let active = SchemeId(power.active()?);
    ensure!(
        schemes.contains(&active.0),
        "活动计划与已枚举计划不一致，请重新读取"
    );
    let mut plans = BTreeMap::new();
    let mut active_issue = None;
    for id in schemes {
        match power.usb(id) {
            Ok(values) => {
                plans.insert(SchemeId(id), values);
            }
            Err(error) if id == active.0 => active_issue = Some(format!("{error:#}")),
            Err(_) => {}
        }
    }
    transaction::active_matches(power, active)?;
    Ok((Frame { active, plans }, active_issue))
}

fn status(
    io: &dyn Io,
    frame: &Frame,
    baseline: &Baseline,
    active_issue: Option<String>,
) -> Result<Profile> {
    let power = io.power();
    let saved = frame.plans.get(&frame.active).copied();
    let active_values = saved.map_or_else(Targets::default, |[ac, dc]| Targets {
        ac: model::flag(ac),
        dc: model::flag(dc),
    });
    let common = active_issue.or_else(|| {
        io.ensure_write()
            .and_then(|()| power.check_active_scheme_write())
            .err()
            .map(|error| format!("{error:#}"))
    });
    let blocked = |value: Option<bool>, ac| {
        common.clone().or_else(|| {
            if value.is_none() {
                return Some("Windows 未报告可恢复的当前设置".into());
            }
            power
                .check_usb_write(ac)
                .err()
                .map(|error| format!("{error:#}"))
        })
    };
    let restore_blocked_reason = if baseline.is_empty() {
        None
    } else {
        frame
            .initial_changes(baseline)
            .and_then(|changes| transaction::preflight(io, frame, &changes))
            .err()
            .map(|error| format!("{error:#}"))
    };
    Ok(Profile {
        revision: frame.revision(baseline)?,
        plan_name: power.scheme_name(frame.active.0)?,
        ac_blocked_reason: blocked(active_values.ac, true),
        dc_blocked_reason: blocked(active_values.dc, false),
        active_values,
        initial: baseline
            .iter()
            .map(|(&id, values)| Initial {
                id,
                name: power.scheme_name(id.0).unwrap_or_else(|_| id.into()),
                values: values.clone(),
            })
            .collect(),
        restore_blocked_reason,
    })
}

#[cfg(not(test))]
struct Native<'a>(&'a Hal);

#[cfg(not(test))]
impl Io for Native<'_> {
    fn power(&self) -> &dyn PowerAccess {
        self.0.system_power.as_ref()
    }

    fn ensure_write(&self) -> Result<()> {
        self.0
            .ensure_mode_change_allowed()
            .context("电池校准期间不能修改外设接口休眠设置")
    }
}

pub struct Controller {
    path: PathBuf,
    mutation: Mutex<()>,
    #[cfg(test)]
    io: Option<std::sync::Arc<dyn Io + Send + Sync>>,
    #[cfg(test)]
    _temp: Option<tempfile::TempDir>,
}

impl Controller {
    pub fn new(path: PathBuf) -> Self {
        Self {
            path,
            mutation: Mutex::new(()),
            #[cfg(test)]
            io: None,
            #[cfg(test)]
            _temp: None,
        }
    }

    pub fn read(&self, hal: &Hal) -> Result<Profile> {
        let _scope = self.scope()?;
        let _gate = hal.begin_write()?;
        self.with_io(hal, |io| {
            let (frame, issue) = read_frame(io.power())?;
            status(io, &frame, &store::read(&self.path)?, issue)
        })
    }

    pub fn apply(&self, hal: &Hal, request: &Request) -> Result<()> {
        let _scope = self.scope()?;
        let _gate = hal.begin_write()?;
        self.with_io(hal, |io| {
            let (frame, _) = read_frame(io.power())?;
            let baseline = store::read(&self.path)?;
            frame.review(&baseline, &request.expected_revision)?;
            let changes = frame.changes(&request.values)?;
            transaction::preflight(io, &frame, &changes)?;
            store::remember(&self.path, &baseline, &changes)?;
            transaction::execute(io, &frame, &changes, &mut Vec::new())
        })
    }

    pub fn restore(&self, hal: &Hal, expected: &str) -> Result<()> {
        let _scope = self.scope()?;
        let _gate = hal.begin_write()?;
        self.with_io(hal, |io| {
            let (frame, _) = read_frame(io.power())?;
            let baseline = store::read(&self.path)?;
            frame.review(&baseline, expected)?;
            let changes = frame.initial_changes(&baseline)?;
            transaction::execute(io, &frame, &changes, &mut Vec::new())?;
            store::save(&self.path, &baseline, &Baseline::new())
        })
    }
}
