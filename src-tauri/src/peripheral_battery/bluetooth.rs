use std::future::IntoFuture;
use std::time::Duration;

use anyhow::{Context, Result, ensure};
use tokio::time::{Instant, timeout, timeout_at};
use windows::Devices::Bluetooth::GenericAttributeProfile::{
    GattCharacteristicUuids, GattCommunicationStatus, GattServiceUuids,
};
use windows::Devices::Bluetooth::{
    BluetoothCacheMode, BluetoothConnectionStatus, BluetoothDevice, BluetoothLEDevice,
};
use windows::Devices::Enumeration::{DeviceInformation, DeviceInformationCollection};
use windows::Storage::Streams::DataReader;
use windows::core::HSTRING;

use super::{Battery, Connection, Device};

const SCAN_TIMEOUT: Duration = Duration::from_secs(3);
const READING_BUDGET: Duration = Duration::from_secs(8);
const DEVICE_TIMEOUT: Duration = Duration::from_secs(4);

pub(super) async fn classic() -> Result<Vec<Device>> {
    let selector = BluetoothDevice::GetDeviceSelectorFromConnectionStatus(
        BluetoothConnectionStatus::Connected,
    )?;
    let devices = enumerate(&selector).await?;
    Ok(devices
        .into_iter()
        .filter_map(|info| {
            let id = info.Id().ok()?;
            Some(snapshot(
                &info,
                format!("classic:{id}"),
                Battery::unavailable("设备未提供电量读数"),
            ))
        })
        .collect())
}

pub(super) async fn low_energy() -> Result<Vec<Device>> {
    let selector = BluetoothLEDevice::GetDeviceSelectorFromConnectionStatus(
        BluetoothConnectionStatus::Connected,
    )?;
    let devices: Vec<_> = enumerate(&selector).await?.into_iter().collect();
    let deadline = Instant::now() + READING_BUDGET;
    let mut snapshots = Vec::new();
    for info in devices {
        let Ok(id) = info.Id() else { continue };
        let device_deadline = deadline.min(Instant::now() + DEVICE_TIMEOUT);
        let reading = if Instant::now() < device_deadline {
            timeout_at(device_deadline, read_battery(&id)).await.ok()
        } else {
            None
        };
        let battery = match reading {
            Some(Ok(Some(battery))) => battery,
            Some(Ok(None)) => Battery::unavailable("设备未提供蓝牙电量"),
            Some(Err(error)) => Battery::unavailable(format!("无法读取蓝牙电量（{error:#}）")),
            None => Battery::unavailable("蓝牙电量读取超时"),
        };
        snapshots.push(snapshot(&info, format!("ble:{id}"), battery));
    }
    Ok(snapshots)
}

async fn enumerate(selector: &HSTRING) -> Result<DeviceInformationCollection> {
    let operation = DeviceInformation::FindAllAsyncAqsFilter(selector)?;
    Ok(timeout(SCAN_TIMEOUT, operation.into_future())
        .await
        .context("枚举超时")??)
}

fn snapshot(info: &DeviceInformation, id: String, battery: Battery) -> Device {
    let name = info.Name().map(|name| name.to_string()).unwrap_or_default();
    let name = match name.trim() {
        "" => "未知蓝牙设备".into(),
        name => name.into(),
    };
    Device {
        id,
        name,
        connection: Connection::Bluetooth,
        battery,
    }
}

async fn read_battery(id: &HSTRING) -> Result<Option<Battery>> {
    let device = BluetoothLEDevice::FromIdAsync(id)?.into_future().await?;
    let service_uuid = GattServiceUuids::Battery()?;
    let characteristic_uuid = GattCharacteristicUuids::BatteryLevel()?;
    let services = device
        .GetGattServicesForUuidAsync(service_uuid)?
        .into_future()
        .await?;
    check_status(services.Status()?)?;
    let services: Vec<_> = services.Services()?.into_iter().collect();
    for service in services {
        let characteristics = service
            .GetCharacteristicsForUuidAsync(characteristic_uuid)?
            .into_future()
            .await?;
        check_status(characteristics.Status()?)?;
        let Some(characteristic) = characteristics.Characteristics()?.into_iter().next() else {
            continue;
        };
        let reading = characteristic
            .ReadValueWithCacheModeAsync(BluetoothCacheMode::Uncached)?
            .into_future()
            .await?;
        check_status(reading.Status()?)?;
        let data = DataReader::FromBuffer(&reading.Value()?)?;
        ensure!(data.UnconsumedBufferLength()? == 1, "电量报告长度异常");
        let value = data.ReadByte()?;
        let battery = Battery::from_percent(value, None).context("电量超出百分比范围")?;
        return Ok(Some(battery));
    }
    Ok(None)
}

fn check_status(status: GattCommunicationStatus) -> Result<()> {
    match status {
        GattCommunicationStatus::Success => Ok(()),
        GattCommunicationStatus::Unreachable => anyhow::bail!("设备不可达"),
        GattCommunicationStatus::AccessDenied => anyhow::bail!("系统拒绝访问设备"),
        _ => anyhow::bail!("GATT 状态 {}", status.0),
    }
}
