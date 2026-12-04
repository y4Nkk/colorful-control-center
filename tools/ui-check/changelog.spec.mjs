import { readFileSync } from "node:fs";
import { test, expect } from "@playwright/test";
import { MOCK_IPC } from "./mock-ipc.mjs";
import { openWorkspace } from "./workspace.mjs";

const { version: appVersion } = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8"));
const currentLabel = `v${appVersion}（当前版本）`;

test.beforeEach(async ({ page }) => {
  await page.addInitScript({ content: `${MOCK_IPC}\nwindow.__uiFixture.backendVersion = ${JSON.stringify(appVersion)};` });
  await page.goto("/");
  await openWorkspace(page, "设置");
});

test("关于在版本号旁打开离线日志，当前与历史版本可切换", async ({ page }) => {
  const about = page.getByRole("region", { name: "关于", exact: true });
  const trigger = about.getByRole("button", { name: "更新日志", exact: true });
  await expect(about.getByRole("status")).toHaveText(`v${appVersion}`);
  await trigger.click();

  const dialog = page.getByRole("dialog", { name: "更新日志" });
  const version = dialog.getByRole("combobox", { name: "日志版本" });
  await expect(version).toHaveText(currentLabel);
  await expect(dialog.getByRole("article", { name: currentLabel })).toContainText(/\S/);
  await version.click();
  await dialog.getByRole("option", { name: "v3.0.0", exact: true }).click();
  await expect(dialog.getByRole("heading", { name: "安装与升级" })).toBeVisible();
  await expect(dialog.getByText("安装与使用", { exact: true })).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();
  await trigger.click();
  await expect(version).toHaveText(currentLabel);
});

test("更新日志资源读取失败后可在弹窗内重试", async ({ page }) => {
  const file = url => /\/CHANGELOG(?:-[\w-]+)?\.md$/.test(url.pathname) && !url.search;
  const fail = route => route.abort();
  await page.route(file, fail);
  await page.getByRole("button", { name: "更新日志", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "更新日志" });
  await expect(dialog.getByRole("alert")).toHaveText("读取更新日志失败。");
  await page.unroute(file, fail);
  await dialog.getByRole("button", { name: "重试", exact: true }).click();
  await expect(dialog.getByRole("combobox", { name: "日志版本" })).toHaveText(currentLabel);
});
