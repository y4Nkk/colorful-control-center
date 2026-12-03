use super::MAX_SAMPLE_INTERVAL;
use std::mem::offset_of;
use windows_sys::Win32::System::Power::{
    EMI_CHANNEL_V2, EMI_METADATA_V2, EmiMeasurementUnitPicowattHours,
};

#[derive(Clone, Copy)]
struct Counter {
    picowatt_hours: u64,
    time_100ns: u64,
}

impl Counter {
    fn watts_to(self, current: Self) -> Option<f64> {
        let elapsed = current.time_100ns.checked_sub(self.time_100ns)?;
        let energy = current.picowatt_hours.checked_sub(self.picowatt_hours)?;
        if elapsed == 0 || u128::from(elapsed) > MAX_SAMPLE_INTERVAL.as_nanos() / 100 {
            return None;
        }
        // One picowatt-hour per 100 ns is 0.036 watts.
        Some(energy as f64 / elapsed as f64 * 0.036)
    }
}

fn field<const N: usize>(bytes: &[u8], start: usize) -> Option<[u8; N]> {
    bytes.get(start..start + N)?.try_into().ok()
}

fn package_channel(metadata: &[u8]) -> Option<(usize, usize)> {
    let count = usize::from(u16::from_le_bytes(field(
        metadata,
        offset_of!(EMI_METADATA_V2, ChannelCount),
    )?));
    let mut remaining = metadata.get(offset_of!(EMI_METADATA_V2, Channels)..)?;
    let mut package = None;
    for index in 0..count {
        let unit = i32::from_le_bytes(field(
            remaining,
            offset_of!(EMI_CHANNEL_V2, MeasurementUnit),
        )?);
        let size = usize::from(u16::from_le_bytes(field(
            remaining,
            offset_of!(EMI_CHANNEL_V2, ChannelNameSize),
        )?));
        let (name, rest) = remaining
            .get(offset_of!(EMI_CHANNEL_V2, ChannelName)..)?
            .split_at_checked(size)?;
        if size < 2 || size % 2 != 0 || !name.ends_with(&[0, 0]) {
            return None;
        }
        let is_package = unit == EmiMeasurementUnitPicowattHours
            && name[..size - 2]
                .chunks_exact(2)
                .map(|pair| u16::from_le_bytes([pair[0], pair[1]]))
                .take_while(|character| *character != 0)
                .eq("RAPL_Package0_PKG".encode_utf16());
        if is_package {
            if package.is_some() {
                return None;
            }
            package = Some(index);
        }
        remaining = rest;
    }
    Some((count, package?))
}

#[cfg(not(test))]
pub(super) use native::Meter;

#[cfg(not(test))]
mod native {
    use super::*;
    use anyhow::{Context, Result, bail, ensure};
    use std::os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle};
    use std::ptr::{null, null_mut};
    use windows_sys::Win32::{
        Devices::DeviceAndDriverInstallation::{
            CM_GET_DEVICE_INTERFACE_LIST_PRESENT, CM_Get_Device_Interface_List_SizeW,
            CM_Get_Device_Interface_ListW, CR_BUFFER_SMALL, CR_SUCCESS,
        },
        Foundation::{GENERIC_READ, INVALID_HANDLE_VALUE},
        Storage::FileSystem::{CreateFileW, FILE_SHARE_READ, FILE_SHARE_WRITE, OPEN_EXISTING},
        System::{
            IO::DeviceIoControl,
            Power::{
                EMI_CHANNEL_MEASUREMENT_DATA, EMI_METADATA_SIZE, EMI_VERSION, EMI_VERSION_V2,
                GUID_DEVICE_ENERGY_METER, IOCTL_EMI_GET_MEASUREMENT, IOCTL_EMI_GET_METADATA,
                IOCTL_EMI_GET_METADATA_SIZE, IOCTL_EMI_GET_VERSION,
            },
        },
    };

    const MAX_DISCOVERY_BUFFER: u32 = 64 * 1024;
    const MEASUREMENT_SIZE: usize = size_of::<EMI_CHANNEL_MEASUREMENT_DATA>();

    pub(in crate::hal::cpu_package_power) struct Meter {
        handle: OwnedHandle,
        buffer: Vec<u8>,
        channel_offset: usize,
        previous: Counter,
    }

    impl Meter {
        pub(in crate::hal::cpu_package_power) fn discover() -> Result<Option<Self>> {
            let paths = interface_paths()?;
            let mut selected = None;
            let mut failure = None;
            for path in paths
                .split_inclusive(|value| *value == 0)
                .take_while(|path| path.len() > 1)
            {
                if path.last() != Some(&0) {
                    break;
                }
                match Self::open(path) {
                    Ok(Some(meter)) => {
                        ensure!(selected.is_none(), "Windows EMI 报告了多个 CPU 封装通道");
                        selected = Some(meter);
                    }
                    Ok(None) => (),
                    Err(error) => failure = Some(error),
                }
            }
            match (selected, failure) {
                (None, Some(error)) => Err(error),
                (selected, _) => Ok(selected),
            }
        }

        fn open(path: &[u16]) -> Result<Option<Self>> {
            let handle = unsafe {
                CreateFileW(
                    path.as_ptr(),
                    GENERIC_READ,
                    FILE_SHARE_READ | FILE_SHARE_WRITE,
                    null(),
                    OPEN_EXISTING,
                    0,
                    null_mut(),
                )
            };
            if handle == INVALID_HANDLE_VALUE {
                return Err(std::io::Error::last_os_error()).context("打开 Windows EMI 失败");
            }
            let handle = unsafe { OwnedHandle::from_raw_handle(handle) };
            let mut version = [0; size_of::<EMI_VERSION>()];
            query(&handle, IOCTL_EMI_GET_VERSION, &mut version)?;
            if u32::from(u16::from_le_bytes(version)) != EMI_VERSION_V2 {
                return Ok(None);
            }
            let mut size = [0; size_of::<EMI_METADATA_SIZE>()];
            query(&handle, IOCTL_EMI_GET_METADATA_SIZE, &mut size)?;
            let size = u32::from_le_bytes(size);
            ensure!(
                (1..=MAX_DISCOVERY_BUFFER).contains(&size),
                "Windows EMI 元数据长度无效"
            );
            let mut metadata = vec![0; size as usize];
            query(&handle, IOCTL_EMI_GET_METADATA, &mut metadata)?;
            let Some((count, index)) = package_channel(&metadata) else {
                return Ok(None);
            };
            let channel_offset = index * MEASUREMENT_SIZE;
            let mut buffer = vec![0; count * MEASUREMENT_SIZE];
            let previous = read_counter(&handle, &mut buffer, channel_offset)?;
            Ok(Some(Self {
                handle,
                buffer,
                channel_offset,
                previous,
            }))
        }

        pub(in crate::hal::cpu_package_power) fn read(&mut self) -> Result<Option<f64>> {
            let current = read_counter(&self.handle, &mut self.buffer, self.channel_offset)?;
            Ok(std::mem::replace(&mut self.previous, current).watts_to(current))
        }
    }

    fn interface_paths() -> Result<Vec<u16>> {
        let flags = CM_GET_DEVICE_INTERFACE_LIST_PRESENT;
        for _ in 0..2 {
            let mut size = 0;
            let status = unsafe {
                CM_Get_Device_Interface_List_SizeW(
                    &mut size,
                    &GUID_DEVICE_ENERGY_METER,
                    null(),
                    flags,
                )
            };
            ensure!(
                status == CR_SUCCESS,
                "查询 Windows EMI 设备列表长度失败（{status:#x}）"
            );
            ensure!(
                (1..=MAX_DISCOVERY_BUFFER).contains(&size),
                "Windows EMI 设备列表长度无效"
            );
            let mut paths = vec![0; size as usize];
            let status = unsafe {
                CM_Get_Device_Interface_ListW(
                    &GUID_DEVICE_ENERGY_METER,
                    null(),
                    paths.as_mut_ptr(),
                    size,
                    flags,
                )
            };
            if status != CR_BUFFER_SMALL {
                ensure!(
                    status == CR_SUCCESS,
                    "读取 Windows EMI 设备列表失败（{status:#x}）"
                );
                return Ok(paths);
            }
        }
        bail!("Windows EMI 设备列表在查询期间变化")
    }

    fn read_counter(handle: &OwnedHandle, buffer: &mut [u8], offset: usize) -> Result<Counter> {
        query(handle, IOCTL_EMI_GET_MEASUREMENT, buffer)?;
        let energy = field(
            buffer,
            offset + offset_of!(EMI_CHANNEL_MEASUREMENT_DATA, AbsoluteEnergy),
        );
        let time = field(
            buffer,
            offset + offset_of!(EMI_CHANNEL_MEASUREMENT_DATA, AbsoluteTime),
        );
        Ok(Counter {
            picowatt_hours: u64::from_le_bytes(energy.context("Windows EMI 缺少能量计数")?),
            time_100ns: u64::from_le_bytes(time.context("Windows EMI 缺少采样时间")?),
        })
    }

    fn query(handle: &OwnedHandle, code: u32, buffer: &mut [u8]) -> Result<()> {
        let mut returned = 0;
        let ok = unsafe {
            DeviceIoControl(
                handle.as_raw_handle(),
                code,
                null(),
                0,
                buffer.as_mut_ptr().cast(),
                buffer.len() as u32,
                &mut returned,
                null_mut(),
            )
        };
        if ok == 0 {
            return Err(std::io::Error::last_os_error())
                .with_context(|| format!("Windows EMI 查询失败（{code:#x}）"));
        }
        ensure!(
            returned as usize == buffer.len(),
            "Windows EMI 查询返回长度无效（{code:#x}）"
        );
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn metadata(channels: &[(i32, &str)], name_capacity: usize) -> Vec<u8> {
        let mut result = vec![0; 68];
        result[66..68].copy_from_slice(&(channels.len() as u16).to_le_bytes());
        for (unit, name) in channels {
            let mut name: Vec<_> = name
                .encode_utf16()
                .chain([0])
                .flat_map(u16::to_le_bytes)
                .collect();
            name.resize(name.len().max(name_capacity), 0);
            result.extend(unit.to_le_bytes());
            result.extend((name.len() as u16).to_le_bytes());
            result.extend(name);
        }
        result
    }

    #[test]
    fn selects_only_the_unique_package_channel_in_picowatt_hours() {
        let package = (0, "RAPL_Package0_PKG");
        let dram = (0, "RAPL_Package0_DRAM");
        let channels = [dram, package, (0, "RAPL_Package0_PP0")];
        let bytes = metadata(&channels, 0);
        assert_eq!(package_channel(&bytes), Some((3, 1)));
        assert_eq!(package_channel(&metadata(&channels, 100)), Some((3, 1)));
        assert_eq!(package_channel(&bytes[..bytes.len() - 1]), None);
        assert_eq!(package_channel(&metadata(&[dram, (1, package.1)], 0)), None);
        assert_eq!(package_channel(&metadata(&[package, package], 0)), None);
    }

    #[test]
    fn derives_watts_from_two_driver_timestamps_and_discards_invalid_intervals() {
        let sample = |picowatt_hours, time_100ns| Counter {
            picowatt_hours,
            time_100ns,
        };
        let baseline = sample(100, 10_000_000);
        let watts = baseline
            .watts_to(sample(4_000_000_100, 15_000_000))
            .unwrap();
        assert!((watts - 28.8).abs() < 1e-9);
        assert_eq!(baseline.watts_to(sample(100, 15_000_000)), Some(0.0));
        assert_eq!(baseline.watts_to(sample(99, 15_000_000)), None);
        assert_eq!(baseline.watts_to(sample(101, 10_000_000)), None);
        assert_eq!(baseline.watts_to(sample(101, 9_999_999)), None);
        assert_eq!(baseline.watts_to(sample(101, 40_000_001)), None);
    }
}
