use crate::hal::{
    Hal,
    power_plan::{PowerAccess, SchemeId},
};
use anyhow::{Result, bail, ensure};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

#[cfg(test)]
pub(super) mod tests;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Profile {
    pub(crate) revision: String,
    pub(super) active_id: SchemeId,
    plans: Vec<Plan>,
    pub(crate) blocked_reason: Option<String>,
}

impl Profile {
    pub(crate) fn contains(&self, id: SchemeId) -> bool {
        self.plans.iter().any(|plan| plan.id == id)
    }
}

#[derive(Serialize)]
struct Plan {
    id: SchemeId,
    name: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct Request {
    expected_revision: String,
    target_id: SchemeId,
}

pub(super) fn capture(hal: &Hal) -> Result<Profile> {
    let io = hal.system_power.as_ref();
    let mut plans = io
        .schemes()?
        .into_iter()
        .map(|scheme| {
            Ok(Plan {
                id: SchemeId(scheme),
                name: io.scheme_name(scheme)?,
            })
        })
        .collect::<Result<Vec<_>>>()?;
    plans.sort_unstable_by_key(|plan| plan.id);
    let active_id = SchemeId(io.active()?);
    ensure!(
        plans.iter().any(|plan| plan.id == active_id),
        "当前计划不在 Windows 返回的列表中，请重新读取"
    );
    let blocked_reason = hal
        .ensure_mode_change_allowed()
        .and_then(|()| io.check_active_scheme_write())
        .err()
        .map(|error| format!("{error:#}"));
    let revision = format!(
        "{:x}",
        Sha256::digest(serde_json::to_vec(&(active_id, &plans, &blocked_reason))?)
    );
    Ok(Profile {
        revision,
        active_id,
        plans,
        blocked_reason,
    })
}

pub(crate) fn read(hal: &Hal) -> Result<Profile> {
    let _gate = hal.begin_write()?;
    capture(hal)
}

pub(crate) fn apply(hal: &Hal, request: &Request) -> Result<()> {
    let _gate = hal.begin_write()?;
    let current = capture(hal)?;
    if let Some(reason) = current.blocked_reason {
        bail!("{reason}");
    }
    ensure!(
        current.revision == request.expected_revision,
        "电源计划已变化，请重新选择"
    );
    switch(
        hal.system_power.as_ref(),
        current.active_id,
        request.target_id,
    )
}

pub(super) fn switch(io: &dyn PowerAccess, expected: SchemeId, target: SchemeId) -> Result<()> {
    ensure!(io.schemes()?.contains(&target.0), "目标电源计划不存在");
    ensure!(
        SchemeId(io.active()?) == expected,
        "当前电源计划已变化，请重新选择"
    );
    if target != expected {
        io.check_active_scheme_write()?;
        io.activate(target.0)?;
        ensure!(io.active()? == target.0, "电源计划切换后回读不一致");
    }
    Ok(())
}
