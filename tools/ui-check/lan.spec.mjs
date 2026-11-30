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
  const status = panel.getByText("关闭", { exact: true }).first();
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
      expect(selection.x + selection.width).toBeLessThanOrEqual(width);
    });
  }
});

test("按网卡呈现驱动支持的项目，预览后同一批应用并回读", async ({ page }) => {
  await edit(page);
  await expect(dialog(page).getByRole("switch")).toHaveCount(2);
  await dialog(page).getByRole("switch", { name: "网卡按需休眠" }).click();
  await dialog(page).getByRole("switch", { name: "魔术包唤醒" }).click();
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
