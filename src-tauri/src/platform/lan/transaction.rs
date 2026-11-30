use super::model::*;
use anyhow::{Context, Result, bail, ensure};
use std::collections::BTreeSet;

pub trait Io {
    fn inspect(&self, instance: &str) -> Result<Device>;
    fn write(&self, identity: &Identity, changes: &[Change]) -> Result<()>;
}

#[derive(Clone, Debug, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Plan {
    pub expected: Device,
    pub changes: Vec<Change>,
}

impl Plan {
    pub fn validate(&self) -> Result<()> {
        self.expected.validate()?;
        ensure!(
            (1..=FIELDS.len()).contains(&self.changes.len()),
            "网卡写集为空或过大"
        );
        let mut fields = BTreeSet::new();
        for change in &self.changes {
            ensure!(
                fields.insert(change.field)
                    && Some(change.before) == self.expected.values[&change.field]
                    && change.before != change.target,
                "网卡写集含重复、不可用或已过期设置"
            );
        }
        Ok(())
    }
}

#[derive(Default)]
pub struct Touched(pub Vec<Field>);
impl Touched {
    pub fn dirty(&self) -> bool {
        !self.0.is_empty()
    }
}

fn inspect(io: &impl Io, identity: &Identity) -> Result<Device> {
    let current = io.inspect(&identity.instance)?;
    ensure!(&current.identity == identity, "网卡或驱动身份已变化");
    Ok(current)
}

fn confirm(io: &impl Io, plan: &Plan) -> Result<()> {
    let actual = inspect(io, &plan.expected.identity)?;
    ensure!(
        plan.changes
            .iter()
            .all(|change| actual.values[&change.field] == Some(change.target)),
        "网卡重载后电源设置回读不一致"
    );
    Ok(())
}

pub fn execute(
    io: &impl Io,
    plan: &Plan,
    touched: &mut Touched,
    remember: impl FnOnce() -> Result<()>,
) -> Result<()> {
    plan.validate()?;
    let identity = &plan.expected.identity;
    ensure!(
        inspect(io, identity)? == plan.expected,
        "网卡设备或设置已变化，请重新预览"
    );
    remember()?;
    touched
        .0
        .extend(plan.changes.iter().map(|change| change.field));
    let result = io
        .write(identity, &plan.changes)
        .and_then(|()| confirm(io, plan));
    if let Err(error) = result {
        let recovery = rollback(io, plan, touched);
        bail!(
            "网卡设置失败：{error:#}；{}",
            if let Err(error) = recovery {
                format!("补偿失败：{error:#}")
            } else {
                "已核对或恢复本次前态".into()
            }
        );
    }
    Ok(())
}

pub fn rollback(io: &impl Io, plan: &Plan, touched: &mut Touched) -> Result<()> {
    if !touched.dirty() {
        return Ok(());
    }
    let identity = &plan.expected.identity;
    let mut failures = Vec::new();
    let current = inspect(io, identity)?;
    let mut reverse = Vec::new();
    for &field in touched.0.iter().rev() {
        let change = plan
            .changes
            .iter()
            .find(|change| change.field == field)
            .context("网卡恢复范围异常")?;
        match current.values[&field] {
            Some(value) if value == change.before => {}
            Some(value) if value == change.target => reverse.push(Change {
                field,
                before: value,
                target: change.before,
            }),
            _ => failures.push(format!("{}已变化，保留实际设置", field.name())),
        }
    }
    if !reverse.is_empty() {
        if let Err(error) = io.write(identity, &reverse) {
            failures.push(format!("重载网卡：{error:#}"));
        }
    }
    let actual = inspect(io, identity)?;
    touched.0.retain(|field| {
        plan.changes
            .iter()
            .any(|change| change.field == *field && actual.values[field] != Some(change.before))
    });
    if touched.dirty() && failures.is_empty() {
        failures.push("恢复设置回读不一致".into());
    }
    ensure!(failures.is_empty(), "{}", failures.join("；"));
    Ok(())
}
