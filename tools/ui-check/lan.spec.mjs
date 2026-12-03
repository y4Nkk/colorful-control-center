import { test, expect } from "@playwright/test";
import { MOCK_IPC } from "./mock-ipc.mjs";
import { openPowerArea } from "./workspace.mjs";

const card = page => page.getByRole("region", { name: "网络驱动策略", exact: true });
const dialog = page => page.getByRole("dialog", { name: "更改网卡电源设置" });
const edit = page => card(page).getByRole("button", { name: "更改网卡设置" }).click();
const preview = page => dialog(page).getByRole("button", { name: "预览网卡更改" }).click();
const submit = page => dialog(page).getByRole("button", { name: "确认应用网卡设置" }).click();

test.beforeEach(async ({ page }) => {
  await page.addInitScript({ content: MOCK_IPC });
  await page.addInitScript(() => {
    const values = { selectiveSuspend: false, wakeOnMagicPacket: false, wakeOnPattern: null,
      deviceSleepOnDisconnect: null, arpOffload: null, nsOffload: null, d0PacketCoalescing: null, rsnRekeyOffload: null };
    window.__uiFixture.lan.frame.devices = [
      { name: "网卡一", identity: { instance: "00000000-0000-0000-0000-000000000001", pnpId: "PCI-A", driver: "驱动 1" }, values },
      { name: "网卡二", identity: { instance: "00000000-0000-0000-0000-000000000002", pnpId: "PCI-B", driver: "驱动 2" },
        values: { ...values, selectiveSuspend: null, wakeOnMagicPacket: null } },
    ];
  });
  await page.goto("/");
  await openPowerArea(page, "电源设置");
});

test("宽窄窗口的网卡选择、编辑入口与当前状态对齐", async ({ page }) => {
  const panel = card(page);
  const picker = panel.getByRole("combobox", { name: "网卡", exact: true });
  const editButton = panel.getByRole("button", { name: "更改网卡设置", exact: true });
  const status = panel.getByLabel("当前网卡电源管理", { exact: true });
  for (const width of [1440, 360]) {
    await test.step(width + " px", async () => {
      await page.setViewportSize({ width, height: 900 });
      await expect(picker).toBeVisible();
      await expect(editButton).toBeVisible();
      await expect(status).toBeVisible();
      const [selection, action, value] = await Promise.all([picker.boundingBox(), editButton.boundingBox(), status.boundingBox()]);
      expect(selection.height).toBe(32);
      expect(action.height).toBe(selection.height);
      expect(action.x + action.width).toBeCloseTo(selection.x + selection.width, 0);
      expect(value.x + value.width).toBeCloseTo(selection.x + selection.width, 0);
      expect(value.y).toBeGreaterThanOrEqual(selection.y + selection.height);
      expect(action.y).toBeGreaterThanOrEqual(value.y + value.height);
      expect(selection.x + selection.width).toBeLessThanOrEqual(width);
    });
  }
});

test("开启与关闭的网卡状态在浅色与深色主题显示对应圆点", async ({ page }) => {
  const panel = card(page);
  await page.evaluate(() => { window.__uiFixture.lan.frame.devices[0].values.wakeOnMagicPacket = true; });
  await panel.getByRole("button", { name: "重新读取网络驱动策略", exact: true }).click();
  const facts = panel.getByLabel("当前网卡电源管理");
  const enabled = facts.getByText("开启", { exact: true });
  const disabled = facts.getByText("关闭", { exact: true });
  await expect(enabled).toHaveAttribute("data-tone", "success");
  await expect(disabled).toHaveAttribute("data-tone", "neutral");
  const dotColor = status => status.evaluate(node => getComputedStyle(node, "::before").backgroundColor);
  for (const [theme, green] of [["light", "rgb(30, 142, 62)"], ["dark", "rgb(48, 209, 88)"]]) {
    await page.evaluate(theme => { document.documentElement.dataset.theme = theme; }, theme);
    expect(await dotColor(enabled)).toBe(green);
    expect(await dotColor(disabled)).toBe(await disabled.evaluate(node => getComputedStyle(node).color));
  }
});

test("按网卡呈现驱动支持的项目，预览后同一批应用并回读", async ({ page }) => {
  await edit(page);
  await expect(dialog(page).getByRole("switch")).toHaveCount(2);
  await dialog(page).getByRole("switch", { name: "网卡按需休眠" }).click();
  await dialog(page).getByRole("switch", { name: "网络唤醒（Wake-on-LAN）", exact: true }).click();
  await preview(page);
  await expect(dialog(page)).toContainText("所选网卡会短暂断开");
  await expect(dialog(page).getByRole("group", { name: "目标值" })).toHaveCount(2);
  expect(await page.evaluate(() => window.__uiFixture.calls.filter(call => call.command === "apply_lan_policy"))).toEqual([]);
  await submit(page);
  await expect.poll(() => page.evaluate(() => window.__uiFixture.lan.frame.devices[0].values.wakeOnMagicPacket)).toBe(true);
  expect(await page.evaluate(() => window.__uiFixture.lan.frame.devices[1].values.wakeOnMagicPacket)).toBe(null);
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 360, height: 900 });
  const recovery = card(page).getByRole("group", { name: "初始设置", exact: true });
  const restoreButton = recovery.getByRole("button", { name: "恢复网络驱动策略" });
  await expect(restoreButton).toBeVisible();
  const [label, action] = await Promise.all([recovery.getByText("初始设置", { exact: true }).boundingBox(), restoreButton.boundingBox()]);
  expect(label.y + label.height / 2).toBeCloseTo(action.y + action.height / 2, 0);
  await restoreButton.click();
  const restore = page.getByRole("dialog", { name: "恢复网络驱动策略" });
  await expect(restore).toContainText("网卡按需休眠");
  await restore.getByRole("button", { name: "确认恢复" }).click();
  await expect.poll(() => page.evaluate(() => window.__uiFixture.lan.frame.devices[0].values.wakeOnMagicPacket)).toBe(false);
});

test("窄窗下卡片优先显示断线休眠和网络唤醒，编辑器说明完整字段", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 720 });
  await page.evaluate(() => {
    const values = window.__uiFixture.lan.frame.devices[0].values;
    Object.assign(values, { deviceSleepOnDisconnect: false, wakeOnPattern: true, arpOffload: true, nsOffload: true });
  });
  const panel = card(page);
  await panel.getByRole("button", { name: "重新读取网络驱动策略", exact: true }).click();
  const fields = [
    ["网络唤醒（Wake-on-LAN）", /专用唤醒包（Magic Packet）/],
    ["IPv4 地址应答（ARP Offload）", /电脑睡眠时.+IPv4 地址/],
    ["IPv6 地址应答（NS Offload）", /电脑睡眠时.+IPv6 地址/],
  ];
  const summary = panel.getByLabel("当前网卡电源管理", { exact: true });
  await expect(summary.locator("dt")).toHaveText(["网卡断线休眠", "网络唤醒"]);
  await expect(panel.getByText("IPv4 地址应答（ARP Offload）", { exact: true })).toHaveCount(0);
  await edit(page);
  const editor = dialog(page);
  for (const [name, detail] of fields) {
    const row = editor.getByRole("group", { name, exact: true });
    const toggle = row.getByRole("switch", { name, exact: true });
    await expect(toggle).toHaveAccessibleDescription(detail);
    await toggle.click();
    const [copy, control] = await Promise.all([row.locator(".ccc-setting-copy").boundingBox(), toggle.boundingBox()]);
    expect(copy.x + copy.width).toBeLessThan(control.x);
  }
  await preview(page);
  for (const [name] of fields) await expect(editor.getByText(name, { exact: true })).toHaveCount(2);
  expect(await editor.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
});

test("没有可用字段的网卡提供明确状态", async ({ page }) => {
  await card(page).getByRole("combobox", { name: "网卡" }).click();
  await page.getByRole("option", { name: "网卡二", exact: true }).click();
  await expect(card(page)).toContainText("当前驱动未提供可配置的电源管理设置");
  await expect(card(page).getByRole("button", { name: "更改网卡设置" })).toHaveCount(0);
});

test("预览错误可重试，驱动变化后拒绝旧确认", async ({ page }) => {
  await page.evaluate(() => { window.__uiFixture.lanPreviewFault = "Windows 无法确认驱动状态"; });
  await edit(page);
  await dialog(page).getByRole("switch", { name: "网卡按需休眠" }).click();
  await preview(page);
  await expect(dialog(page).getByRole("alert")).toContainText("Windows 无法确认驱动状态");
  await page.evaluate(() => { window.__uiFixture.lanPreviewFault = null; });
  await preview(page);
  await page.evaluate(() => { window.__uiFixture.lan.revision = "new-driver"; });
  await submit(page);
  await expect(card(page).getByRole("alert")).toContainText("已变化");
  expect(await page.evaluate(() => window.__uiFixture.lan.frame.devices[0].values.selectiveSuspend)).toBe(false);
});
