use super::*;

pub(super) fn active_matches(power: &dyn PowerAccess, expected: SchemeId) -> Result<()> {
    ensure!(
        power.active()? == expected.0,
        "活动电源计划已变化，请重新读取"
    );
    Ok(())
}

pub(super) fn preflight(io: &dyn Io, before: &Frame, changes: &[Change]) -> Result<()> {
    if changes.is_empty() {
        return Ok(());
    }
    io.ensure_write()?;
    let power = io.power();
    for ac in [true, false] {
        if changes.iter().any(|change| change.ac == ac) {
            power.check_usb_write(ac)?;
        }
    }
    if changes.iter().any(|change| change.id == before.active) {
        power.check_active_scheme_write()?;
    }
    Ok(())
}

fn set(power: &dyn PowerAccess, change: &Change, value: u32) -> Result<()> {
    power.set_usb(change.id.0, change.ac, value)?;
    ensure!(
        power.usb(change.id.0)?[usize::from(!change.ac)] == value,
        "外设接口按需休眠写后回读不一致"
    );
    Ok(())
}

fn reload(power: &dyn PowerAccess, active: SchemeId, changes: &[Change]) -> Result<()> {
    active_matches(power, active)?;
    if changes.iter().any(|change| change.id == active) {
        power.activate(active.0)?;
        active_matches(power, active)?;
    }
    Ok(())
}

pub(super) fn compensate(power: &dyn PowerAccess, attempted: &[Change]) -> Result<()> {
    if attempted.is_empty() {
        return Ok(());
    }
    let mut errors = Vec::new();
    for change in attempted.iter().rev() {
        let result = (|| {
            let actual = power.usb(change.id.0)?[usize::from(!change.ac)];
            if actual != change.before {
                ensure!(actual == change.target, "设置已被其他程序修改，保留新的值");
                set(power, change, change.before)?;
            }
            Ok(())
        })();
        if let Err(error) = result {
            errors.push(format!("电源计划 {}：{error:#}", String::from(change.id)));
        }
    }
    if let Err(error) = power
        .active()
        .and_then(|id| reload(power, SchemeId(id), attempted))
    {
        errors.push(format!("重载活动计划：{error:#}"));
    }
    ensure!(errors.is_empty(), "{}", errors.join("；"));
    Ok(())
}

pub(super) fn execute(
    io: &dyn Io,
    before: &Frame,
    changes: &[Change],
    attempted: &mut Vec<Change>,
) -> Result<()> {
    preflight(io, before, changes)?;
    if changes.is_empty() {
        return Ok(());
    }
    let power = io.power();
    let result: Result<()> = (|| {
        for change in changes {
            active_matches(power, before.active)?;
            ensure!(
                power.usb(change.id.0)?[usize::from(!change.ac)] == change.before,
                "外设接口休眠设置已被其他程序修改"
            );
            attempted.push(*change);
            set(power, change, change.target)?;
        }
        reload(power, before.active, changes)
    })();
    if let Err(error) = result {
        let recovery = compensate(power, attempted);
        if recovery.is_ok() {
            attempted.clear();
        }
        return Err(anyhow!(
            "{}",
            ccc_core::msr::with_recovery(
                format!("外设接口按需休眠应用失败：{error:#}"),
                recovery.map_err(|error| format!("{error:#}"))
            )
        ));
    }
    Ok(())
}
