use super::CpuIdentity;
use std::io::{Error, ErrorKind, Result};
use windows_sys::Win32::{
    Foundation::ERROR_INSUFFICIENT_BUFFER,
    System::{
        Power::{CallNtPowerInformation, PROCESSOR_POWER_INFORMATION, ProcessorInformation},
        SystemInformation::{GetLogicalProcessorInformationEx, RelationProcessorCore},
        Threading::GetActiveProcessorCount,
    },
};

pub(super) fn read(warnings: &mut Vec<String>) -> CpuIdentity {
    let mut cpu = CpuIdentity {
        vendor: "unknown",
        name: None,
        physical_cores: None,
        logical_processors: None,
        base_clock_mhz: None,
        max_clock_mhz: None,
        windows_max_clock_mhz: None,
    };
    identify(&mut cpu);
    match physical_cores() {
        Ok(count) => cpu.physical_cores = Some(count),
        Err(error) => warnings.push(format!("CPU 核心数读取失败：{error}")),
    }
    let logical = unsafe { GetActiveProcessorCount(u16::MAX) };
    if logical > 0 {
        cpu.logical_processors = Some(logical);
        if cpu.base_clock_mhz.is_none() || cpu.max_clock_mhz.is_none() {
            match windows_max_clock(logical) {
                Ok(value) => cpu.windows_max_clock_mhz = value,
                Err(status) => warnings.push(format!("Windows CPU 频率读取失败：0x{status:08X}")),
            }
        }
    } else {
        warnings.push(format!(
            "CPU 逻辑处理器数读取失败：{}",
            Error::last_os_error()
        ));
    }
    cpu
}

fn windows_max_clock(logical: u32) -> std::result::Result<Option<u32>, i32> {
    let mut readings = vec![PROCESSOR_POWER_INFORMATION::default(); logical as usize];
    let status = unsafe {
        CallNtPowerInformation(
            ProcessorInformation,
            std::ptr::null(),
            0,
            readings.as_mut_ptr().cast(),
            size_of_val(readings.as_slice()) as u32,
        )
    };
    if status != 0 {
        return Err(status);
    }
    Ok(highest_reported_clock(&readings))
}

fn highest_reported_clock(readings: &[PROCESSOR_POWER_INFORMATION]) -> Option<u32> {
    readings
        .iter()
        .map(|reading| reading.MaxMhz)
        .filter(|value| *value != 0 && *value != u32::MAX)
        .max()
}

fn identify(cpu: &mut CpuIdentity) {
    #[cfg(target_arch = "x86_64")]
    {
        use std::arch::x86_64::__cpuid;
        let id = __cpuid(0);
        cpu.vendor = decode_vendor(id);
        let mut bytes = Vec::new();
        if __cpuid(0x8000_0000).eax >= 0x8000_0004 {
            for leaf in 0x8000_0002..=0x8000_0004 {
                let info = __cpuid(leaf);
                for register in [info.eax, info.ebx, info.ecx, info.edx] {
                    bytes.extend_from_slice(&register.to_le_bytes());
                }
            }
        }
        let name = String::from_utf8_lossy(&bytes)
            .trim_matches('\0')
            .trim()
            .to_string();
        cpu.name = (!name.is_empty()).then_some(name);
        if cpu.vendor == "intel" {
            let (base, max) = if id.eax >= 0x16 {
                let leaf = __cpuid(0x16);
                (leaf.eax, leaf.ebx)
            } else {
                (0, 0)
            };
            (cpu.base_clock_mhz, cpu.max_clock_mhz) =
                intel_nominal_clocks(cpu.name.as_deref(), base, max);
        }
    }
}

#[cfg(target_arch = "x86_64")]
fn decode_vendor(id: std::arch::x86_64::CpuidResult) -> &'static str {
    match (
        &id.ebx.to_le_bytes(),
        &id.edx.to_le_bytes(),
        &id.ecx.to_le_bytes(),
    ) {
        (b"Genu", b"ineI", b"ntel") => "intel",
        (b"Auth", b"enti", b"cAMD") => "amd",
        _ => "unknown",
    }
}

fn intel_nominal_clocks(name: Option<&str>, base: u32, max: u32) -> (Option<u32>, Option<u32>) {
    let base = declared_frequency(base);
    let max = declared_frequency(max);
    if base.is_some() && max.is_some() {
        return (base, max);
    }
    // Intel 13th Gen Core Mobile Press Deck, slide 13. Performance-core base and max turbo, in MHz.
    const HX_CLOCKS: [(&str, u32, u32); 9] = [
        ("i9-13980HX", 2200, 5600),
        ("i9-13950HX", 2200, 5500),
        ("i9-13900HX", 2200, 5400),
        ("i7-13850HX", 2100, 5300),
        ("i7-13700HX", 2100, 5000),
        ("i7-13650HX", 2600, 4900),
        ("i5-13600HX", 2600, 4800),
        ("i5-13500HX", 2500, 4700),
        ("i5-13450HX", 2400, 4600),
    ];
    let sku = name.and_then(|name| {
        HX_CLOCKS.iter().find(|(sku, _, _)| {
            name.split_ascii_whitespace()
                .any(|part| part.eq_ignore_ascii_case(sku))
        })
    });
    match sku {
        Some((_, published_base, published_max)) => {
            (base.or(Some(*published_base)), max.or(Some(*published_max)))
        }
        None => (base, max),
    }
}

fn declared_frequency(value: u32) -> Option<u32> {
    let mhz = value & 0xffff;
    (mhz > 0).then_some(mhz)
}

fn physical_cores() -> Result<u32> {
    let mut length = 0;
    unsafe {
        GetLogicalProcessorInformationEx(RelationProcessorCore, std::ptr::null_mut(), &mut length);
    }
    let error = Error::last_os_error();
    if error.raw_os_error() != Some(ERROR_INSUFFICIENT_BUFFER as i32) || length == 0 {
        return Err(error);
    }
    // API 的变长记录按 Size 行进；u64 存储保证 Windows 结构的对齐。
    let mut buffer = vec![0u64; (length as usize).div_ceil(8)];
    if unsafe {
        GetLogicalProcessorInformationEx(
            RelationProcessorCore,
            buffer.as_mut_ptr().cast(),
            &mut length,
        )
    } == 0
    {
        return Err(Error::last_os_error());
    }
    if length as usize > buffer.len() * 8 {
        return Err(Error::new(ErrorKind::InvalidData, "CPU 拓扑长度无效"));
    }
    let bytes =
        unsafe { std::slice::from_raw_parts(buffer.as_ptr().cast::<u8>(), length as usize) };
    count_core_records(bytes)
}

fn count_core_records(mut bytes: &[u8]) -> Result<u32> {
    let mut count = 0;
    while !bytes.is_empty() {
        if bytes.len() < 8 {
            return Err(Error::new(ErrorKind::InvalidData, "CPU 拓扑记录不完整"));
        }
        let relationship = i32::from_le_bytes(bytes[..4].try_into().unwrap());
        let size = u32::from_le_bytes(bytes[4..8].try_into().unwrap()) as usize;
        if relationship != RelationProcessorCore || size < 8 || size > bytes.len() {
            return Err(Error::new(ErrorKind::InvalidData, "CPU 拓扑记录无效"));
        }
        count += 1;
        bytes = &bytes[size..];
    }
    if count == 0 {
        return Err(Error::new(ErrorKind::InvalidData, "CPU 拓扑没有活动核心"));
    }
    Ok(count)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn windows_report_uses_the_highest_valid_maximum_without_using_live_clock_or_limit() {
        let reading = |max| PROCESSOR_POWER_INFORMATION {
            MaxMhz: max,
            CurrentMhz: 4300,
            MhzLimit: 5000,
            ..Default::default()
        };
        assert_eq!(
            highest_reported_clock(&[reading(1800), reading(2500), reading(0), reading(u32::MAX)]),
            Some(2500)
        );
        assert_eq!(
            highest_reported_clock(&[reading(0), reading(u32::MAX)]),
            None
        );
    }

    #[test]
    fn missing_intel_clocks_use_only_exact_published_hx_models() {
        let name = Some("13th Gen Intel(R) Core(TM) i5-13500HX");
        assert_eq!(intel_nominal_clocks(name, 0, 0), (Some(2500), Some(4700)));
        assert_eq!(
            intel_nominal_clocks(Some("Intel Core i7-13700HX"), 0, 0),
            (Some(2100), Some(5000))
        );
        assert_eq!(
            intel_nominal_clocks(Some("Intel Core i9-13980HX"), 0, 0),
            (Some(2200), Some(5600))
        );
        assert_eq!(
            intel_nominal_clocks(name, 2400, 0),
            (Some(2400), Some(4700))
        );
        assert_eq!(
            intel_nominal_clocks(name, 2400, 4600),
            (Some(2400), Some(4600))
        );
        for unknown in [
            None,
            Some("Intel Core i5-13500H"),
            Some("Intel Core i5-13500HX2"),
        ] {
            assert_eq!(intel_nominal_clocks(unknown, 0, 0), (None, None));
        }
    }

    fn record(size: u32) -> Vec<u8> {
        let mut bytes = vec![0; size as usize];
        bytes[..4].copy_from_slice(&RelationProcessorCore.to_le_bytes());
        bytes[4..8].copy_from_slice(&size.to_le_bytes());
        bytes
    }
    #[test]
    fn counts_variable_sized_core_records() {
        assert_eq!(
            count_core_records(&[record(48), record(64), record(48)].concat()).unwrap(),
            3
        );
    }
    #[test]
    fn rejects_truncated_and_invalid_topology() {
        for bytes in [
            vec![],
            vec![0; 7],
            vec![0; 8],
            [record(48), vec![0; 4]].concat(),
        ] {
            assert!(count_core_records(&bytes).is_err());
        }
        let mut bytes = record(48);
        bytes[4..8].copy_from_slice(&100u32.to_le_bytes());
        assert!(count_core_records(&bytes).is_err());
        let mut bytes = record(48);
        bytes[..4].copy_from_slice(&3i32.to_le_bytes());
        assert!(count_core_records(&bytes).is_err());
    }
    #[test]
    fn missing_frequency_stays_unknown_and_reserved_bits_are_ignored() {
        assert_eq!(declared_frequency(0), None);
        assert_eq!(declared_frequency(0xffff_0000), None);
        assert_eq!(declared_frequency(0xffff_0960), Some(2400));
    }
    #[test]
    fn parameter_contract_keeps_unknowns_and_units_separate() {
        let cpu = CpuIdentity {
            vendor: "intel",
            name: Some("Fixture CPU".into()),
            physical_cores: Some(14),
            logical_processors: Some(20),
            base_clock_mhz: Some(2400),
            max_clock_mhz: None,
            windows_max_clock_mhz: Some(3200),
        };
        let cpu = serde_json::to_value(cpu).unwrap();
        assert_eq!(cpu["physicalCores"], 14);
        assert_eq!(cpu["logicalProcessors"], 20);
        assert_eq!(cpu["baseClockMhz"], 2400);
        assert!(cpu["maxClockMhz"].is_null());
        assert_eq!(cpu["windowsMaxClockMhz"], 3200);
        let gpu = crate::hal::NvidiaSnapshot {
            graphics_clock_mhz: Some(1900),
            memory_clock_mhz: Some(8000),
            power_draw_w: Some(42.5),
            power_limit_w: Some(115.0),
            ..Default::default()
        };
        let gpu = serde_json::to_value(gpu).unwrap();
        assert_eq!(gpu["graphicsClockMhz"], 1900);
        assert_eq!(gpu["memoryClockMhz"], 8000);
        assert_eq!(gpu["powerDrawW"], 42.5);
        assert_eq!(gpu["powerLimitW"], 115.0);
        assert!(gpu["cudaCores"].is_null());
        assert!(gpu["memoryBusWidthBits"].is_null());
    }
}
