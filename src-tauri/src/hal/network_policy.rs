//! Windows NetAdapter 电源管理接口。参数以 JSON 传输，脚本固定。
use super::{model::*, transaction};
use anyhow::{Context, Result, ensure};
use serde::Serialize;
use std::{
    ffi::OsString,
    io::{Read, Seek, Write},
    os::windows::{ffi::OsStringExt, process::CommandExt},
    path::PathBuf,
    process::{Command, Stdio},
    time::{Duration, Instant},
};
use windows_sys::Win32::System::{
    SystemInformation::GetSystemDirectoryW, Threading::CREATE_NO_WINDOW,
};

const SCRIPT: &str = include_str!("network_policy.ps1");
const MAX_OUTPUT: u64 = 1024 * 1024;
pub struct Native;

#[derive(Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
enum Request<'a> {
    Read {
        instance: Option<&'a str>,
    },
    Set {
        identity: &'a Identity,
        changes: &'a [Change],
    },
}

fn powershell() -> Result<PathBuf> {
    let mut directory = [0u16; 512];
    let length =
        unsafe { GetSystemDirectoryW(directory.as_mut_ptr(), directory.len() as u32) } as usize;
    ensure!(
        (1..directory.len()).contains(&length),
        "无法定位 Windows 系统目录"
    );
    Ok(PathBuf::from(OsString::from_wide(&directory[..length]))
        .join("WindowsPowerShell/v1.0/powershell.exe"))
}

fn capture(file: &mut std::fs::File) -> Result<Vec<u8>> {
    file.rewind()?;
    let mut bytes = Vec::new();
    file.take(MAX_OUTPUT + 1).read_to_end(&mut bytes)?;
    ensure!(bytes.len() as u64 <= MAX_OUTPUT, "网卡电源管理结果过大");
    Ok(bytes)
}

fn call(request: &Request<'_>) -> Result<Vec<u8>> {
    let mut output = tempfile::tempfile()?;
    let mut error = tempfile::tempfile()?;
    let mut child = Command::new(powershell()?)
        .args([
            "-NoLogo",
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            SCRIPT,
        ])
        .stdin(Stdio::piped())
        .stdout(output.try_clone()?)
        .stderr(error.try_clone()?)
        .creation_flags(CREATE_NO_WINDOW)
        .spawn()
        .context("启动 Windows 网卡电源管理")?;
    let result = (|| {
        child
            .stdin
            .take()
            .context("网卡电源管理参数管道")?
            .write_all(&serde_json::to_vec(request)?)?;
        let deadline = Instant::now() + Duration::from_secs(12);
        loop {
            if let Some(status) = child.try_wait()? {
                ensure!(
                    status.success(),
                    "Windows 网卡电源管理失败：{}",
                    String::from_utf8_lossy(&capture(&mut error)?).trim()
                );
                return capture(&mut output);
            }
            ensure!(Instant::now() < deadline, "Windows 网卡电源管理超时");
            std::thread::sleep(Duration::from_millis(20));
        }
    })();
    if result.is_err() {
        let _ = child.kill();
        let _ = child.wait();
    }
    result
}

fn devices(instance: Option<&str>) -> Result<Frame> {
    let bytes = call(&Request::Read { instance })?;
    let mut devices: Vec<Device> =
        serde_json::from_slice(&bytes).context("解析 Windows 网卡电源管理结果")?;
    devices.sort_unstable_by(|a, b| a.identity.instance.cmp(&b.identity.instance));
    let frame = Frame { devices };
    frame.validate()?;
    Ok(frame)
}

pub fn frame() -> Result<Frame> {
    devices(None)
}

impl transaction::Io for Native {
    fn inspect(&self, instance: &str) -> Result<Device> {
        Ok(devices(Some(instance))?.device(instance)?.clone())
    }

    fn write(&self, identity: &Identity, changes: &[Change]) -> Result<()> {
        identity.validate()?;
        ensure!(
            (1..=FIELDS.len()).contains(&changes.len()),
            "网卡写集为空或过大"
        );
        call(&Request::Set { identity, changes }).map(|_| ())
    }
}
