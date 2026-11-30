import { test, expect } from "@playwright/test";
import { MOCK_IPC } from "./mock-ipc.mjs";
import { openPowerArea } from "./workspace.mjs";

const title = "外设接口按需休眠";
const ac = "插电时的" + title;
const dc = "电池供电时的" + title;
const panel = page => page.getByRole("region", { name: title, exact: true });
const reload = page => panel(page).getByRole("button", { name: "重新读取" + title }).click();
const field = (page, name) => panel(page).getByRole("combobox", { name, exact: true });
const editor = page => panel(page).getByRole("button", { name: "更改外设休眠设置" }).click();
const submit = page => panel(page).getByRole("button", { name: "应用外设休眠设置" });
const writes = page => page.evaluate(() => window.__uiFixture.calls.filter(call => /^(apply_usb_policy|restore_usb_policy)$/.test(call.command)));
async function select(page, name, option) {
  await field(page, name).click();
  await page.getByRole("option", { name: option, exact: true }).click();
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript({ content: MOCK_IPC });
  await page.addInitScript(() => {
    const id = "55555555-5555-5555-5555-555555555555", standard = "381b4222-f694-41f0-9685-ff5bb260df2e";
    const data = window.__uiFixture;
    data.windowsPlans = { activeId: id, plans: [{ id, name: "办公自定义" }, { id: standard, name: "平衡" }] };
    data.usb.plans = [{ id, ac: false, dc: true }, { id: standard, ac: false, dc: false }];
  });
  await page.goto("/");
  await openPowerArea(page, "电源设置");
});

test("自定义活动计划独立编辑插电值，确认前使用全局事实列表预览", async ({ page }) => {
  await expect(panel(page)).toContainText("办公自定义");
  const facts = panel(page).locator('dl[aria-label="活动计划的外设接口休眠状态"]');
  await expect(facts.locator("dt[data-icon=plug]")).toHaveText("插电时");
  await expect(facts.locator("dt[data-icon=battery]")).toHaveText("电池供电时");
  await expect(facts.locator('.ccc-fact-status[data-tone="neutral"]')).toHaveText("关闭");
  await expect(facts.locator('.ccc-fact-status[data-tone="success"]')).toHaveText("开启");
  await editor(page);
  await select(page, ac, "开启");
  await expect(panel(page).getByRole("group", { name: "目标值" }).locator("strong")).toHaveText("开启");
  expect(await writes(page)).toHaveLength(0);
  await submit(page).click();
  await expect(facts.locator('.ccc-fact-status[data-tone="success"]')).toHaveCount(2);
  expect((await writes(page))[0].args.request.values).toEqual({ ac: true, dc: null });
  expect(await page.evaluate(() => window.__uiFixture.usb.plans.map(({ ac }) => ac))).toEqual([true, false]);
});

test("恢复按保存的计划和字段执行，保留其他电源设置与当前计划", async ({ page }) => {
  await editor(page); await select(page, ac, "开启"); await submit(page).click();
  await expect(panel(page).getByRole("button", { name: "恢复" + title })).toBeVisible();
  await page.evaluate(() => {
    const { usb, windowsPlans } = window.__uiFixture;
    usb.plans[0].dc = false;
    windowsPlans.activeId = windowsPlans.plans[1].id;
  });
  await reload(page);
  await panel(page).getByRole("button", { name: "恢复" + title }).click();
  const dialog = page.getByRole("dialog", { name: "恢复" + title, exact: true });
  await expect(dialog).toContainText("办公自定义");
  await dialog.getByRole("button", { name: "确认恢复" }).click();
  await expect(panel(page).getByRole("button", { name: "恢复" + title })).toHaveCount(0);
  expect(await page.evaluate(() => [window.__uiFixture.usb.plans[0].ac, window.__uiFixture.usb.plans[0].dc,
    window.__uiFixture.windowsPlans.activeId])).toEqual([false, false, "381b4222-f694-41f0-9685-ff5bb260df2e"]);
});

test("未知现值和 Windows 权限分开解释，授权只影响对应供电来源", async ({ page }) => {
  await page.evaluate(() => {
    window.__uiFixture.usb.plans[0].dc = null;
    window.__uiFixture.usb.acBlockedReason = "Windows 拒绝插电设置";
  });
  await reload(page);
  await expect(panel(page)).toContainText("Windows 拒绝插电设置");
  await expect(panel(page).locator('.ccc-fact-status[data-tone="warning"]')).toHaveText("未知");
  await expect(panel(page).getByRole("button", { name: "更改外设休眠设置" })).toHaveCount(0);
  await page.evaluate(() => { window.__uiFixture.usb.acBlockedReason = null; });
  await reload(page);
  await editor(page);
  await expect(field(page, dc)).toBeDisabled();
  await select(page, ac, "开启"); await submit(page).click();
  expect((await writes(page))[0].args.request.values).toEqual({ ac: true, dc: null });
});

test("活动计划在预览后变化时拒绝写入", async ({ page }) => {
  await editor(page); await select(page, ac, "开启");
  await page.evaluate(() => { window.__uiFixture.windowsPlans.activeId = window.__uiFixture.windowsPlans.plans[1].id; });
  await submit(page).click();
  await expect(panel(page).getByRole("alert")).toContainText("已变化");
  expect(await page.evaluate(() => window.__uiFixture.usb.plans.every(plan => !plan.ac))).toBe(true);
});

test("窄窗口保留供电标签、图标和编辑入口", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 1000 });
  await panel(page).scrollIntoViewIfNeeded();
  await expect(panel(page).getByText("电池供电时", { exact: true })).toBeVisible();
  expect(await panel(page).evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
  expect(await page.evaluate(() => window.__uiFixture.faults)).toEqual([]);
});
