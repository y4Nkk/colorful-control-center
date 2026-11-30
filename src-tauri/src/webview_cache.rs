use crate::shutdown;
use anyhow::{Context, Result, ensure};
use serde::Serialize;
use std::{
    ffi::OsString,
    fs, io,
    os::windows::{ffi::OsStringExt, fs::MetadataExt},
    path::{Path, PathBuf},
    sync::atomic::{AtomicBool, Ordering},
    time::Duration,
};
use tauri::{AppHandle, Manager, WebviewWindow, webview::PlatformWebview};
use tokio::{sync::oneshot, time};
use webview2_com::{
    ClearBrowsingDataCompletedHandler, CoTaskMemPWSTR,
    Microsoft::Web::WebView2::Win32::{
        COREWEBVIEW2_BROWSING_DATA_KINDS_DISK_CACHE, ICoreWebView2_13, ICoreWebView2Profile,
        ICoreWebView2Profile2,
    },
};
use windows::core::{Interface, PWSTR};
use windows_sys::Win32::Storage::FileSystem::FILE_ATTRIBUTE_REPARSE_POINT;

const THRESHOLD: u64 = 64 * 1024 * 1024;
const INTERVAL: Duration = Duration::from_secs(5 * 60);
const TIMEOUT: Duration = Duration::from_secs(60);
static MAINTAINING: AtomicBool = AtomicBool::new(false);

struct Maintenance;

impl Maintenance {
    fn acquire() -> Option<Self> {
        MAINTAINING
            .compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire)
            .ok()
            .map(|_| Self)
    }
}

impl Drop for Maintenance {
    fn drop(&mut self) {
        MAINTAINING.store(false, Ordering::Release);
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Usage {
    bytes: u64,
    threshold_bytes: u64,
}

pub(crate) fn start(app: &AppHandle) {
    let Some(window) = app.get_webview_window("main") else {
        return;
    };
    tauri::async_runtime::spawn(async move {
        while !shutdown::closing() {
            if let Some(guard) = Maintenance::acquire()
                && let Err(error) = maintain(&window, guard).await
                && !shutdown::closing()
            {
                log::warn!("[webview-cache] 自动维护失败：{error:#}");
            }
            time::sleep(INTERVAL).await;
        }
    });
}

async fn maintain(window: &WebviewWindow, guard: Maintenance) -> Result<()> {
    let bytes = usage(window).await?.bytes;
    if bytes > THRESHOLD {
        clear_disk_cache(window, guard).await?;
        log::info!("[webview-cache] 自动清理完成，清理前 {bytes} 字节");
    }
    Ok(())
}

pub(crate) async fn usage(window: &WebviewWindow) -> Result<Usage> {
    let (send, receive) = oneshot::channel();
    window.with_webview(move |view| {
        let _ = send.send(profile_path(view));
    })?;
    let path = time::timeout(TIMEOUT, receive)
        .await
        .context("获取界面缓存目录超时")?
        .context("界面缓存目录读取中断")??;
    let bytes = tauri::async_runtime::spawn_blocking(move || cache_bytes(&path)).await??;
    Ok(Usage {
        bytes,
        threshold_bytes: THRESHOLD,
    })
}

pub(crate) async fn clear(window: &WebviewWindow) -> Result<()> {
    let guard = Maintenance::acquire().context("界面缓存正在维护，请稍后重试")?;
    clear_disk_cache(window, guard).await
}

async fn clear_disk_cache(window: &WebviewWindow, guard: Maintenance) -> Result<()> {
    ensure!(!shutdown::closing(), shutdown::CLOSING);
    let (started, start_result) = oneshot::channel();
    let (completed, completion_result) = oneshot::channel();
    window.with_webview(move |view| {
        let _ = started.send(begin_clear(view, guard, completed));
    })?;
    time::timeout(TIMEOUT, async {
        start_result.await.context("界面缓存清理未能启动")??;
        completion_result.await.context("界面缓存清理回调已关闭")?
    })
    .await
    .context("尚未收到界面缓存清理结果，请稍后重新查看")?
}

fn begin_clear(
    view: PlatformWebview,
    guard: Maintenance,
    completed: oneshot::Sender<Result<()>>,
) -> Result<()> {
    ensure!(!shutdown::closing(), shutdown::CLOSING);
    let profile = profile(view)?
        .cast::<ICoreWebView2Profile2>()
        .context("当前 WebView2 不支持磁盘缓存清理")?;
    // 回调持有门禁。即使调用方超时，仍要等 WebView2 释放操作后才能重试。
    let handler = ClearBrowsingDataCompletedHandler::create(Box::new(move |result| {
        drop(guard);
        let _ = completed.send(result.context("WebView2 磁盘缓存清理失败"));
        Ok(())
    }));
    unsafe { profile.ClearBrowsingData(COREWEBVIEW2_BROWSING_DATA_KINDS_DISK_CACHE, &handler) }
        .context("无法启动 WebView2 磁盘缓存清理")
}

fn profile(view: PlatformWebview) -> Result<ICoreWebView2Profile> {
    unsafe {
        view.controller()
            .CoreWebView2()
            .and_then(|core| core.cast::<ICoreWebView2_13>())
            .and_then(|core| core.Profile())
    }
    .context("无法读取当前 WebView2 配置")
}

fn profile_path(view: PlatformWebview) -> Result<PathBuf> {
    let mut raw_path = PWSTR::null();
    let result = unsafe { profile(view)?.ProfilePath(&mut raw_path) };
    let path = CoTaskMemPWSTR::from(raw_path);
    result.context("无法读取 WebView2 配置目录")?;
    let path = path.as_ref();
    ensure!(!path.as_pcwstr().is_null(), "WebView2 配置目录为空");
    let path = unsafe { path.as_pcwstr().as_wide() };
    let path = PathBuf::from(OsString::from_wide(path));
    ensure!(path.is_absolute(), "WebView2 配置目录无效");
    Ok(path)
}

fn cache_bytes(profile: &Path) -> Result<u64> {
    ["Cache", "Code Cache"]
        .into_iter()
        .try_fold(0_u64, |total, name| {
            let path = profile.join(name);
            let bytes =
                disk_bytes(&path).with_context(|| format!("无法统计 {} 占用", path.display()))?;
            Ok(total.saturating_add(bytes))
        })
}

fn disk_bytes(path: &Path) -> io::Result<u64> {
    let metadata = match fs::symlink_metadata(path) {
        Ok(metadata) => metadata,
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(0),
        Err(error) => return Err(error),
    };
    if metadata.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT != 0 {
        return Ok(0);
    }
    if !metadata.is_dir() {
        return Ok(metadata.len());
    }
    let mut entries = match fs::read_dir(path) {
        Ok(entries) => entries,
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(0),
        Err(error) => return Err(error),
    };
    entries.try_fold(0_u64, |total, entry| {
        Ok(total.saturating_add(disk_bytes(&entry?.path())?))
    })
}

#[cfg(test)]
mod tests;
