import { expect, test } from "@playwright/test";
import { MOCK_IPC } from "./mock-ipc.mjs";
import { openWorkspace } from "./workspace.mjs";

const main = page => page.getByRole("main", { name: "外设电量", exact: true });
const deviceTile = (workspace, name) => workspace.getByRole("listitem").filter({ hasText: name });
const readCount = page => page.evaluate(() => window.__uiFixture.calls
  .filter(call => call.command === "read_peripheral_batteries").length);

async function expectBatteryFill(tile, percent) {
  const artwork = tile.locator(".ccc-battery-artwork");
  const fullWidth = Number(await artwork.locator("clipPath rect").getAttribute("width"));
  await expect(artwork.locator("[data-battery-fill]")).toHaveAttribute("width", String(fullWidth * percent / 100));
}

async function expectTileLabelsFit(tile, viewport) {
  const bounds = await tile.evaluate(element => {
    const title = element.querySelector("h3").getBoundingClientRect();
    const battery = element.querySelector(".ccc-battery-artwork").getBoundingClientRect();
    const meter = element.querySelector('[role="meter"]').getBoundingClientRect();
    return { titleRight: title.right, titleBottom: title.bottom, meterLeft: meter.left,
      batteryTop: battery.top, batteryWidth: battery.width };
  });
  expect(bounds.titleRight, viewport).toBeLessThanOrEqual(bounds.meterLeft + 1);
  expect(bounds.titleBottom, viewport).toBeLessThanOrEqual(bounds.batteryTop + 1);
  expect(bounds.batteryWidth).toBeGreaterThan(0);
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

test("按实际连接绘制电量卡，区分 0%、充电、未知电量和部分失败", async ({ page }) => {
  expect(await readCount(page)).toBe(0);
  const keyboardName = "无线键盘 · Wireless Mechanical Keyboard";
  await page.evaluate(name => {
    window.__uiFixture.peripheralBatteries = { devices: [
      { id: "1", name: "无线鼠标", connection: "bluetooth", battery: { status: "measured", percent: 0, charging: false } },
      { id: "2", name, connection: "receiver", battery: { status: "measured", percent: 100, charging: true } },
      { id: "3", name: "蓝牙耳机", connection: "bluetooth", battery: { status: "unavailable", reason: "设备未提供蓝牙电量" } },
      { id: "4", name: "游戏手柄", connection: "usb", battery: { status: "measured", percent: 76, charging: false } },
    ], warnings: ["USB 设备读取失败"] };
  }, keyboardName);
  await openWorkspace(page, "外设电量");
  const workspace = main(page);
  const heading = workspace.getByRole("heading", { name: "已连接外设", exact: true });
  await expect(heading).toBeVisible();
  await expect(heading.locator("svg")).toHaveCount(0);
  const mouse = deviceTile(workspace, "无线鼠标"), keyboard = deviceTile(workspace, keyboardName);
  const headset = deviceTile(workspace, "蓝牙耳机"), gamepad = deviceTile(workspace, "游戏手柄");
  for (const [tile, connection] of [[mouse, "bluetooth"], [keyboard, "receiver"], [headset, "bluetooth"], [gamepad, "usb"]]) {
    await expect(tile.locator(`[data-connection-art="${connection}"]`)).toBeVisible();
  }
  await expect(mouse.getByRole("meter", { name: "无线鼠标电量" })).toHaveAttribute("aria-valuenow", "0");
  await expectBatteryFill(mouse, 0);
  await expect(mouse.locator('[data-battery-part="shell"]')).toHaveAttribute("stroke", "var(--ccc-chart-alert)");
  await expect(workspace.getByText("电量偏低")).toBeVisible();
  await expect(keyboard.getByRole("meter", { name: `${keyboardName}电量` })).toHaveAttribute("aria-valuenow", "100");
  await expectBatteryFill(keyboard, 100);
  await expect(keyboard.locator("[data-battery-fill]")).toHaveAttribute("fill", "var(--ccc-fact-success)");
  await expect(keyboard.locator("[data-battery-charging]")).toBeVisible();
  await expect(workspace.getByText("充电中")).toBeVisible();
  await expect(workspace.getByText("2.4G 接收器")).toBeVisible();
  await expect(headset.locator('[data-battery-part="shell"]')).not.toHaveCSS("stroke-dasharray", "none");
  await expect(headset.locator("[data-battery-fill]")).toHaveCount(0);
  await expect(headset.getByRole("meter")).toHaveCount(0);
  await expect(headset.getByRole("img", { name: "电量未知" })).toHaveText("—");
  await expectBatteryFill(gamepad, 76);
  await expect(workspace.getByText("设备未提供蓝牙电量")).toBeVisible();
  await expect(workspace.getByText("USB 设备读取失败")).toBeVisible();
  for (const [theme, width, columns] of [["light", 1440, 2], ["dark", 360, 1]]) {
    await page.evaluate(value => { document.documentElement.dataset.theme = value; }, theme);
    await page.setViewportSize({ width, height: 720 });
    await page.evaluate(() => document.fonts.ready);
    await expectTileLabelsFit(keyboard, `${theme} ${width}px`);
    const tiles = await workspace.getByRole("listitem").evaluateAll(items => items.map(item => ({
      fits: item.scrollWidth <= item.clientWidth + 1,
      left: item.getBoundingClientRect().left,
      top: item.getBoundingClientRect().top,
      width: item.getBoundingClientRect().width,
    })));
    expect(tiles.every(tile => tile.fits)).toBe(true);
    expect(new Set(tiles.map(tile => tile.left)).size).toBe(columns);
    expect(new Set(tiles.map(tile => tile.top)).size).toBe(tiles.length / columns);
    expect(Math.max(...tiles.map(tile => tile.width)) - Math.min(...tiles.map(tile => tile.width))).toBeLessThan(1);
  }
  const compressedList = await page.addStyleTag({ content: ".ccc-peripheral-list { inline-size: 106px; }" });
  await expectTileLabelsFit(keyboard, "106px tile during resize");
  await compressedList.evaluate(element => element.remove());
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
  const mouse = deviceTile(workspace, "无线鼠标");
  await expectBatteryFill(mouse, 68);
  await expect(mouse.locator("[data-battery-fill]")).toHaveAttribute("fill", "var(--ccc-fact-success)");
  await expect(mouse.locator("[data-battery-fill]")).toHaveCSS("transition-duration", "0s");
  await expect.poll(() => readCount(page)).toBe(3);
  await page.evaluate(() => { window.__uiFixture.peripheralBatteries.devices[0].battery.percent = 18; });
  await page.clock.fastForward(60_000);
  await expect.poll(() => readCount(page)).toBe(4);
  await expect(mouse.getByRole("meter")).toHaveAttribute("aria-valuenow", "18");
  await expectBatteryFill(mouse, 18);
  await expect(mouse.locator("[data-battery-fill]")).toHaveAttribute("fill", "var(--ccc-chart-alert)");
  await expect(mouse.getByText("电量偏低")).toBeVisible();
  await openWorkspace(page, "概览");
  await page.clock.fastForward(60_000);
  expect(await readCount(page)).toBe(4);
  await openWorkspace(page, "外设电量");
  await expect.poll(() => readCount(page)).toBe(5);
});
