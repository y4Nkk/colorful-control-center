use crate::hal::{Hal, oem_dchu::Dchu};
use anyhow::{Context, Result, bail, ensure};

/// 空闲时返回固件是否支持自动除尘。
pub(super) fn ensure_idle(io: &Dchu) -> Result<bool> {
    match io.firmware_fan_cycle_running()? {
        Some(true) => bail!("固件正在除尘，请等待结束后再调整风扇或电源模式"),
        Some(false) => Ok(true),
        None => Ok(false),
    }
}
pub(super) fn ensure_software_control_allowed(hal: &Hal) -> Result<()> {
    hal.with_dchu(|io| {
        let supports_fan_cycle = ensure_idle(io)?;
        if !supports_fan_cycle {
            return Ok(());
        }
        let schedule = io.read_settings(4, 81, 5).context("无法读取固件除尘计划")?;
        match schedule[0] {
            0 => bail!("尚未确认固件已关闭定时及唤醒除尘，暂不能启用软件风扇曲线"),
            1 if schedule[2] <= 23 => {}
            _ => bail!("固件除尘计划格式未确认，暂不能启用软件风扇曲线"),
        }
        // 低 7 位是执行日，高位是系统唤醒时执行。
        ensure!(
            schedule[1] == 0,
            "固件已启用定时或唤醒除尘，暂不能启用软件风扇曲线"
        );
        Ok(())
    })
}
