import { test, expect } from "@playwright/test";
import { MOCK_IPC } from "./mock-ipc.mjs";
import { openPowerArea } from "./workspace.mjs";

const title = "外设接口按需休眠";
const editLabel = "更改外设休眠设置";
const ac = "插电时的" + title;
const dc = "电池供电时的" + title;
const panel = page => page.getByRole("region", { name: title, exact: true });
const readings = page => panel(page).getByLabel("活动计划的外设接口休眠状态", { exact: true });
const reload = page => panel(page).getByRole("button", { name: "重新读取" + title }).click();
const editButton = page => panel(page).getByRole("button", { name: editLabel, exact: true });
const restoreButton = page => panel(page).getByRole("button", { name: "恢复" + title, exact: true });
const editor = page => editButton(page).click();
const editDialog = page => page.getByRole("dialog", { name: editLabel, exact: true });
const field = (page, name) => editDialog(page).getByRole("combobox", { name, exact: true });
const submit = page => editDialog(page).getByRole("button", { name: "应用外设休眠设置" });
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
  const facts = readings(page);
  await expect(facts.locator("dt[data-icon=plug]")).toHaveText("插电时");
  await expect(facts.locator("dt[data-icon=battery]")).toHaveText("电池供电时");
  await expect(facts.locator('dd[data-enabled="false"]')).toHaveText("关闭");
  await expect(facts.locator('dd[data-enabled="true"]')).toHaveText("开启");
  await editor(page);
  await expect(editDialog(page)).toBeVisible();
  await expect(editDialog(page).getByRole("heading", { name: editLabel })).toBeFocused();
  await expect(editDialog(page)).toContainText("活动计划 · 办公自定义");
  await expect(panel(page).locator('[role="combobox"]:not(dialog *)')).toHaveCount(0);
  await select(page, ac, "开启");
  await expect(editDialog(page).getByRole("group", { name: "目标值" }).locator("strong")).toHaveText("开启");
  expect(await writes(page)).toHaveLength(0);
  await submit(page).click();
  await expect(editDialog(page)).toBeHidden();
  await expect(editButton(page)).toBeFocused();
  await expect(facts.locator('dd[data-enabled="true"]')).toHaveCount(2);
  expect((await writes(page))[0].args.request.values).toEqual({ ac: true, dc: null });
  expect(await page.evaluate(() => window.__uiFixture.usb.plans.map(({ ac }) => ac))).toEqual([true, false]);
});

test("取消和 Esc 关闭弹窗，重新打开时从系统读数开始编辑", async ({ page }) => {
  await editor(page);
  await select(page, ac, "开启");
  await editDialog(page).getByRole("button", { name: "取消编辑" }).click();
  await expect(editDialog(page)).toBeHidden();
  await expect(editButton(page)).toBeFocused();
  await editor(page);
  await expect(field(page, ac)).toHaveText("关闭");
  await expect(submit(page)).toBeDisabled();
  await field(page, ac).click();
  await page.keyboard.press("Escape");
  await expect(editDialog(page)).toBeVisible();
  await expect(field(page, ac)).toHaveAttribute("aria-expanded", "false");
  await page.keyboard.press("Escape");
  await expect(editDialog(page)).toBeHidden();
  await expect(editButton(page)).toBeFocused();
  expect(await writes(page)).toHaveLength(0);
});

test("恢复按保存的计划和字段执行，保留其他电源设置与当前计划", async ({ page }) => {
  await editor(page); await select(page, ac, "开启"); await submit(page).click();
  await expect(restoreButton(page)).toBeVisible();
  await page.evaluate(() => {
    const { usb, windowsPlans } = window.__uiFixture;
    usb.plans[0].dc = false;
    windowsPlans.activeId = windowsPlans.plans[1].id;
  });
  await reload(page);
  await restoreButton(page).click();
  const dialog = page.getByRole("dialog", { name: "恢复" + title, exact: true });
  await expect(dialog).toContainText("办公自定义");
  await dialog.getByRole("button", { name: "确认恢复" }).click();
  await expect(restoreButton(page)).toHaveCount(0);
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
  await expect(readings(page).locator('dd[data-enabled="unknown"]')).toHaveText("未知");
  await expect(editButton(page)).toHaveCount(0);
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
  await expect(editDialog(page)).toBeHidden();
  await expect(panel(page).getByRole("alert")).toContainText("已变化");
  expect(await page.evaluate(() => window.__uiFixture.usb.plans.every(plan => !plan.ac))).toBe(true);
  await editor(page);
  await expect(editDialog(page)).toContainText("活动计划 · 平衡");
  await expect(submit(page)).toBeDisabled();
});

test("读取失败在卡内提示，刷新后恢复计划状态和入口", async ({ page }) => {
  await page.evaluate(() => { window.__uiFixture.usbReadFault = "Windows 暂时无法读取休眠设置"; });
  await reload(page);
  await expect(panel(page).getByRole("alert")).toContainText("Windows 暂时无法读取休眠设置");
  await expect(readings(page)).toHaveCount(0);
  await expect(editButton(page)).toHaveCount(0);
  await page.evaluate(() => { window.__uiFixture.usbReadFault = null; });
  await reload(page);
  await expect(panel(page).getByRole("alert")).toHaveCount(0);
  await expect(readings(page)).toContainText("开启");
  await expect(editButton(page)).toBeVisible();
  expect(await writes(page)).toHaveLength(0);
});

test("双供电状态随卡宽重排，更改与恢复跟随卡片底边", async ({ page }) => {
  await page.evaluate(() => {
    const { windowsPlans, usb, lan } = window.__uiFixture;
    const { id, name } = windowsPlans.plans[0];
    usb.initial = [{ id, name, values: { ac: false, dc: null } }];
    lan.frame.devices = [{ name: "隔离网卡", identity: { instance: "00000000-0000-0000-0000-000000000001", pnpId: "PCI-A", driver: "驱动" },
      values: { selectiveSuspend: true, wakeOnMagicPacket: false, wakeOnPattern: true, deviceSleepOnDisconnect: true,
        arpOffload: false, nsOffload: true, d0PacketCoalescing: true, rsnRekeyOffload: false } }];
  });
  await reload(page);
  const neighbor = page.getByRole("region", { name: "网络驱动策略", exact: true });
  await neighbor.getByRole("button", { name: "重新读取网络驱动策略", exact: true }).click();
  await expect(neighbor.getByLabel("当前网卡电源管理")).toBeVisible();
  await expect(restoreButton(page)).toBeVisible();

  for (const width of [1440, 1000, 360]) {
    await test.step(`${width} px`, async () => {
      await page.setViewportSize({ width, height: 900 });
      if (width === 360) await expect(page.getByRole("button", { name: "收起侧边栏", exact: true })).toHaveCount(0);
      const usb = panel(page);
      await usb.scrollIntoViewIfNeeded();
      await page.evaluate(() => document.fonts.ready.then(() => {}));
      const facts = readings(page);
      const [card, lan, acRow, dcRow, edit, restore] = await Promise.all([
        usb.boundingBox(), neighbor.boundingBox(), facts.locator(".ccc-usb-state-row").nth(0).boundingBox(),
        facts.locator(".ccc-usb-state-row").nth(1).boundingBox(), editButton(page).boundingBox(), restoreButton(page).boundingBox(),
      ]);
      expect(acRow.width).toBeCloseTo(dcRow.width, 0);
      const bottomInset = await usb.evaluate(node => {
        const style = getComputedStyle(node);
        return parseFloat(style.paddingBottom) + parseFloat(style.borderBottomWidth);
      });
      expect(card.y + card.height - restore.y - restore.height).toBeCloseTo(bottomInset, 0);
      if (width > 360) {
        expect(card.y).toBeCloseTo(lan.y, 0);
        expect(card.height).toBeCloseTo(lan.height, 0);
        expect(acRow.y).toBeCloseTo(dcRow.y, 0);
        expect(acRow.x + acRow.width).toBeCloseTo(dcRow.x, 0);
        if (width === 1440) expect(edit.y).toBeCloseTo(restore.y, 0);
      } else {
        expect(dcRow.y).toBeCloseTo(acRow.y + acRow.height, 0);
        expect(dcRow.x).toBeCloseTo(acRow.x, 0);
        expect(restore.y).toBeGreaterThan(edit.y);
        expect(restore.x).toBeCloseTo(edit.x, 0);
        expect(restore.width).toBeCloseTo(edit.width, 0);
        expect(await usb.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
      }
    });
  }
  expect(await writes(page)).toHaveLength(0);
});

test("窄窗口保留供电标签、图标和编辑入口", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 1000 });
  await panel(page).scrollIntoViewIfNeeded();
  await expect(panel(page).getByText("电池供电时", { exact: true })).toBeVisible();
  expect(await panel(page).evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
  await editor(page);
  await select(page, dc, "关闭");
  await expect(submit(page)).toBeVisible();
  expect(await editDialog(page).evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
  expect(await page.evaluate(() => window.__uiFixture.faults)).toEqual([]);
});
