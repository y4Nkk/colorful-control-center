/** 应用设置，见 src-tauri/src/commands/settings.rs。 */
import { invoke } from "./client";

export interface WebviewCacheUsage { bytes: number; thresholdBytes: number }
export const getWebviewCacheUsage = (): Promise<WebviewCacheUsage> => invoke("get_webview_cache_usage");
export const clearWebviewCache = (): Promise<void> => invoke("clear_webview_cache");

export type AutostartLevel = "disabled" | "standard" | "administrator";
export interface AutostartSnapshot { revision: string; level: AutostartLevel; elevated: boolean; canRestore: boolean; legacy: boolean }
export const getAutostart = (): Promise<AutostartSnapshot> => invoke("get_autostart");
export const setAutostart = (expectedRevision: string, level: AutostartLevel, restore: boolean): Promise<AutostartSnapshot> =>
  invoke("set_autostart", { expectedRevision, level, restore });
export const exportProfile = (name: string): Promise<string> => invoke("export_profile", { name });

export interface StartupProfile { selection: import("./profiles").BackgroundProfileBinding | null; bindingIssue: string | null; lastRun: string | null }
export const getStartupProfile = (): Promise<StartupProfile> => invoke("get_startup_profile");
export const setStartupProfile = (expected: import("./profiles").ProfileFile | null, expectedMode: import("./profiles").ProfileModeApproval | null): Promise<import("./profiles").BackgroundProfileBinding | null> => invoke("set_startup_profile", { expected, expectedMode });
export type OemStartupNotice =
  | { kind: "closed"; executables: string[] }
  | { kind: "failed"; detail: string; closed: string[] };
export const getOemStartupNotice = (): Promise<OemStartupNotice | null> => invoke("get_oem_startup_notice");
