//! 电池容量和充放电状态来自 Windows 电池报告。
use anyhow::Result;
use serde::Serialize;
use windows::{Devices::Power::Battery, Foundation::IReference, System::Power::BatteryStatus};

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

fn value(field: windows::core::Result<IReference<i32>>) -> Option<i32> {
    field.ok()?.Value().ok()
}

pub(crate) fn read() -> Result<Report> {
    let report = Battery::AggregateBattery()?.GetReport()?;
    let state = report.Status()?;
    let status = match state {
        BatteryStatus::NotPresent => Some(Status::NotPresent),
        BatteryStatus::Discharging => Some(Status::Discharging),
        BatteryStatus::Idle => Some(Status::Idle),
        BatteryStatus::Charging => Some(Status::Charging),
        _ => None,
    };
    let capacity = |field| value(field).and_then(|value| u32::try_from(value).ok());
    Ok(Report {
        status,
        design_mwh: capacity(report.DesignCapacityInMilliwattHours()),
        full_mwh: capacity(report.FullChargeCapacityInMilliwattHours()),
        remaining_mwh: capacity(report.RemainingCapacityInMilliwattHours()),
        charge_rate_mw: reported_rate_mw(state, value(report.ChargeRateInMilliwatts())),
    })
}

fn reported_rate_mw(status: BatteryStatus, rate: Option<i32>) -> Option<i32> {
    match (status, rate) {
        (
            BatteryStatus::Charging | BatteryStatus::Discharging | BatteryStatus::Idle,
            Some(rate),
        ) if rate != i32::MIN => Some(rate),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn battery_report_preserves_charge_direction_and_reported_zero() {
        for (status, rate) in [
            (BatteryStatus::Charging, 7_300),
            (BatteryStatus::Discharging, -42_625),
            (BatteryStatus::Idle, 0),
            (BatteryStatus::Charging, 0),
        ] {
            assert_eq!(reported_rate_mw(status, Some(rate)), Some(rate));
        }
    }

    #[test]
    fn battery_report_keeps_unknown_rates_and_missing_batteries_unavailable() {
        for (status, rate) in [
            (BatteryStatus::Idle, None),
            (BatteryStatus::Discharging, Some(i32::MIN)),
            (BatteryStatus::NotPresent, Some(0)),
        ] {
            assert_eq!(reported_rate_mw(status, rate), None);
        }
    }
}
