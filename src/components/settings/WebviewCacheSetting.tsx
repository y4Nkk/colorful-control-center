import { useEffect, useState } from "react";
import { clearWebviewCache, getWebviewCacheUsage, type WebviewCacheUsage } from "../../api/client";
import { ConfirmButton } from "../ConfirmButton";
import { SettingRow } from "../GroupCard";
import { Loading } from "../Loading";
import { toast } from "../use-toast";

export function WebviewCacheSetting() {
  const clear = async () => {
    await clearWebviewCache();
    toast({ kind: "success", title: "界面缓存已清理" });
  };
  return <SettingRow label="界面缓存">
    <ConfirmButton label="清理缓存" confirmLabel="确认清理" size="compact" icon="storage" onConfirm={clear}>
      <p>清理 WebView2 为应用界面生成的磁盘缓存。缓存会在使用时重新生成。</p>
      <CacheUsage />
    </ConfirmButton>
  </SettingRow>;
}

type UsageState = { usage: WebviewCacheUsage } | { error: string } | null;

function CacheUsage() {
  const [state, setState] = useState<UsageState>(null);
  useEffect(() => {
    let active = true;
    void getWebviewCacheUsage().then(
      usage => { if (active) setState({ usage }); },
      error => { if (active) setState({ error: String(error) }); },
    );
    return () => { active = false; };
  }, []);
  if (!state) return <Loading label="正在读取缓存占用" />;
  if ("error" in state) return <p role="status">无法读取缓存占用。{state.error}</p>;
  const { bytes, thresholdBytes } = state.usage;
  return <p role="status">当前占用 {formatSize(bytes)}，超过 {formatSize(thresholdBytes)} 时自动清理。</p>;
}

function formatSize(bytes: number) {
  const mib = 1024 * 1024;
  if (bytes < 1024) return `${bytes} B`;
  const [unit, divisor] = bytes < mib ? ["KiB", 1024] as const : ["MiB", mib] as const;
  return `${(bytes / divisor).toLocaleString("zh-CN", { maximumFractionDigits: 1 })} ${unit}`;
}
