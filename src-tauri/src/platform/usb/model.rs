use super::*;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Targets {
    pub ac: Option<bool>,
    pub dc: Option<bool>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Request {
    pub expected_revision: String,
    pub values: Targets,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PlanState {
    pub id: SchemeId,
    pub ac: Option<bool>,
    pub dc: Option<bool>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Target {
    pub plans: Vec<PlanState>,
}

impl Target {
    pub fn validate(&self) -> Result<()> {
        let ids: BTreeSet<_> = self.plans.iter().map(|plan| plan.id).collect();
        ensure!(
            !self.plans.is_empty() && ids.len() == self.plans.len(),
            "外设接口休眠档案的电源计划为空或重复"
        );
        ensure!(
            self.plans
                .iter()
                .all(|plan| plan.ac.is_some() || plan.dc.is_some()),
            "外设接口休眠档案的电源计划没有目标字段"
        );
        Ok(())
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Initial {
    pub id: SchemeId,
    pub name: String,
    pub values: Targets,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Profile {
    pub revision: String,
    pub plan_name: String,
    pub active_values: Targets,
    pub ac_blocked_reason: Option<String>,
    pub dc_blocked_reason: Option<String>,
    pub initial: Vec<Initial>,
    pub restore_blocked_reason: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub(super) struct Frame {
    pub active: SchemeId,
    pub plans: BTreeMap<SchemeId, [u32; 2]>,
}

pub(super) type Baseline = BTreeMap<SchemeId, Targets>;

#[derive(Clone, Copy)]
pub(crate) struct Change {
    pub id: SchemeId,
    pub ac: bool,
    pub before: u32,
    pub target: u32,
}

impl Frame {
    pub fn revision(&self, baseline: &Baseline) -> Result<String> {
        Ok(format!(
            "{:x}",
            Sha256::digest(serde_json::to_vec(&(self, baseline))?)
        ))
    }

    pub fn review(&self, baseline: &Baseline, expected: &str) -> Result<()> {
        ensure!(
            self.revision(baseline)? == expected,
            "电源计划、休眠设置或恢复记录已变化，请重新读取后调整"
        );
        Ok(())
    }

    pub fn changes(&self, target: &Targets) -> Result<Vec<Change>> {
        self.changes_for(&Target {
            plans: vec![PlanState {
                id: self.active,
                ac: target.ac,
                dc: target.dc,
            }],
        })
    }

    pub fn profile_target(&self) -> Target {
        Target {
            plans: self
                .plans
                .iter()
                .filter_map(|(&id, &[ac, dc])| {
                    let (ac, dc) = (flag(ac), flag(dc));
                    (ac.is_some() || dc.is_some()).then_some(PlanState { id, ac, dc })
                })
                .collect(),
        }
    }

    pub fn changes_for(&self, target: &Target) -> Result<Vec<Change>> {
        target.validate()?;
        let mut changes = Vec::new();
        for plan in &target.plans {
            let current = self.plans.get(&plan.id).with_context(|| {
                format!(
                    "电源计划 {} 不存在或无法读取外设接口休眠设置",
                    String::from(plan.id)
                )
            })?;
            for (index, desired) in [plan.ac, plan.dc].into_iter().enumerate() {
                if let Some(desired) = desired {
                    ensure!(
                        current[index] <= 1,
                        "外设接口休眠的当前设置未知，无法确认后恢复"
                    );
                    if current[index] != u32::from(desired) {
                        changes.push(Change {
                            id: plan.id,
                            ac: index == 0,
                            before: current[index],
                            target: u32::from(desired),
                        });
                    }
                }
            }
        }
        Ok(changes)
    }

    pub fn initial_changes(&self, baseline: &Baseline) -> Result<Vec<Change>> {
        self.changes_for(&Target {
            plans: baseline
                .iter()
                .map(|(&id, values)| PlanState {
                    id,
                    ac: values.ac,
                    dc: values.dc,
                })
                .collect(),
        })
    }
}

pub(super) fn flag(raw: u32) -> Option<bool> {
    match raw {
        0 => Some(false),
        1 => Some(true),
        _ => None,
    }
}
