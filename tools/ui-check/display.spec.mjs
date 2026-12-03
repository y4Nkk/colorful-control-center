import { openWorkspace } from "./workspace.mjs";
import { test, expect } from "@playwright/test";
import { MOCK_IPC } from "./mock-ipc.mjs";

const screenCard = page => page.getByRole("region", { name: "屏幕显示", exact: true });
const refreshRate = (card, rate) => card.getByRole("radiogroup", { name: "目标刷新率" }).getByRole("radio", { name: `${rate} Hz`, exact: true });
const writes = page => page.evaluate(() => window.__uiFixture.calls.filter(call => call.command === "apply_display_brightness"));

test("屏幕亮度使用内屏实读档位，拖动预览只在释放时提交", async ({ page }) => {
  await page.addInitScript({ content: MOCK_IPC });
  await page.goto("/"); await openWorkspace(page, "设备配置");
  const card = screenCard(page);
  const slider = card.getByRole("slider", { name: "屏幕亮度" });
  await expect(slider).toHaveAttribute("aria-valuetext", "60%");
  const visual = card.locator(".ccc-display-mode-visual > svg");
  await expect(visual).toHaveAttribute("data-preview-brightness", "60");
  const rail = card.locator(".ccc-display-brightness .ccc-range-ticks");
  const box = await rail.boundingBox();
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + box.width * 0.6, y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.8, y);
  await expect(slider).toHaveAttribute("aria-valuetext", "80%");
  await expect(visual).toHaveAttribute("data-preview-brightness", "80");
  expect(await writes(page)).toEqual([]);
  await page.mouse.up();
  await expect.poll(() => writes(page)).toHaveLength(1);
  expect((await writes(page))[0].args.request).toEqual({ device: "DISPLAY1", panel: "isolated-brightness-panel", expectedCurrent: 60, target: 80 });
  await expect(slider).toHaveAttribute("aria-valuetext", "80%");
  await expect(slider).not.toHaveAttribute("aria-disabled", "true");
  await slider.press("ArrowLeft");
  await expect.poll(() => writes(page)).toHaveLength(2);
  await expect(slider).toHaveAttribute("aria-valuetext", "60%");
});

test("多档屏幕亮度按轨道宽度显示刻度，键盘逐档调整", async ({ page }) => {
  await page.addInitScript({ content: MOCK_IPC });
  await page.goto("/");
  await page.evaluate(() => {
    window.__uiFixture.displayBrightness = {
      panel: "isolated-brightness-panel", current: 60, levels: [0, 5, 10, 15, 20, 30, 40, 50, 60, 70, 85, 100],
    };
  });
  await openWorkspace(page, "设备配置");
  const slider = screenCard(page).getByRole("slider", { name: "屏幕亮度" });
  const ticks = slider.locator("..").locator(".ccc-range-tick");
  await expect(ticks).toHaveCount(7);

  await page.setViewportSize({ width: 360, height: 840 });
  await expect.poll(() => ticks.count()).toBeLessThan(7);
  const positions = await ticks.evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().left));
  expect(positions.length).toBeGreaterThan(1);
  expect(Math.min(...positions.slice(1).map((position, index) => position - positions[index]))).toBeGreaterThanOrEqual(15.9);
  await slider.press("ArrowRight");
  await expect(slider).toHaveAttribute("aria-valuetext", "70%");
  await expect.poll(async () => (await writes(page)).map(call => call.args.request.target)).toEqual([70]);

  await page.setViewportSize({ width: 1000, height: 840 });
  await expect(ticks).toHaveCount(7);
});

test("亮度失败后用实际读数恢复滑杆，外接屏使用显示器菜单", async ({ page }) => {
  await page.setViewportSize({ width: 380, height: 840 });
  await page.addInitScript({ content: MOCK_IPC });
  await page.goto("/"); await openWorkspace(page, "设备配置");
  const card = screenCard(page);
  const slider = card.getByRole("slider", { name: "屏幕亮度" });
  await expect(slider).toHaveAttribute("aria-valuetext", "60%");
  await page.evaluate(() => {
    const data = window.__uiFixture;
    data.display.displays.push({ ...structuredClone(data.display.displays[0]), primary: false,
      current: { ...data.display.displays[0].current, device: "DISPLAY2", name: "外接测试屏", width: 2560, height: 1440, frequency: 144 } });
    data.brightnessFault = "亮度没有调整成功";
  });
  await slider.press("ArrowRight");
  await expect(card.getByRole("alert")).toContainText("亮度没有调整成功");
  await expect(slider).toHaveAttribute("aria-valuetext", "60%");
  await card.getByRole("combobox", { name: "显示器", exact: true }).click();
  await page.getByRole("option", { name: /外接测试屏/ }).click();
  await expect(card.getByRole("img", { name: /^当前显示器：/ }).locator(".ccc-display-screen-readout text"))
    .toHaveText(["144 Hz", "2560 × 1440"]);
  await expect(slider).toHaveCount(0);
  await expect(card.getByText("请在外接显示器菜单中调节")).toBeVisible();
  expect(await writes(page)).toHaveLength(1);
});

test("显示试用若先于亮度请求生效，滑杆恢复实读档位", async ({ page }) => {
  await page.addInitScript({ content: MOCK_IPC });
  await page.goto("/"); await openWorkspace(page, "设备配置");
  const card = screenCard(page);
  const slider = card.getByRole("slider", { name: "屏幕亮度" });
  await expect(slider).toHaveAttribute("aria-valuetext", "60%");
  await page.evaluate(() => {
    const ipc = window.__TAURI_INTERNALS__;
    const invoke = ipc.invoke;
    ipc.invoke = async (command, args) => {
      if (command === "apply_display_brightness") {
        const { current } = window.__uiFixture.display.displays[0];
        await invoke("apply_display_refresh", { expected: current, frequency: 144 });
      }
      return invoke(command, args);
    };
  });
  await slider.press("ArrowRight");
  await expect(card.getByRole("alert")).toContainText("亮度没有调整成功");
  await expect(slider).toHaveAttribute("aria-valuetext", "60%");
  await expect(slider).toBeDisabled();
  expect(await writes(page)).toHaveLength(1);
});

test("显示试用使用后端剩余时长，保留后可再次切换", async ({ page }) => {
  await page.addInitScript({ content: MOCK_IPC });
  await page.goto("/"); await openWorkspace(page, "设备配置");
  const panel = page.getByRole("region", { name: "屏幕显示", exact: true });
  const brightness = panel.getByRole("slider", { name: "屏幕亮度" });
  await expect(brightness).toBeEnabled();
  await refreshRate(panel, 144).click();
  const status = panel.getByRole("status");
  await expect(status.locator("strong")).toHaveText("试用 60 → 144 Hz");
  await expect(status.locator("span")).toHaveText(/^\d+ 秒后自动恢复$/);
  await expect(panel.locator('.ccc-display-mode-visual > [data-mode-frequency="144"]')).toBeVisible();
  await expect(refreshRate(panel, 144)).toBeChecked();
  await expect(brightness).toBeDisabled();
  await expect(page.getByRole("region", { name: "页面操作", exact: true })).toHaveCount(0);
  expect(await page.evaluate(() => window.__uiFixture.calls.filter(c => c.command === "apply_display_refresh").length)).toBe(1);
  await page.evaluate(() => window.__uiFixture.displayExpiresAt = Date.now() + 8000);
  await expect(status.locator("span")).toHaveText(/^[1-8] 秒后自动恢复$/);
  await panel.getByRole("button", { name: "保留刷新率", exact: true }).click();
  await expect(panel.getByRole("status")).toHaveCount(0);
  await expect(brightness).toBeEnabled();
  await refreshRate(panel, 60).click();
  await expect(status.locator("strong")).toHaveText("试用 144 → 60 Hz");
  await page.evaluate(() => window.__uiFixture.displayExpiresAt = Date.now() - 1);
  await expect(panel.getByRole("status")).toHaveCount(0);
  await expect(refreshRate(panel, 144)).toBeChecked();
  await refreshRate(panel, 60).click();
  await panel.getByRole("button", { name: "保留刷新率", exact: true }).click();
  await expect(refreshRate(panel, 60)).toBeChecked();
  await expect(panel.getByRole("button", { name: "恢复初始设置", exact: true })).toHaveCount(0);
  expect(await page.evaluate(() => window.__uiFixture.faults)).toEqual([]);
});
