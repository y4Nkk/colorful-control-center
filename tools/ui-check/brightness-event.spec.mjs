import { configurationView, previewConfiguration } from "./configuration-review.mjs";
import { editHotkeys, finishHotkeyEdit, openHotkeyDetails, openWorkspace } from "./workspace.mjs";
import { test, expect } from "@playwright/test";
import { MOCK_IPC } from "./mock-ipc.mjs";
const brightnessCycle = editor => editor.getByRole("checkbox", { name: "原厂亮度循环与反馈", exact: true });
const applyCalls = page => page.evaluate(() => window.__uiFixture.calls.filter(c => c.command === "apply_hotkeys"));

async function open(page, kind = 22) {
  await page.addInitScript({ content: MOCK_IPC });
  await page.addInitScript(kind => { window.__uiFixture.keyboard.detectedType = kind; }, kind);
  await page.goto("/"); await openWorkspace(page, "键盘与灯光");
}

test("138范围独立确认，亮度加减和总开关不会自动包含循环", async ({ page }) => {
  await open(page);
  const editor = await editHotkeys(page);
  const cycle = brightnessCycle(editor);
  await expect(cycle).toBeEnabled();
  await editor.getByRole("switch", { name: "启用原厂热键接管", exact: true }).check();
  await editor.getByRole("checkbox", { name: "键盘亮度", exact: true }).check();
  await editor.getByRole("checkbox", { name: "键盘灯开关", exact: true }).check();
  await expect(cycle).not.toBeChecked();
  await cycle.check();
  await editor.getByRole("checkbox", { name: "键盘亮度", exact: true }).uncheck();
  await editor.getByRole("checkbox", { name: "键盘灯开关", exact: true }).uncheck();
  await finishHotkeyEdit(editor);
  const review = await previewConfiguration(page, "原厂热键与屏显");
  await expect(review).toContainText("原厂亮度循环与反馈");
  await expect(review).toContainText("关闭时保留亮度");
  expect(await applyCalls(page)).toEqual([]);
  await review.getByRole("button", { name: "保存热键接管范围", exact: true }).click();
  expect((await applyCalls(page))[0].args.request.settings.actions).toEqual(["keyboardBrightnessEvent"]);
  const hardware = await page.evaluate(() => window.__uiFixture.calls.filter(({ command }) =>
    /^(apply_|restore_|set_)/.test(command) && !["apply_hotkeys", "set_shortcut_recording"].includes(command)));
  expect(hardware).toEqual([]);
});

test("普通其他型号不开放138，白光型号说明同步报告并复用停止恢复", async ({ page }) => {
  await open(page, 2);
  const editor = await editHotkeys(page);
  const cycle = brightnessCycle(editor);
  await expect(cycle).toHaveCount(0);
  await finishHotkeyEdit(editor);
  const details = await openHotkeyDetails(page);
  await expect(details).toContainText("此键盘未提供原厂亮度循环或反馈");
  await details.getByRole("button", { name: "关闭弹窗", exact: true }).click();
  await page.evaluate(() => {
    const fixture = window.__uiFixture;
    fixture.keyboard.detectedType = 1;
    fixture.hotkeys = null;
    window.__uiEmit("hardware-controls-changed", null);
  });

  await editHotkeys(page);
  await expect(cycle).toBeEnabled();
  await editor.getByRole("switch", { name: "启用原厂热键接管", exact: true }).check();
  await cycle.check();
  await finishHotkeyEdit(editor);
  const review = await previewConfiguration(page, "原厂热键与屏显");
  await expect(review).toContainText("读取固件档位并同步保存，不发送亮度命令");
  await review.getByRole("button", { name: "保存热键接管范围", exact: true }).click();
  await openHotkeyDetails(page);
  await expect(details).toContainText("正在监听原厂热键");
  await details.getByRole("button", { name: "临时停止监听", exact: true }).click();
  await expect(details).toContainText("热键监听已停止");
  await details.getByRole("button", { name: "关闭弹窗", exact: true }).click();
  await editHotkeys(page);
  await expect(cycle).toBeChecked();
  await finishHotkeyEdit(editor);
  await previewConfiguration(page, "原厂热键与屏显", true);
  await configurationView(page, true).getByRole("button", { name: "确认恢复", exact: true }).click();
  await editHotkeys(page);
  await expect(cycle).not.toBeChecked();
});

test("类型或档位能力变化使旧确认失效，仍允许取消已选范围", async ({ page }) => {
  await open(page);
  const editor = await editHotkeys(page);
  const cycle = brightnessCycle(editor);
  await editor.getByRole("switch", { name: "启用原厂热键接管", exact: true }).check();
  await cycle.check();
  await finishHotkeyEdit(editor);
  const review = await previewConfiguration(page, "原厂热键与屏显");
  await page.evaluate(() => {
    const h = window.__uiFixture.hotkeys; h.revision = "changed-138";
    const cap = h.facts.capabilities.find(c => c.scope === "keyboardBrightnessEvent");
    cap.identity = null; cap.reason = "亮度事件设备或规则变化";
    window.__uiEmit("hardware-controls-changed", null);
  });
  await expect(review.getByRole("button", { name: "保存热键接管范围", exact: true })).toHaveCount(0);
  await editHotkeys(page);
  await expect(cycle).toBeChecked();
  await expect(editor).toContainText("暂不可用，请取消选择。");
  await expect(cycle).toBeEnabled();
  await cycle.click();
  await expect(cycle).toHaveCount(0);
  expect(await applyCalls(page)).toEqual([]);
});

test("138范围在深浅宽窄配置弹窗可读且保持边框间隔", async ({ page }) => {
  await open(page);
  const editor = await editHotkeys(page);
  const row = editor.locator(".ccc-hotkey-scope").filter({ has: brightnessCycle(page) });
  for (const theme of ["light", "dark"]) {
    await page.evaluate(theme => document.documentElement.dataset.theme = theme, theme);
    for (const width of [360, 760, 1440]) {
      await page.setViewportSize({ width, height: 900 }); await row.scrollIntoViewIfNeeded();
      const values = await row.evaluate(el => {
        const dialog = el.closest("dialog"), grid = el.closest(".ccc-hotkey-scopes"), box = el.getBoundingClientRect();
        return { overflow: el.scrollWidth > el.clientWidth + 1, right: box.right,
          border: parseFloat(getComputedStyle(dialog).borderTopWidth), gap: parseFloat(getComputedStyle(grid).gap) };
      });
      expect(values.overflow).toBe(false); expect(values.right).toBeLessThanOrEqual(width);
      expect(values.border).toBeGreaterThan(0); expect(values.gap).toBeGreaterThan(0);
      if (width !== 760) await page.screenshot({ path: `target/ui-check/brightness-event-${theme}-${width}.png` });
    }
  }
});
