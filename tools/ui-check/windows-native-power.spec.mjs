import { test, expect } from "@playwright/test";
import { MOCK_IPC } from "./mock-ipc.mjs";
import { openPowerArea } from "./workspace.mjs";

test.beforeEach(async ({ page }) => {
  await page.addInitScript({ content: MOCK_IPC });
  await page.goto("/");
  await openPowerArea(page, "电源设置");
});

async function selectPlan(page, root, name, plan) {
  await root.getByRole("combobox", { name, exact: true }).click();
  await page.getByRole("option", { name: plan, exact: true }).click();
}

test("Windows 定时节能按周一至周日单行展示，并保存跨午夜时段", async ({ page }) => {
  const region = page.getByRole("region", { name: "Windows 定时节能", exact: true });
  await region.getByRole("button", { name: "设置时段" }).click();
  const dialog = page.getByRole("dialog", { name: "设置 Windows 节能时段" });
  const repeatDates = dialog.getByRole("group", { name: "重复日期", exact: true });
  const days = repeatDates.getByRole("button");
  for (const width of [1100, 900, 360]) {
    await page.setViewportSize({ width, height: 720 });
    const row = await repeatDates.boundingBox();
    const buttons = await days.evaluateAll(elements => elements.map(element => {
      const { left, top, right } = element.getBoundingClientRect();
      return { left, top, right, fits: element.scrollWidth <= element.clientWidth + 1 };
    }));
    expect(buttons).toHaveLength(7);
    for (const [index, button] of buttons.entries()) {
      expect(button.top, `窗口宽度 ${width}px`).toBe(buttons[0].top);
      expect(button.left).toBeGreaterThanOrEqual(index === 0 ? row.x : buttons[index - 1].right);
      expect(button.right).toBeLessThanOrEqual(row.x + row.width + 1);
      expect(button.fits).toBe(true);
    }
  }
  await expect(days).toHaveText(["周一", "周二", "周三", "周四", "周五", "周六", "周日"]);
  await selectPlan(page, dialog, "时段内的电源计划", "办公自定义");
  await repeatDates.getByRole("button", { name: "周一", exact: true }).click();
  await repeatDates.getByRole("button", { name: "周五", exact: true }).click();
  await repeatDates.getByRole("button", { name: "周六", exact: true }).focus();
  await page.keyboard.press("Tab");
  await expect(repeatDates.getByRole("button", { name: "周日", exact: true })).toBeFocused();
  await page.keyboard.press("Space");
  await dialog.locator('input[aria-label="开始时间"]').fill("22:30");
  await dialog.locator('input[aria-label="结束时间"]').fill("06:45");
  await dialog.getByLabel("定时节能电量上限", { exact: true }).fill("40");
  await expect(dialog).toContainText("次日结束");
  await dialog.getByRole("button", { name: "保存节能时段", exact: true }).click();
  expect(await page.evaluate(() => window.__uiFixture.windowsRules.schedule)).toEqual({
    plan: "55555555-5555-5555-5555-555555555555", weekdays: [0, 1, 5],
    startMinute: 1350, endMinute: 405, batteryAtMost: 40,
  });
  await page.keyboard.press("Escape");
  await expect(region).toContainText("周一、周五、周日 · 22:30–06:45");
  await expect(region).toContainText("40% 及以下");
  const timeline = region.getByRole("img", { name: "Windows 节能时段：22:30到24:00，00:00到06:45" });
  await expect(timeline.locator("[data-energy-slot='0']")).toHaveAttribute("x", "562.5");
  await expect(timeline.locator("[data-energy-slot='1']")).toHaveAttribute("width", "168.75");
  await region.getByRole("button", { name: "编辑时段" }).click();
  await expect(repeatDates.getByRole("button", { pressed: true })).toHaveText(["周一", "周五", "周日"]);
  await page.keyboard.press("Escape");
  await region.getByRole("button", { name: "停用定时节能" }).click();
  await expect.poll(() => page.evaluate(() => window.__uiFixture.windowsRules.schedule)).toBe(null);
});

test("供电自动切换保存插电、电池和唤醒目标", async ({ page }) => {
  await page.getByRole("region", { name: "供电自动切换" }).getByRole("button", { name: "设置供电规则" }).click();
  const dialog = page.getByRole("dialog", { name: "设置供电切换规则" });
  await selectPlan(page, dialog, "接入外接电源的电源计划", "卓越性能");
  await selectPlan(page, dialog, "切到电池供电的电源计划", "平衡");
  await selectPlan(page, dialog, "系统唤醒的电源计划", "办公自定义");
  await dialog.getByRole("button", { name: "保存供电规则" }).click();
  expect(await page.evaluate(() => window.__uiFixture.windowsRules)).toEqual({
    schedule: null, ac: "11111111-1111-1111-1111-111111111111",
    battery: "381b4222-f694-41f0-9685-ff5bb260df2e", resume: "55555555-5555-5555-5555-555555555555",
  });
});

test("无厂商能力时主卡统一显示 Windows 供电，校准助手对比容量", async ({ page }) => {
  const battery = page.getByRole("region", { name: "电池与充电", exact: true });
  await expect(battery).toContainText("外接电源");
  await expect(battery.getByRole("meter", { name: "当前电量" })).toHaveAttribute("aria-valuetext", "62%");
  await expect(page.getByRole("region", { name: "平台电源", exact: true })).toHaveCount(0);
  const card = page.getByRole("region", { name: "电池校准", exact: true });
  await expect(card).toContainText("48.0 Wh");
  await expect(card.getByRole("button", { name: "开始电池校准" })).toHaveCount(0);
  await card.getByRole("button", { name: "校准指引" }).click();
  const guide = page.getByRole("dialog", { name: "电池校准指引" });
  await expect(guide.getByLabel("Windows 电池报告")).toContainText("充放电功率");
  await guide.getByRole("button", { name: "记录校准前读数" }).click();
  await page.evaluate(() => { window.__uiFixture.batteryHealth = { status: "charging", designMwh: 50000,
    fullMwh: 49000, remainingMwh: 41000, chargeRateMw: 7300 }; });
  await guide.getByRole("button", { name: "重新读取电池报告" }).click();
  await expect(guide.getByRole("group", { name: "当前值" })).toContainText("48.0 Wh");
  await expect(guide.getByRole("group", { name: "目标值" })).toContainText("49.0 Wh");
});
