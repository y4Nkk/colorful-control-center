use std::{
    fs::{File, OpenOptions},
    os::windows::{fs::OpenOptionsExt, io::AsRawHandle},
};

use anyhow::{Context, Result, ensure};
use hidapi::{DeviceInfo, HidDevice};
use windows_sys::Win32::{
    Devices::HumanInterfaceDevice::*,
    Storage::FileSystem::{FILE_SHARE_READ, FILE_SHARE_WRITE},
};

const BATTERY_USAGE_PAGE: u16 = 0x85;
const RELATIVE_STATE_OF_CHARGE: u16 = 0x64;

use super::Battery;

struct ReportDescriptor {
    handle: File,
    data: PHIDP_PREPARSED_DATA,
}

impl Drop for ReportDescriptor {
    fn drop(&mut self) {
        // SAFETY: Windows allocated this descriptor for the opened HID collection.
        unsafe { HidD_FreePreparsedData(self.data) };
    }
}

pub(super) fn read(device: &HidDevice, info: &DeviceInfo) -> Result<Option<Battery>> {
    let path = info.path().to_str().context("无效的 HID 接口路径")?;
    let descriptor_handle = OpenOptions::new()
        .access_mode(0)
        .share_mode(FILE_SHARE_READ | FILE_SHARE_WRITE)
        .open(path)
        .context("无法打开 HID 描述符")?;
    let mut data = 0;
    // SAFETY: the handle and out pointer remain valid for this call.
    let prepared = unsafe { HidD_GetPreparsedData(descriptor_handle.as_raw_handle(), &mut data) };
    ensure!(prepared && data != 0, "无法读取 HID 描述符");
    let descriptor = ReportDescriptor {
        handle: descriptor_handle,
        data,
    };
    let mut caps = HIDP_CAPS::default();
    // SAFETY: the descriptor is held live and caps points to initialized storage.
    let status = unsafe { HidP_GetCaps(descriptor.data, &mut caps) };
    ensure!(status == HIDP_STATUS_SUCCESS, "无法读取 HID 报告能力");

    let reports = [
        (
            HidP_Feature,
            caps.FeatureReportByteLength,
            caps.NumberFeatureValueCaps,
        ),
        (
            HidP_Input,
            caps.InputReportByteLength,
            caps.NumberInputValueCaps,
        ),
    ];
    for (kind, length, capacity) in reports {
        if let Some(battery) = read_report(device, &descriptor, kind, length, capacity) {
            return Ok(Some(battery));
        }
    }
    Ok(None)
}

fn read_report(
    device: &HidDevice,
    descriptor: &ReportDescriptor,
    kind: HIDP_REPORT_TYPE,
    length: u16,
    capacity: u16,
) -> Option<Battery> {
    if length == 0 || capacity == 0 {
        return None;
    }
    let mut values = vec![HIDP_VALUE_CAPS::default(); usize::from(capacity)];
    let mut count = capacity;
    // SAFETY: the output array contains count entries and the descriptor remains valid.
    let status = unsafe {
        HidP_GetSpecificValueCaps(
            kind,
            BATTERY_USAGE_PAGE,
            0,
            RELATIVE_STATE_OF_CHARGE,
            values.as_mut_ptr(),
            &mut count,
            descriptor.data,
        )
    };
    if status != HIDP_STATUS_SUCCESS {
        return None;
    }
    let mut report = vec![0; usize::from(length)];
    for value in values.iter().take(usize::from(count)) {
        report.fill(0);
        report[0] = value.ReportID;
        let received = if kind == HidP_Feature {
            device
                .get_feature_report(&mut report)
                .is_ok_and(|size| size == report.len())
        } else {
            // SAFETY: report matches the input report length and contains the requested report ID.
            unsafe {
                HidD_GetInputReport(
                    descriptor.handle.as_raw_handle(),
                    report.as_mut_ptr().cast(),
                    u32::from(length),
                )
            }
        };
        if !received {
            continue;
        }
        let mut percent = 0;
        // SAFETY: report has the byte length declared for this HID report type.
        let status = unsafe {
            HidP_GetUsageValue(
                kind,
                BATTERY_USAGE_PAGE,
                value.LinkCollection,
                RELATIVE_STATE_OF_CHARGE,
                &mut percent,
                descriptor.data,
                report.as_ptr(),
                u32::from(length),
            )
        };
        if status == HIDP_STATUS_SUCCESS {
            if let Some(battery) = u8::try_from(percent)
                .ok()
                .and_then(|percent| Battery::from_percent(percent, None))
            {
                return Some(battery);
            }
        }
    }
    None
}
