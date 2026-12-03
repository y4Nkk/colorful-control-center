import { availableAction, configurationView, previewConfiguration, submitConfiguration } from "./configuration-review.mjs";
import { openWorkspace } from "./workspace.mjs";
import { test, expect } from "@playwright/test";
import { MOCK_IPC } from "./mock-ipc.mjs";
import { installMultiZoneFixture } from "./multizone-fixture.mjs";

const region = page => page.getByRole("region", { name: "多区键盘灯", exact: true });
const colors = page => region(page).getByRole("radiogroup", { name: "编辑多区灯区", exact: true });
const hexInput = page => region(page).getByRole("textbox", { name: "HEX", exact: true });
const mode = (page, name) => region(page).getByRole("radiogroup", { name: "多区键盘模式", exact: true }).getByRole("radio", { name, exact: true });
const writes = page => page.evaluate(() => window.__uiFixture.calls.filter(c => /^(apply_multi_zone_lighting|restore_multi_zone_lighting)$/.test(c.command)));
test.beforeEach(async ({ page }) => {
  await page.addInitScript({ content: MOCK_IPC });
  await page.addInitScript(installMultiZoneFixture);
  await page.goto("/"); await openWorkspace(page, "键盘与灯光");
});
async function editColor(page) {
  await colors(page).getByRole("radio", { name: "第4区", exact: true }).click();
  await expect(region(page).getByRole("group", { name: "第4区颜色", exact: true })).toBeVisible();
  await hexInput(page).fill("#112233");
  await hexInput(page).blur();
}
async function apply(page) {
  await submitConfiguration(await previewConfiguration(page, "多区键盘灯"));
}
test("四区和外围完整预览，编辑零写入且应用绑定来源", async ({ page }) => {
  const details = region(page).getByRole("button", { name: "当前保存配置", exact: true });
  await details.click();
  const dialog = page.getByRole("dialog", { name: "当前保存配置", exact: true });
  await expect(dialog.getByLabel("当前多区颜色预设")).toContainText("顶盖区");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(colors(page).getByRole("radio")).toHaveCount(6);
  await expect(hexInput(page)).toHaveCount(1);
  await expect(region(page).locator('button:has(> svg[data-icon="refresh"])')).toHaveCount(0);
  await editColor(page);
  const zone = region(page).locator('[data-keyboard-zone="3"]');
  await expect(zone).toHaveAttribute("data-zone-color", "#112233");
  await expect(zone).toHaveAttribute("data-selected", "true");
  expect(await writes(page)).toEqual([]);
  await previewConfiguration(page, "多区键盘灯");
  expect(await writes(page)).toEqual([]);
  await apply(page);
  const calls = await writes(page);
  expect(calls[0].args.request.expectedRevision).toBe("multi-0");
  expect(calls[0].args.request.target.values.zones[3]).toEqual({ r: 17, g: 34, b: 51 });
  await expect(availableAction(page, "多区键盘灯", true)).toBeEnabled();
});
test("旧预览拒绝写入并保留草稿", async ({ page }) => {
  await editColor(page);
  await page.evaluate(() => window.__uiFixture.multiZone.revision = "foreign");
  await apply(page);
  await expect(region(page).getByRole("alert")).toContainText("预览已变化");
  await expect(hexInput(page)).toHaveValue("#112233");
});
test("失败回滚后草稿保留，读取失败撤销执行快照", async ({ page }) => {
  await editColor(page);
  await page.evaluate(() => window.__uiFixture.multiZoneWriteFault = "隔离保存失败");
  await apply(page);
  await expect(region(page).getByRole("alert")).toContainText("本次设置已恢复");
  await expect(hexInput(page)).toHaveValue("#112233");
  await page.evaluate(() => window.__uiFixture.multiZoneReadFault = "隔离读取断开");
  await page.evaluate(() => window.__uiEmit("hardware-controls-changed", null));
  await expect(availableAction(page, "多区键盘灯")).toHaveCount(0);
});
test("独立开关保留亮度与颜色，初始恢复另行确认", async ({ page }) => {
  await editColor(page);
  const toggle = region(page).getByRole("switch", { name: "多区键盘灯开关" });
  await toggle.click();
  await expect(toggle).not.toBeChecked();
  await expect(hexInput(page)).toHaveValue("#112233");
  expect((await writes(page))[0].args.request.target.values.zones[3]).not.toEqual({ r: 17, g: 34, b: 51 });
  expect(await page.evaluate(() => window.__uiFixture.multiZone.current.brightness)).toBe(4);
  await previewConfiguration(page, "多区键盘灯", true);
  expect((await writes(page)).length).toBe(1);
  await configurationView(page, true).getByRole("button", { name: "确认恢复", exact: true }).click();
  expect(await page.evaluate(() => window.__uiFixture.multiZone.current.enabled)).toBe(true);
});
test("不支持的灯区隐藏，静态预设保留在动态模式", async ({ page }) => {
  await page.evaluate(() => {
    const p = window.__uiFixture.multiZone;
    p.capabilities.cover = false; p.capabilities.lightBarEnabled = false;
    p.current.cover = null; p.current.lightBar = null;
  });
  await page.evaluate(() => window.__uiEmit("hardware-controls-changed", null));
  await expect(colors(page).getByRole("radio")).toHaveCount(4);
  const before = await hexInput(page).inputValue();
  await mode(page, "波浪").click();
  await expect(mode(page, "波浪")).toBeChecked();
  await expect(hexInput(page)).toHaveCount(0);
  await expect(region(page)).toContainText("此灯效使用固件配色");
  await expect(region(page)).toContainText("平台已关闭灯条区");
  await mode(page, "静态分区").click();
  await expect(mode(page, "静态分区")).toBeChecked();
  await expect(hexInput(page)).toHaveValue(before);
});
for (const [theme, width] of [["light", 1440], ["dark", 360]]) {
  test(`多区键盘预览位于编辑工作台上方 ${theme} ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1500 });
    await page.evaluate(value => document.documentElement.dataset.theme = value, theme);
    const panel = region(page);
    const board = panel.getByRole("img", { name: "全键盘背光示意" });
    await expect(board).toBeVisible();
    await expect(mode(page, "静态分区")).toBeChecked();
    const [preview, effect, setting, color] = await Promise.all([board.boundingBox(),
      ...["灯效模式", "灯效设置", "灯效颜色"].map(name => panel.getByRole("region", { name, exact: true }).boundingBox())]);
    expect(effect.y).toBeGreaterThan(preview.y + preview.height);
    if (width === 1440) {
      expect(effect.x + effect.width).toBeLessThanOrEqual(setting.x);
      expect(setting.x + setting.width).toBeLessThanOrEqual(color.x);
      expect(effect.y).toBeCloseTo(color.y, 0);
    } else {
      expect(effect.y + effect.height).toBeLessThanOrEqual(setting.y);
      expect(setting.y + setting.height).toBeLessThanOrEqual(color.y);
    }
    expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    await panel.screenshot({ path: `target/ui-check/multizone-${theme}-${width}.png` });
  });
}
