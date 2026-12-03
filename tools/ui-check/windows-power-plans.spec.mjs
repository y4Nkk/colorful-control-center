import { test, expect } from "@playwright/test";
import { MOCK_IPC } from "./mock-ipc.mjs";
import { openPowerArea } from "./workspace.mjs";

const HIGH = "22222222-2222-2222-2222-222222222222";
const ULTIMATE = "11111111-1111-1111-1111-111111111111";
const OFFICE = "55555555-5555-5555-5555-555555555555";
const section = page => page.getByRole("region", { name: "Windows 电源计划", exact: true });
const cards = page => section(page).getByRole("group", { name: "选择计划", exact: true }).getByRole("radio");
const card = (page, name) => cards(page).and(section(page).getByRole("radio", { name: new RegExp(`^${name}`) }));
const applyButton = page => section(page).getByRole("button", { name: "应用电源计划", exact: true });
const reread = page => section(page).getByRole("button", { name: "重新读取 Windows 电源计划", exact: true }).click();
const writes = page => page.evaluate(() => window.__uiFixture.calls
  .filter(call => call.command === "apply_windows_power_plan").map(call => call.args.request.targetId));
const layout = page => section(page).evaluate(panel => ({
  cards: [...panel.querySelectorAll('.ccc-windows-plan-options input[type="radio"]')]
    .map(node => node.getBoundingClientRect().toJSON()),
  action: panel.querySelector("[data-configuration-apply]").getBoundingClientRect().toJSON(),
}));
const activeMark = page => section(page).getByRole("img", { name: "当前启用", exact: true });
const activeText = page => section(page).getByText("当前启用", { exact: true });

test.beforeEach(async ({ page }) => {
  await page.addInitScript({ content: MOCK_IPC });
  await page.addInitScript(({ high, ultimate }) => {
    window.__uiFixture.usb.plans = [{ id: high, ac: true, dc: true }, { id: ultimate, ac: false, dc: false }];
  }, { high: HIGH, ultimate: ULTIMATE });
  await page.goto("/");
  await openPowerArea(page, "电源设置");
  await expect(cards(page)).toHaveCount(4);
  await expect(card(page, "高性能")).toBeChecked();
});

test("全部计划以卡片平铺，点选后预览并应用", async ({ page }) => {
  for (const name of ["平衡", "卓越性能", "办公自定义"]) await expect(card(page, name)).toBeVisible();
  await expect(card(page, "高性能")).toHaveAccessibleName(/高性能\s*当前启用/);
  await expect(activeMark(page)).toHaveCount(1);
  await expect(activeText(page)).toHaveCount(0);
  await expect(section(page).getByRole("status")).toHaveCount(0);
  await card(page, "办公自定义").click();

  await expect(card(page, "办公自定义")).toBeChecked();
  await expect(card(page, "办公自定义")).toHaveAccessibleName(/办公自定义\s*待应用/);
  await expect(card(page, "高性能")).toHaveAccessibleName(/高性能\s*当前启用/);
  await expect(activeMark(page)).toHaveCount(1);
  await expect(activeText(page)).toHaveCount(0);
  await expect(applyButton(page)).toBeVisible();
  for (const width of [1440, 360]) {
    await page.setViewportSize({ width, height: 900 });
    if (width === 360) await expect(page.locator(".ccc-shell")).toHaveClass(/\bis-collapsed\b/);
    const { cards: rects, action } = await layout(page);
    const right = Math.max(...rects.map(rect => rect.x + rect.width));
    const bottom = Math.max(...rects.map(rect => rect.y + rect.height));
    expect(action.y).toBeGreaterThanOrEqual(bottom);
    expect(Math.abs(action.x + action.width - right)).toBeLessThanOrEqual(1);
    if (width === 1440) {
      expect(new Set(rects.map(rect => Math.round(rect.y))).size).toBe(1);
      expect(rects.every(rect => Math.abs(rect.width - rects[0].width) <= 1)).toBe(true);
    } else {
      expect(new Set(rects.map(rect => Math.round(rect.y))).size).toBe(2);
      expect(new Set(rects.map(rect => Math.round(rect.x))).size).toBe(2);
      expect(rects.every(rect => Math.abs(rect.width - rects[0].width) <= 1)).toBe(true);
    }
  }
  await page.setViewportSize({ width: 1000, height: 720 });
  expect(await writes(page)).toEqual([]);
  const usbReads = () => page.evaluate(() => window.__uiFixture.calls.filter(call => call.command === "read_usb_policy").length);
  const before = await usbReads();
  await applyButton(page).click();
  await expect(applyButton(page)).toHaveCount(0);
  await expect(card(page, "办公自定义")).toBeChecked();
  await expect(card(page, "办公自定义")).toHaveAccessibleName(/办公自定义\s*当前启用/);
  await expect(activeMark(page)).toHaveCount(1);
  expect(await writes(page)).toEqual([OFFICE]);
  await expect.poll(usbReads).toBeGreaterThan(before);

  await expect(section(page).getByRole("button", { name: "恢复初始计划", exact: true })).toHaveCount(0);
  await card(page, "高性能").click();
  await expect(applyButton(page)).toBeVisible();
  await expect(section(page).getByRole("status")).toHaveText("待应用");
  await card(page, "办公自定义").click();
  await expect(applyButton(page)).toHaveCount(0);
  await expect(card(page, "办公自定义")).toBeChecked();
  await card(page, "高性能").click();
  await expect(applyButton(page)).toBeVisible();
  expect(await writes(page)).toEqual([OFFICE]);
  await applyButton(page).click();
  await expect(applyButton(page)).toHaveCount(0);
  await expect(card(page, "高性能")).toBeChecked();
  await expect(section(page).getByRole("status")).toHaveCount(0);
  expect(await writes(page)).toEqual([OFFICE, HIGH]);
});

test("窗口重新聚焦后同步外部计划和 USB 读数，过时预览保持失效", async ({ page }) => {
  await page.setViewportSize({ width: 610, height: 700 });
  await card(page, "办公自定义").click();
  await expect(applyButton(page)).toBeVisible();
  const usb = page.getByRole("region", { name: "外设接口按需休眠", exact: true });
  await expect(usb.locator("dd")).toHaveText(["开启", "开启"]);
  await page.evaluate(id => {
    window.__uiFixture.windowsPlans.activeId = id;
    window.dispatchEvent(new Event("focus"));
  }, ULTIMATE);
  await expect(card(page, "卓越性能")).toBeChecked();
  await expect(card(page, "卓越性能")).toHaveAccessibleName(/卓越性能\s*当前启用/);
  await expect(activeMark(page)).toHaveCount(1);
  await expect(usb.locator("dd")).toHaveText(["关闭", "关闭"]);
  await expect(applyButton(page)).toHaveCount(0);
  await expect(section(page).getByText("电源计划已变化，请重新选择。")).toBeVisible();
  await page.evaluate(id => {
    window.__uiFixture.windowsPlans.activeId = id;
    window.dispatchEvent(new Event("focus"));
  }, HIGH);
  await expect(card(page, "高性能")).toBeChecked();
  await expect(applyButton(page)).toHaveCount(0);
  expect(await writes(page)).toEqual([]);
});

test("Windows 写权限和电池校准分别限制切换", async ({ page }) => {
  const disabled = async () => { for (const radio of await cards(page).all()) await expect(radio).toBeDisabled(); };
  const reason = "Windows 电源计划切换权限检查：组策略阻止了此操作 (1260)";
  await page.evaluate(message => { window.__uiFixture.windowsPlansBlockedReason = message; }, reason);
  await reread(page);
  await disabled();
  await expect(card(page, "高性能")).toBeChecked();
  await expect(section(page).getByText(reason, { exact: true })).toBeVisible();
  await page.evaluate(() => { window.__uiFixture.windowsPlansBlockedReason = null; });
  await reread(page);
  for (const radio of await cards(page).all()) await expect(radio).toBeEnabled();
  await page.evaluate(() => { window.__uiFixture.calibration.workerRunning = true; });
  await reread(page);
  await disabled();
  await expect(section(page).getByText(/电池校准正在接管/)).toBeVisible();
  expect(await writes(page)).toEqual([]);
});

test("读取失败、单一计划和系统拒绝写入都有实际反馈", async ({ page }) => {
  await page.evaluate(() => { window.__uiFixture.windowsPlansWriteFault = "Windows 拒绝激活电源计划"; });
  await card(page, "平衡").click();
  await applyButton(page).click();
  await expect(section(page).getByRole("alert")).toHaveText("Windows 拒绝激活电源计划");
  await expect(card(page, "平衡")).toBeChecked();
  await expect(card(page, "平衡")).toHaveAccessibleName(/平衡\s*待应用/);
  await expect(applyButton(page)).toBeVisible();

  await page.evaluate(() => { window.__uiFixture.windowsPlansReadFault = "暂时无法读取 Windows 电源计划"; });
  await reread(page);
  await expect(section(page).getByRole("alert")).toHaveText("暂时无法读取 Windows 电源计划");
  await expect(cards(page)).toHaveCount(0);
  await page.evaluate(() => {
    const data = window.__uiFixture;
    data.windowsPlansReadFault = null;
    data.windowsPlans.plans = data.windowsPlans.plans.filter(plan => plan.id === data.windowsPlans.activeId);
  });
  await reread(page);
  await expect(cards(page)).toHaveCount(1);
  await expect(card(page, "高性能")).toBeChecked();
  await expect(card(page, "高性能")).toBeDisabled();
  await expect(activeMark(page)).toHaveCount(1);
  await expect(section(page).getByText("Windows 目前只提供一个电源计划。", { exact: true })).toBeVisible();
  await expect(section(page).getByRole("alert")).toHaveCount(0);
});
