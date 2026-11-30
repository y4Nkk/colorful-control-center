//! 电池容量和充放电状态来自 Windows 电池报告。
use anyhow::Result;
use serde::Serialize;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Report {
    status: Option<Status>,
    design_mwh: Option<u32>,
    full_mwh: Option<u32>,
    remaining_mwh: Option<u32>,
    charge_rate_mw: Option<i32>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
enum Status {
    NotPresent,
    Discharging,
    Idle,
    Charging,
}

pub(crate) fn read() -> Result<Report> {
    use windows::Devices::Power::Battery;
    use windows::Foundation::IReference;
    use windows::System::Power::BatteryStatus;

    let battery = Battery::AggregateBattery()?;
    let report = battery.GetReport()?;
    let status = match report.Status()? {
        BatteryStatus::NotPresent => Some(Status::NotPresent),
        BatteryStatus::Discharging => Some(Status::Discharging),
        BatteryStatus::Idle => Some(Status::Idle),
        BatteryStatus::Charging => Some(Status::Charging),
        _ => None,
    };
    let value = |field: windows::core::Result<IReference<i32>>| field.ok()?.Value().ok();
    let capacity = |field| value(field).and_then(|value| u32::try_from(value).ok());
    Ok(Report {
        status,
        design_mwh: capacity(report.DesignCapacityInMilliwattHours()),
        full_mwh: capacity(report.FullChargeCapacityInMilliwattHours()),
        remaining_mwh: capacity(report.RemainingCapacityInMilliwattHours()),
        charge_rate_mw: value(report.ChargeRateInMilliwatts()),
    })
}
