use super::*;
use std::{
    io::{BufRead, BufReader, Write},
    net::{TcpListener, TcpStream},
    thread,
};
use tauri::{WebviewUrl, WebviewWindowBuilder};
use tokio::sync::mpsc::{self, UnboundedReceiver, UnboundedSender};

#[test]
fn cache_usage_counts_only_the_profile_cache_directories() -> Result<()> {
    let dir = tempfile::tempdir()?;
    assert_eq!(cache_bytes(dir.path())?, 0);
    for (name, bytes) in [
        ("Cache/Cache_Data", 37),
        ("Code Cache/js", 19),
        ("Local Storage", 128),
    ] {
        let subdir = dir.path().join(name);
        fs::create_dir_all(&subdir)?;
        fs::write(subdir.join("fixture"), vec![0; bytes])?;
    }
    assert_eq!(cache_bytes(dir.path())?, 56);
    Ok(())
}

#[test]
#[ignore = "需要 Windows 桌面和 WebView2"]
fn native_webview_threshold_and_clear_preserve_site_data() -> Result<()> {
    let dir = tempfile::Builder::new()
        .prefix("ccc-cache-native-")
        .tempdir()?;
    let root = dir.path().join("webview");
    fs::create_dir(&root).context("创建隔离 WebView2 目录失败")?;
    let server = TcpListener::bind(("127.0.0.1", 0))?;
    let origin = format!("http://{}/", server.local_addr()?);
    server.set_nonblocking(true)?;

    let mut context = tauri::generate_context!();
    context.config_mut().app.windows.clear();
    let app = tauri::Builder::default()
        .any_thread()
        .build(context)
        .context("创建隔离 Tauri 应用失败")?;
    let window = WebviewWindowBuilder::new(
        app.handle(),
        "main",
        WebviewUrl::External("about:blank".parse()?),
    )
    .visible(false)
    .focused(false)
    .data_directory(root.clone())
    .build()
    .context("创建隐藏 WebView2 窗口失败")?;
    let (send, receive) = mpsc::unbounded_channel();
    let server = thread::spawn(move || serve(server, send));
    let handle = app.handle().clone();
    let (finished, result) = std::sync::mpsc::sync_channel(1);
    tauri::async_runtime::spawn(async move {
        let result = time::timeout(
            Duration::from_secs(45),
            verify_native(&window, &root, &origin, receive),
        )
        .await
        .context("等待隔离 WebView2 测试超时")
        .and_then(|result| result);
        let _ = finished.send(result);
        handle.exit(0);
    });
    assert_eq!(app.run_return(|_, _| {}), 0);
    server.join().expect("缓存测试服务异常退出");
    result.try_recv()?
}

async fn verify_native(
    window: &WebviewWindow,
    root: &Path,
    origin: &str,
    mut events: UnboundedReceiver<String>,
) -> Result<()> {
    let (send, receive) = oneshot::channel();
    window.with_webview(move |view| {
        let _ = send.send(profile_path(view));
    })?;
    let path = receive.await??;
    let actual = path
        .canonicalize()
        .with_context(|| format!("无法确认 WebView2 配置目录 {}", path.display()))?;
    ensure!(actual.starts_with(root.canonicalize()?), "测试配置未隔离");
    window.navigate(origin.parse()?)?;

    expect_event(&mut events, "/seeded/1").await?;
    let small = wait_for_size(window, 7 * 1024 * 1024).await?;
    ensure!(small < THRESHOLD, "首个资源超过维护阈值");
    let guard = Maintenance::acquire().context("维护门禁未释放")?;
    ensure!(clear(window).await.is_err(), "手动清理与后台维护并发执行");
    maintain(window, guard).await?;
    ensure!(usage(window).await?.bytes >= small, "低于阈值时发生清理");

    window.eval("seed(1, 9)")?;
    expect_event(&mut events, "/seeded/9").await?;
    let before = wait_for_size(window, THRESHOLD + 1).await?;
    maintain(window, Maintenance::acquire().context("维护门禁未释放")?).await?;
    let after = usage(window).await?.bytes;
    eprintln!("隔离配置自动清理前 {before} 字节，清理后 {after} 字节");
    ensure!(after < THRESHOLD / 4, "清理后缓存未缩减：{after} 字节");

    window.navigate(format!("{origin}verify").parse()?)?;
    expect_event(&mut events, "/retained/true").await?;
    clear(window).await
}

async fn expect_event(events: &mut UnboundedReceiver<String>, expected: &str) -> Result<()> {
    let received = events.recv().await;
    ensure!(
        received.as_deref() == Some(expected),
        "期望 {expected}，收到 {received:?}"
    );
    Ok(())
}

async fn wait_for_size(window: &WebviewWindow, minimum: u64) -> Result<u64> {
    let mut bytes = 0;
    for _ in 0..50 {
        bytes = usage(window).await?.bytes;
        if bytes >= minimum {
            return Ok(bytes);
        }
        time::sleep(Duration::from_millis(100)).await;
    }
    anyhow::bail!("隔离缓存未达到 {minimum} 字节，实际 {bytes} 字节")
}

const SEED_PAGE: &str = r#"<!doctype html><script>
document.cookie = "ccc-test=keep; SameSite=Strict";
localStorage.setItem("ccc-test", "keep");
async function seed(start, count) {
    for (let i = start; i < count; i++) {
        const asset = await fetch("/asset/" + i);
        await asset.arrayBuffer();
    }
    await fetch("/seeded/" + count);
}
seed(0, 1);
</script>"#;

const VERIFY_PAGE: &str = r#"<!doctype html><script>
const retained = document.cookie.includes("ccc-test=keep") && localStorage.getItem("ccc-test") === "keep";
fetch("/retained/" + retained);
</script>"#;

fn serve(listener: TcpListener, events: UnboundedSender<String>) {
    let asset = vec![b'x'; 8 * 1024 * 1024];
    while !events.is_closed() {
        match listener.accept() {
            Ok((stream, _)) => {
                if let Err(error) = respond(stream, &asset, &events) {
                    eprintln!("缓存测试请求失败：{error}");
                }
            }
            Err(error) if error.kind() == io::ErrorKind::WouldBlock => {
                thread::sleep(Duration::from_millis(15));
            }
            Err(error) => panic!("缓存测试服务失败：{error}"),
        }
    }
}

fn respond(
    mut stream: TcpStream,
    asset: &[u8],
    events: &UnboundedSender<String>,
) -> io::Result<()> {
    stream.set_nonblocking(false)?;
    stream.set_read_timeout(Some(Duration::from_millis(500)))?;
    stream.set_write_timeout(Some(Duration::from_secs(5)))?;
    let mut request = BufReader::new(&mut stream).lines();
    let first_line = request.next().transpose()?.unwrap_or_default();
    let Some(path) = first_line.split_whitespace().nth(1) else {
        return Ok(());
    };
    for line in request {
        if line?.is_empty() {
            break;
        }
    }
    let (kind, policy, body) = match path {
        "/" => ("text/html", "no-store", SEED_PAGE.as_bytes()),
        "/verify" => ("text/html", "no-store", VERIFY_PAGE.as_bytes()),
        path if path.starts_with("/asset/") => ("application/octet-stream", "max-age=3600", asset),
        _ => ("text/plain", "no-store", b"".as_slice()),
    };
    write!(
        stream,
        "HTTP/1.1 200 OK\r\nContent-Type: {kind}\r\nCache-Control: {policy}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
        body.len()
    )?;
    stream.write_all(body)?;
    if path.starts_with("/seeded/") || path.starts_with("/retained/") {
        let _ = events.send(path.into());
    }
    Ok(())
}
