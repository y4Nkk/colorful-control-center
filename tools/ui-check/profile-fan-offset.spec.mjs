import { expect, test } from "@playwright/test";
import { MOCK_IPC } from "./mock-ipc.mjs";
import { configurationView, previewConfiguration } from "./configuration-review.mjs";
import { openProfileSave, profilePanel, profileSaveDialog, saveProfileButton, showProfileSettings } from "./profile-review.mjs";
import { openPowerArea } from "./workspace.mjs";

test.beforeEach(async ({ page }) => {
  await page.addInitScript({ content: MOCK_IPC });
  await page.goto("/");
  await page.evaluate(() => {
    const data = window.__uiFixture;
    data.fan.currentMode = 0;
    data.fan.offsetPct = 30;
    data.profile.settings.fanMode = null;
    data.profile.settings.fanOffsetPct = 60;
  });
  await openPowerArea(page, "配置档案");
});

test("保存性能与散热组捕获可调偏移，档案差异和应用携带独立偏移目标", async ({ page }) => {
  await openProfileSave(page, "偏移捕获");
  await expect(profileSaveDialog(page).getByLabel("已读取的配置")).toContainText("风扇加速偏移");
  await saveProfileButton(page).click();
  await expect(profilePanel(page).getByRole("heading", { name: "偏移捕获" })).toBeVisible();
  expect(await page.evaluate(() => window.__uiFixture.calls.find(call => call.command === "save_profile").args.args.settings.fanOffsetPct)).toBe(30);

  await page.getByRole("region", { name: "档案列表", exact: true }).getByRole("button", { name: /隔离档案/ }).click();
  const diff = profilePanel(page).getByLabel("档案设置差异").locator("div").filter({ has: page.getByText("风扇加速偏移", { exact: true }) }).first();
  await expect(diff).toContainText("30%");
  await expect(diff).toContainText("60%");
  await expect(await showProfileSettings(page)).toContainText("60%");
  await previewConfiguration(page);
  await configurationView(page).getByRole("button", { name: "应用档案", exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.__uiFixture.fan.offsetPct)).toBe(60);
  const args = await page.evaluate(() => window.__uiFixture.calls.find(call => call.command === "apply_profile").args);
  expect(args.expected.settings).toMatchObject({ fanMode: null, fanOffsetPct: 60 });
  expect(args.expectedFanOffset).toMatchObject({ pct: 30, firmwareMode: 0 });
});

test("独立偏移在确认前变化时保留新前态", async ({ page }) => {
  await page.getByRole("region", { name: "档案列表", exact: true }).getByRole("button", { name: /隔离档案/ }).click();
  await previewConfiguration(page);
  await page.evaluate(() => { window.__uiFixture.fan.offsetPct = 38; });
  await configurationView(page).getByRole("button", { name: "应用档案", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("风扇加速偏移前态已变化");
  expect(await page.evaluate(() => window.__uiFixture.fan.offsetPct)).toBe(38);
});
