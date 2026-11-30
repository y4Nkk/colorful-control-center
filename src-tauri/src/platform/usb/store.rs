use super::{Baseline, Change};
use anyhow::{Context, Result, ensure};
use std::{io::ErrorKind, path::Path};

pub(super) fn read(path: &Path) -> Result<Baseline> {
    let bytes = match std::fs::read(path) {
        Ok(bytes) => bytes,
        Err(error) if error.kind() == ErrorKind::NotFound => return Ok(Baseline::new()),
        Err(error) => return Err(error).context("读取外设接口休眠恢复记录"),
    };
    let record: Baseline = serde_json::from_slice(&bytes).context("外设接口休眠恢复记录无效")?;
    ensure!(
        record
            .values()
            .all(|value| value.ac.is_some() || value.dc.is_some()),
        "外设接口休眠恢复记录缺少原值"
    );
    Ok(record)
}

pub(super) fn save(path: &Path, expected: &Baseline, next: &Baseline) -> Result<()> {
    ensure!(
        read(path)? == *expected,
        "外设接口休眠恢复记录已被其他程序修改"
    );
    if next != expected {
        crate::storage::write(path, &serde_json::to_vec_pretty(next)?)
            .context("保存外设接口休眠恢复记录")?;
    }
    Ok(())
}

pub(super) fn remember(path: &Path, before: &Baseline, changes: &[Change]) -> Result<()> {
    let mut next = before.clone();
    for change in changes {
        let values = next.entry(change.id).or_default();
        let value = if change.ac {
            &mut values.ac
        } else {
            &mut values.dc
        };
        value.get_or_insert(change.before == 1);
    }
    save(path, before, &next)
}
