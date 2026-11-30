import { expect, test } from "@playwright/test";
import { MOCK_IPC } from "./mock-ipc.mjs";
import { openWorkspace } from "./workspace.mjs";

test.beforeEach(async ({ page }) => {
  await page.addInitScript({ content: MOCK_IPC });
  await page.goto("/");
  await openWorkspace(page, "设置");
});

test("手动清理在确认前展示占用，取消保留缓存，完成后可读取新占用", async ({ page }) => {
  const runtime = page.getByRole("region", { name: "运行与诊断" });
  const entry = runtime.getByRole("button", { name: "清理缓存", exact: true });
  const dialog = page.getByRole("dialog", { name: "清理缓存", exact: true });
  const clears = () => page.evaluate(() => window.__uiFixture.calls.filter(call => call.command === "clear_webview_cache").length);

  await entry.click();
  await expect(dialog.getByText("当前占用 12 MiB，超过 64 MiB 时自动清理。")).toBeVisible();
  await dialog.getByRole("button", { name: "取消", exact: true }).click();
  await expect(dialog).toBeHidden();
  expect(await clears()).toBe(0);

  await entry.click();
  await dialog.getByRole("button", { name: "确认清理", exact: true }).click();
  await expect(page.getByText("界面缓存已清理", { exact: true })).toBeVisible();
  expect(await clears()).toBe(1);
  await entry.click();
  await expect(dialog.getByText("当前占用 0 B，超过 64 MiB 时自动清理。")).toBeVisible();
});

test("缓存维护保留占用读取与清理的错误原因", async ({ page }) => {
  await page.evaluate(() => {
    window.__uiFixture.cacheReadError = "隔离统计失败";
    window.__uiFixture.cacheClearError = "隔离 WebView2 清理失败";
  });
  await page.getByRole("button", { name: "清理缓存", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "清理缓存", exact: true });
  await expect(dialog.getByText("无法读取缓存占用。隔离统计失败")).toBeVisible();
  await dialog.getByRole("button", { name: "确认清理", exact: true }).click();
  await page.getByRole("button", { name: /^通知（/ }).click();
  await expect(page.getByText("隔离 WebView2 清理失败", { exact: true })).toBeVisible();
  await expect(page.getByText("界面缓存已清理", { exact: true })).toHaveCount(0);
});
