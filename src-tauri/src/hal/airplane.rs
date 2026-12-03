//! Windows Radio Management Service's system-wide airplane mode COM interface.
use anyhow::{Context, Result, bail};
use std::ffi::c_void;
use windows::{
    Win32::{
        Foundation::RPC_E_CHANGED_MODE,
        System::Com::{
            CLSCTX_LOCAL_SERVER, COINIT_MULTITHREADED, CoCreateInstance, CoInitializeEx,
            CoUninitialize,
        },
    },
    core::{GUID, HRESULT, IUnknown, IUnknown_Vtbl, Interface},
};

const CLASS: GUID = GUID::from_u128(0x581333f6_28db_41be_bc7a_ff201f12f3f6);

#[repr(transparent)]
#[derive(Clone)]
struct RadioManager(IUnknown);
unsafe impl Interface for RadioManager {
    type Vtable = RadioManagerVtable;
    const IID: GUID = GUID::from_u128(0xdb3afbfb_08e6_46c6_aa70_bf9a34c30ab7);
}

// Private IRadioManager ABI. The two unused slots precede GetSystemRadioState.
#[repr(C)]
struct RadioManagerVtable {
    base: IUnknown_Vtbl,
    before_system_state: [usize; 2],
    get_system_state:
        unsafe extern "system" fn(*mut c_void, *mut i32, *mut i32, *mut u32) -> HRESULT,
    set_system_state: unsafe extern "system" fn(*mut c_void, i32) -> HRESULT,
}

pub(crate) struct Session {
    radio: RadioManager,
    _apartment: Apartment,
}

struct Apartment(bool);
impl Drop for Apartment {
    fn drop(&mut self) {
        if self.0 {
            unsafe { CoUninitialize() };
        }
    }
}

impl Session {
    pub(crate) fn connect() -> Result<Self> {
        let status = unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) };
        let apartment = if status == RPC_E_CHANGED_MODE {
            Apartment(false)
        } else {
            status.ok().context("初始化飞行模式的 Windows COM 通道")?;
            Apartment(true)
        };
        let radio = unsafe { CoCreateInstance(&CLASS, None, CLSCTX_LOCAL_SERVER) }
            .context("连接 Windows 无线电管理服务")?;
        Ok(Self {
            radio,
            _apartment: apartment,
        })
    }

    pub(crate) fn enabled(&self) -> Result<bool> {
        let (mut radios_on, mut secondary_state, mut reason) = (-1, 0, 0);
        unsafe {
            (self.radio.vtable().get_system_state)(
                self.radio.as_raw(),
                &mut radios_on,
                &mut secondary_state,
                &mut reason,
            )
        }
        .ok()
        .context("读取 Windows 飞行模式")?;
        match radios_on {
            0 => Ok(true),
            1 => Ok(false),
            state => bail!("Windows 返回未识别的系统无线电状态：{state}"),
        }
    }

    pub(crate) fn set_enabled(&self, enabled: bool) -> Result<()> {
        // The service flag enables the radios, which disables airplane mode.
        unsafe { (self.radio.vtable().set_system_state)(self.radio.as_raw(), i32::from(!enabled)) }
            .ok()
            .context("设置 Windows 飞行模式")
    }
}
