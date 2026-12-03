use super::*;

pub(super) fn apply(
    io: &dyn Io,
    before: bool,
    enabled: bool,
    mut permit: impl FnMut() -> Result<()>,
) -> Result<()> {
    permit()?;
    if io.current()? != before {
        bail!("飞行模式前态已变化，未执行请求");
    }
    if before == enabled {
        return Ok(());
    }
    permit()?;
    let result = match io.set(enabled) {
        Ok(()) => io.observed(enabled, &mut permit),
        Err(error) if io.current().is_ok_and(|actual| actual == before) => return Err(error),
        Err(error) => Err(error),
    };
    if let Err(error) = result {
        let restore = io
            .set(before)
            .and_then(|()| io.observed(before, &mut || Ok(())));
        return Err(anyhow!(ccc_core::msr::with_recovery(
            format!("{error:#}"),
            restore.map_err(|error| format!("{error:#}")),
        )));
    }
    Ok(())
}
