import { expect, test } from "@playwright/test";
import { MOCK_IPC } from "./mock-ipc.mjs";
import { openWorkspace } from "./workspace.mjs";

const main = page => page.getByRole("main", { name: "外设电量", exact: true });
const deviceRow = (workspace, name) => workspace.getByRole("listitem").filter({ hasText: name });
const readCount = page => page.evaluate(() => window.__uiFixture.calls
  .filter(call => call.command === "read_peripheral_batteries").length);

async function expectBatteryFill(row, percent) {
  const fullWidth = Number(await row.locator("clipPath rect").getAttribute("width"));
  await expect(row.locator("[data-battery-fill]")).toHaveAttribute("width", String(fullWidth * percent / 100));
}

function installPeripheralBatteryFixture() {
  const ipc = window.__TAURI_INTERNALS__;
  const invoke = ipc.invoke;
  ipc.invoke = async (command, args) => {
    if (command !== "read_peripheral_batteries") return invoke(command, args);
    const data = window.__uiFixture;
    data.calls.push({ command });
    if (data.peripheralBatteryError) throw new Error(data.peripheralBatteryError);
    return structuredClone(data.peripheralBatteries ?? { devices: [], warnings: [] });
  };
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript({ content: MOCK_IPC + "\n(" + installPeripheralBatteryFixture.toString() + ")();" });
  await page.goto("/");
  await expect(page.getByRole("main", { name: "概览", exact: true })).toBeVisible();
});

test("电池 SVG 区分 0%、充电、未知电量和部分失败", async ({ page }) => {
  expect(await readCount(page)).toBe(0);
  await page.evaluate(() => {
    window.__uiFixture.peripheralBatteries = { devices: [
      { id: "1", name: "无线鼠标", connection: "bluetooth", battery: { status: "measured", percent: 0, charging: false } },
      { id: "2", name: "无线键盘", connection: "receiver", battery: { status: "measured", percent: 81, charging: true } },
      { id: "3", name: "蓝牙耳机", connection: "bluetooth", battery: { status: "unavailable", reason: "设备未提供蓝牙电量" } },
    ], warnings: ["USB 设备读取失败"] };
  });
  await openWorkspace(page, "外设电量");
  const workspace = main(page);
  const mouse = deviceRow(workspace, "无线鼠标"), keyboard = deviceRow(workspace, "无线键盘"), headset = deviceRow(workspace, "蓝牙耳机");
  await expect(mouse.getByRole("meter", { name: "无线鼠标电量" })).toHaveAttribute("aria-valuenow", "0");
  await expectBatteryFill(mouse, 0);
  await expect(workspace.getByText("电量偏低")).toBeVisible();
  await expect(keyboard.getByRole("meter", { name: "无线键盘电量" })).toHaveAttribute("aria-valuenow", "81");
  await expectBatteryFill(keyboard, 81);
  await expect(keyboard.locator("[data-battery-charging]")).toBeVisible();
  await expect(workspace.getByText("充电中")).toBeVisible();
  await expect(workspace.getByText("2.4G 接收器")).toBeVisible();
  await expect(headset.locator('[data-battery-part="shell"]')).not.toHaveCSS("stroke-dasharray", "none");
  await expect(headset.locator("[data-battery-fill]")).toHaveCount(0);
  await expect(headset.getByRole("meter")).toHaveCount(0);
  await expect(workspace.getByText("设备未提供蓝牙电量")).toBeVisible();
  await expect(workspace.getByText("USB 设备读取失败")).toBeVisible();
  await page.setViewportSize({ width: 360, height: 720 });
  await expect(keyboard.locator(".ccc-battery-artwork")).toBeVisible();
  expect(await keyboard.evaluate(row => row.scrollWidth <= row.clientWidth + 1)).toBe(true);
  await page.setViewportSize({ width: 1000, height: 720 });
});

test("刷新恢复后，电池图随自动采集更新并在离页后暂停读取", async ({ page }) => {
  await page.clock.install();
  await openWorkspace(page, "外设电量");
  const workspace = main(page);
  await expect(workspace.getByText("连接无线鼠标、键盘或耳机后，支持的设备会显示在这里。")).toBeVisible();
  const refresh = workspace.getByRole("button", { name: "刷新", exact: true });
  await page.evaluate(() => { window.__uiFixture.peripheralBatteryError = "隔离读取失败"; });
  await refresh.click();
  await expect(workspace.getByRole("alert")).toContainText("隔离读取失败");
  await page.evaluate(() => {
    window.__uiFixture.peripheralBatteryError = null;
    window.__uiFixture.peripheralBatteries = { devices: [
      { id: "1", name: "无线鼠标", connection: "bluetooth", battery: { status: "measured", percent: 68, charging: false } },
    ], warnings: [] };
  });
  await refresh.click();
  await expect(workspace.getByRole("alert")).toHaveCount(0);
  const mouse = deviceRow(workspace, "无线鼠标");
  await expectBatteryFill(mouse, 68);
  await expect(mouse.locator("[data-battery-fill]")).toHaveCSS("transition-duration", "0s");
  await expect.poll(() => readCount(page)).toBe(3);
  await page.evaluate(() => { window.__uiFixture.peripheralBatteries.devices[0].battery.percent = 18; });
  await page.clock.fastForward(60_000);
  await expect.poll(() => readCount(page)).toBe(4);
  await expect(mouse.getByRole("meter")).toHaveAttribute("aria-valuenow", "18");
  await expectBatteryFill(mouse, 18);
  await expect(mouse.getByText("电量偏低")).toBeVisible();
  await openWorkspace(page, "概览");
  await page.clock.fastForward(60_000);
  expect(await readCount(page)).toBe(4);
  await openWorkspace(page, "外设电量");
  await expect.poll(() => readCount(page)).toBe(5);
});
