use super::native::property;
use crate::{
    display::{
        brightness::{Completion, Io, Snapshot, can_output},
        native::{EmbeddedPanel, find_embedded_panel},
    },
    hal::wmi::Session,
};
use anyhow::{Context, Result, anyhow, bail, ensure};
use std::{mem::size_of, ptr, time::Instant};
use windows::{
    Win32::System::{
        Ole::{SafeArrayGetDim, SafeArrayGetElement, SafeArrayGetLBound, SafeArrayGetUBound},
        Variant::{VARIANT, VT_ARRAY, VT_BSTR, VT_UI1},
        Wmi::{
            IWbemCallResult, IWbemClassObject, WBEM_FLAG_RETURN_IMMEDIATELY,
            WBEM_GENERIC_FLAG_TYPE, WBEM_S_FALSE, WBEM_S_TIMEDOUT,
        },
    },
    core::{BSTR, HRESULT, Interface, PCWSTR, w},
};
use windows_sys::Win32::{
    Devices::DeviceAndDriverInstallation::{
        HDEVINFO, MAX_DEVICE_ID_LEN, SP_DEVICE_INTERFACE_DATA, SP_DEVINFO_DATA,
        SetupDiCreateDeviceInfoList, SetupDiDestroyDeviceInfoList, SetupDiGetDeviceInstanceIdW,
        SetupDiGetDeviceInterfaceDetailW, SetupDiOpenDeviceInterfaceW,
    },
    Foundation::{ERROR_INSUFFICIENT_BUFFER, INVALID_HANDLE_VALUE},
};

const BRIGHTNESS: &str = "SELECT InstanceName, CurrentBrightness, Levels, Level FROM WmiMonitorBrightness WHERE Active = TRUE";
const METHODS: &str = "SELECT * FROM WmiMonitorBrightnessMethods WHERE Active = TRUE";

pub(crate) struct Panel {
    selected: EmbeddedPanel,
    pnp_instance: String,
    wmi: Session,
    deadline: Instant,
}

pub(crate) struct Method {
    path: BSTR,
    input: IWbemClassObject,
}

impl Panel {
    pub(crate) fn open(device: &str, deadline: Instant) -> Result<Option<Self>> {
        let Some(selected) =
            find_embedded_panel()?.filter(|panel| panel.device.eq_ignore_ascii_case(device))
        else {
            return Ok(None);
        };
        let pnp_instance =
            device_instance(&selected.identity).context("核对 Windows 内屏设备身份")?;
        query_wait(deadline)?;
        let wmi = Session::connect("ROOT\\WMI").context("连接 Windows 内屏亮度服务")?;
        Ok(Some(Self {
            selected,
            pnp_instance,
            wmi,
            deadline,
        }))
    }

    pub(crate) fn snapshot(&self) -> Result<Option<Snapshot>> {
        self.require_active()?;
        let Some((object, panel)) = matching(&self.wmi, BRIGHTNESS, self.deadline, |instance| {
            instance.eq_ignore_ascii_case(&self.pnp_instance)
                || instance.rsplit_once('_').is_some_and(|(device, suffix)| {
                    device.eq_ignore_ascii_case(&self.pnp_instance)
                        && !suffix.is_empty()
                        && suffix.bytes().all(|byte| byte.is_ascii_digit())
                })
        })?
        else {
            return Ok(None);
        };
        let current = u8::try_from(u32::try_from(&property(&object, w!("CurrentBrightness"))?)?)?;
        let levels = levels(&object)?;
        ensure!(
            levels.contains(&current),
            "Windows 报告的亮度不在有效档位内"
        );
        Ok(Some(Snapshot {
            panel,
            current,
            levels,
        }))
    }

    fn method_object(&self, panel: &str) -> Result<Option<IWbemClassObject>> {
        Ok(matching(&self.wmi, METHODS, self.deadline, |instance| {
            instance.eq_ignore_ascii_case(panel)
        })?
        .map(|(object, _)| object))
    }

    pub(crate) fn can_set(&self, panel: &str) -> Result<bool> {
        Ok(self.method_object(panel)?.is_some())
    }

    fn require_active(&self) -> Result<()> {
        ensure!(
            find_embedded_panel()?.as_ref() == Some(&self.selected),
            "活动内屏已变化"
        );
        Ok(())
    }
}

impl Io for Panel {
    type Command = Method;

    fn read(&self) -> Result<Snapshot> {
        self.snapshot()?.context("Windows 未提供当前内屏亮度")
    }

    fn prepare(&self, panel: &str, target: u8) -> Result<Method> {
        let method = self
            .method_object(panel)?
            .context("Windows 未提供当前内屏的亮度设置方法")?;
        let path = string(&method, w!("__RELPATH"))?;
        let service = self.wmi.service();
        let name = w!("WmiSetBrightness");
        let mut class = None;
        let mut signature = None;
        query_wait(self.deadline)?;
        unsafe {
            service.GetObject(
                &BSTR::from("WmiMonitorBrightnessMethods"),
                WBEM_GENERIC_FLAG_TYPE(0),
                None,
                Some(&mut class),
                None,
            )?;
            class.context("Windows 未提供亮度方法定义")?.GetMethod(
                name,
                0,
                &mut signature,
                ptr::null_mut(),
            )?;
        }
        let input = unsafe {
            signature
                .context("Windows 未提供亮度方法参数")?
                .SpawnInstance(0)?
        };
        set_parameters(&input, target)?;
        Ok(Method {
            path: BSTR::from(path),
            input,
        })
    }

    fn submit(&self, command: Method, deadline: Instant) -> Result<Completion> {
        self.require_active()?;
        can_output(deadline)?;
        let mut pending = None;
        unsafe {
            self.wmi
                .service()
                .ExecMethod(
                    &command.path,
                    &BSTR::from("WmiSetBrightness"),
                    WBEM_FLAG_RETURN_IMMEDIATELY,
                    None,
                    &command.input,
                    None,
                    Some(&mut pending),
                )
                .context("提交 Windows 亮度请求失败，结果无法确认")?;
        }
        completion(&pending.context("Windows 未返回亮度请求句柄，结果无法确认")?)
    }
}

fn set_parameters(input: &IWbemClassObject, target: u8) -> Result<()> {
    unsafe {
        // WMI represents this CIM uint32 method parameter as a VT_I4 VARIANT.
        input
            .Put(w!("Timeout"), 0, &VARIANT::from(0i32), 0)
            .context("准备 Windows 亮度超时参数")?;
        input
            .Put(w!("Brightness"), 0, &VARIANT::from(target), 0)
            .context("准备 Windows 亮度档位参数")?;
    }
    Ok(())
}

fn completion(pending: &IWbemCallResult) -> Result<Completion> {
    // A caller timeout does not cancel a submitted provider call. The worker keeps its output slot
    // until WMI stops reporting that the call is pending.
    loop {
        let mut result = 0;
        let status =
            unsafe { (pending.vtable().GetCallStatus)(pending.as_raw(), 250, &mut result) };
        if status.0 == WBEM_S_TIMEDOUT.0 {
            continue;
        }
        ensure!(
            status.0 == 0,
            "Windows 亮度请求完成状态未知（{:#010x}）",
            status.0 as u32
        );
        HRESULT(result)
            .ok()
            .context("Windows 未确认亮度方法已执行")?;
        break;
    }
    // A completed method call need not carry an output object; the read-back confirms the result.
    let mut output = None;
    let status = unsafe {
        (pending.vtable().GetResultObject)(
            pending.as_raw(),
            0,
            (&mut output as *mut Option<IWbemClassObject>).cast(),
        )
    };
    status.ok().context("读取 Windows 亮度写入结果失败")?;
    let Some(output) = output else {
        return Ok(Completion::Applied);
    };
    // Preserve all CIM uint32 error bits carried in the signed VT_I4 field.
    let result = i32::try_from(&property(&output, w!("ReturnValue"))?)? as u32;
    Ok(if result == 0 {
        Completion::Applied
    } else {
        Completion::Rejected(anyhow!("Windows 拒绝设置亮度（{result:#x}）"))
    })
}

fn matching(
    session: &Session,
    query: &str,
    deadline: Instant,
    matches: impl Fn(&str) -> bool,
) -> Result<Option<(IWbemClassObject, String)>> {
    query_wait(deadline)?;
    let objects = session.query(query).context("查询 Windows 亮度实例")?;
    let mut matched = None;
    for _ in 0..32 {
        let mut next = [None];
        let mut count = 0;
        let wait = query_wait(deadline)?;
        let status = unsafe { objects.Next(wait, &mut next, &mut count) };
        status.ok()?;
        ensure!(status.0 != WBEM_S_TIMEDOUT.0, "Windows 亮度实例读取超时");
        if count == 0 && status.0 == WBEM_S_FALSE.0 {
            return Ok(matched);
        }
        let object = next[0].take().context("Windows 亮度实例不完整")?;
        let instance = string(&object, w!("InstanceName"))?;
        if matches(&instance) {
            ensure!(matched.is_none(), "活动内屏的亮度实例不唯一");
            matched = Some((object, instance));
        }
        if status.0 == WBEM_S_FALSE.0 {
            return Ok(matched);
        }
    }
    bail!("Windows 亮度实例数量超出范围")
}

fn query_wait(deadline: Instant) -> Result<i32> {
    let remaining = deadline.saturating_duration_since(Instant::now());
    ensure!(!remaining.is_zero(), "Windows 亮度读取超时");
    Ok(remaining.as_millis().clamp(1, 1_000) as i32)
}

fn string(object: &IWbemClassObject, name: PCWSTR) -> Result<String> {
    let value = property(object, name)?;
    ensure!(value.vt() == VT_BSTR, "Windows 亮度实例身份类型无效");
    let value = BSTR::try_from(&value)?.to_string();
    ensure!(
        !value.is_empty() && value.len() <= 4096 && !value.contains('\0'),
        "Windows 亮度实例身份无效"
    );
    Ok(value)
}

fn levels(object: &IWbemClassObject) -> Result<Vec<u8>> {
    let count = u32::try_from(&property(object, w!("Levels"))?)?;
    let value = property(object, w!("Level"))?;
    ensure!(
        value.vt().0 == VT_ARRAY.0 | VT_UI1.0 && (1..=101).contains(&count),
        "Windows 亮度档位类型或数量无效"
    );
    let array = unsafe { value.Anonymous.Anonymous.Anonymous.parray };
    ensure!(
        !array.is_null() && unsafe { SafeArrayGetDim(array) } == 1,
        "Windows 亮度档位数组无效"
    );
    let first = unsafe { SafeArrayGetLBound(array, 1)? };
    let last = unsafe { SafeArrayGetUBound(array, 1)? };
    ensure!(
        i64::from(last) - i64::from(first) + 1 == i64::from(count),
        "Windows 亮度档位数量不一致"
    );
    let mut levels = Vec::with_capacity(count as usize);
    for index in first..=last {
        let mut level = 0u8;
        unsafe { SafeArrayGetElement(array, &index, (&mut level as *mut u8).cast())? };
        ensure!(level <= 100, "Windows 亮度档位超出百分比范围");
        levels.push(level);
    }
    levels.sort_unstable();
    levels.dedup();
    Ok(levels)
}

struct DeviceInfo(HDEVINFO);
impl Drop for DeviceInfo {
    fn drop(&mut self) {
        unsafe { SetupDiDestroyDeviceInfoList(self.0) };
    }
}

fn device_instance(path: &str) -> Result<String> {
    let handle = unsafe { SetupDiCreateDeviceInfoList(ptr::null(), ptr::null_mut()) };
    if handle == INVALID_HANDLE_VALUE as HDEVINFO {
        return Err(std::io::Error::last_os_error().into());
    }
    let devices = DeviceInfo(handle);
    let path: Vec<_> = path.encode_utf16().chain(Some(0)).collect();
    let mut interface = SP_DEVICE_INTERFACE_DATA {
        cbSize: size_of::<SP_DEVICE_INTERFACE_DATA>() as u32,
        ..Default::default()
    };
    if unsafe { SetupDiOpenDeviceInterfaceW(devices.0, path.as_ptr(), 0, &mut interface) } == 0 {
        return Err(std::io::Error::last_os_error().into());
    }
    let mut device = SP_DEVINFO_DATA {
        cbSize: size_of::<SP_DEVINFO_DATA>() as u32,
        ..Default::default()
    };
    let mut required = 0;
    let detail = unsafe {
        SetupDiGetDeviceInterfaceDetailW(
            devices.0,
            &interface,
            ptr::null_mut(),
            0,
            &mut required,
            &mut device,
        )
    };
    if detail == 0 {
        let error = std::io::Error::last_os_error();
        if error.raw_os_error() != Some(ERROR_INSUFFICIENT_BUFFER as i32) {
            return Err(error.into());
        }
    }
    let mut instance = [0; MAX_DEVICE_ID_LEN as usize];
    if unsafe {
        SetupDiGetDeviceInstanceIdW(
            devices.0,
            &device,
            instance.as_mut_ptr(),
            MAX_DEVICE_ID_LEN,
            ptr::null_mut(),
        )
    } == 0
    {
        return Err(std::io::Error::last_os_error().into());
    }
    let len = instance
        .iter()
        .position(|unit| *unit == 0)
        .unwrap_or(instance.len());
    ensure!(
        len > 0 && len < instance.len(),
        "Windows 未报告内屏设备实例标识"
    );
    Ok(String::from_utf16(&instance[..len])?)
}
