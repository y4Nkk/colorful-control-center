import { test, expect } from "@playwright/test";
import { MOCK_IPC } from "./mock-ipc.mjs";
import { openWorkspace } from "./workspace.mjs";

const artwork = (page, kind) => page.locator(`svg[data-device-illustration="${kind}"]`);
const names = ["fnLocked", "winLocked", "fnWinSwap", "touchpad", "microphone", "airplane"];
const card = (page, name) => page.getByRole("region", { name, exact: true });
const utilityNames = ["键盘功能", "触摸板", "麦克风静音", "飞行模式"];

test.beforeEach(async ({ page }) => {
  await page.addInitScript({ content: MOCK_IPC });
  await page.goto("/");
  await openWorkspace(page, "设备配置");
  await expect(page.locator("svg[data-device-illustration]")).toHaveCount(names.length);
});

test("设备插画在宽窄和深浅主题中可辨，标题与动作独立", async ({ page }) => {
  const faceColors = [];
  const icons = page.locator("svg[data-device-illustration]");
  await expect(icons.locator("filter, image, [filter]")).toHaveCount(0);
  for (const kind of ["touchpad", "microphone", "airplane"]) {
    await expect(artwork(page, kind).locator("linearGradient")).toHaveCount(3);
    await expect(artwork(page, kind).locator("[data-material-shadow]")).toHaveCount(1);
  }
  const materialIds = await icons.locator("defs [id]").evaluateAll(nodes => nodes.map(node => node.id));
  expect(new Set(materialIds).size).toBe(materialIds.length);
  for (const theme of ["light", "dark"]) {
    await page.evaluate(value => { document.documentElement.dataset.theme = value; }, theme);
    for (const width of [360, 760, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      for (const kind of names) {
        const svg = artwork(page, kind);
        await expect(svg).toHaveAttribute("aria-hidden", "true");
        await expect(svg).toHaveAttribute("focusable", "false");
        await expect(svg).toHaveCSS("pointer-events", "none");
        await expect(svg).toHaveCSS("filter", "none");
        const bound = await svg.boundingBox();
        expect(bound.width).toBeGreaterThanOrEqual(40);
        expect(bound.x).toBeGreaterThanOrEqual(0);
        expect(bound.x + bound.width).toBeLessThanOrEqual(width + 1);
      }
      for (const name of utilityNames) {
        const panel = card(page, name);
        await expect(panel.getByRole("heading", { name, exact: true }).locator("svg")).toHaveCount(0);
        expect(await panel.evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
      }
    }
    faceColors.push(await artwork(page, "fnLocked").locator("rect").first().evaluate(key => getComputedStyle(key).fill));
  }
  expect(faceColors[1]).not.toBe(faceColors[0]);
  expect(await page.evaluate(() => window.__uiFixture.calls.filter(call => /^(apply|restore)_/.test(call.command)))).toEqual([]);
});

test("锁扣随开关开合，支持交换时两枚键帽互换位置", async ({ page }) => {
  const keyboard = card(page, "键盘功能");
  const fn = keyboard.getByRole("switch", { name: "Fn 锁", exact: true });
  const lock = artwork(page, "fnLocked");
  const shackle = lock.locator("path").first();
  await expect(lock).toHaveAttribute("data-device-state", "off");
  const openShackle = await shackle.getAttribute("d");
  await fn.press("Space");
  await expect(fn).toBeChecked();
  await expect(lock).toHaveAttribute("data-device-state", "on");
  await expect(shackle).not.toHaveAttribute("d", openShackle);

  const swap = artwork(page, "fnWinSwap");
  await expect(swap).toHaveAttribute("data-device-state", "unknown");
  await expect(swap.locator("[stroke-dasharray]")).toHaveCount(1);
  await page.evaluate(() => {
    window.__uiFixture.keyboardSettings.current.fnWinSwap = false;
    window.__uiFixture.keyboardSettings.revision = "supported-swap";
  });
  await keyboard.getByRole("button", { name: "重新读取键盘" }).click();
  await expect(swap).toHaveAttribute("data-device-state", "off");
  await expect(swap.locator("[stroke-dasharray]")).toHaveCount(0);
  const fnPosition = () => swap.locator("text").evaluate(legend => legend.getCTM().e);
  const before = await fnPosition();
  await keyboard.getByRole("switch", { name: "Fn / Win 交换" }).click();
  await expect(swap).toHaveAttribute("data-device-state", "on");
  expect(await fnPosition()).toBeGreaterThan(before);
});

test("触点、声波和飞行尾迹随回读状态变化", async ({ page }) => {
  const touchpad = card(page, "触摸板");
  const microphone = card(page, "麦克风静音");
  const airplane = card(page, "飞行模式");
  await expect(artwork(page, "touchpad")).toHaveAttribute("data-device-state", "on");
  await expect(artwork(page, "microphone")).toHaveAttribute("data-device-state", "partial");
  await expect(artwork(page, "airplane")).toHaveAttribute("data-device-state", "off");
  await expect(artwork(page, "touchpad").locator("[data-touch-point]")).toHaveCount(1);
  const waves = artwork(page, "microphone").locator("[data-mic-waves] path");
  await expect(waves).toHaveCount(1);
  await microphone.getByRole("radio", { name: "取消静音", exact: true }).click();
  await expect(artwork(page, "microphone")).toHaveAttribute("data-device-state", "available");
  await expect(waves).toHaveCount(2);
  await touchpad.getByRole("radio", { name: "关闭", exact: true }).click();
  await microphone.getByRole("radio", { name: "全部静音", exact: true }).click();
  await airplane.getByRole("switch", { name: "飞行模式", exact: true }).click();
  await expect(artwork(page, "touchpad")).toHaveAttribute("data-device-state", "off");
  await expect(artwork(page, "microphone")).toHaveAttribute("data-device-state", "muted");
  await expect(artwork(page, "airplane")).toHaveAttribute("data-device-state", "on");
  await expect(artwork(page, "touchpad").locator("[data-touch-point]")).toHaveCount(0);
  await expect(waves).toHaveCount(0);
  await expect(artwork(page, "airplane").locator("[data-airplane-trail]")).toHaveCount(1);

  await page.evaluate(() => {
    window.__uiFixture.airplane.current = null;
    window.__uiFixture.touchpadReadFault = "隔离触控读取失败";
    window.__uiFixture.microphoneReadFault = "隔离麦克风读取失败";
  });
  await touchpad.getByRole("button", { name: "重新读取触摸板", exact: true }).click();
  await microphone.getByRole("button", { name: "重新读取麦克风", exact: true }).click();
  await airplane.getByRole("button", { name: "重新读取飞行模式", exact: true }).click();
  for (const kind of ["touchpad", "microphone", "airplane"]) {
    await expect(artwork(page, kind)).toHaveAttribute("data-device-state", "unknown");
  }
  await expect(artwork(page, "airplane").locator("[stroke-dasharray]")).toHaveCount(1);
  expect(await page.evaluate(() => window.__uiFixture.faults)).toEqual([]);
});

test("强制颜色以系统色保留设备轮廓，键盘操作可达", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 900 });
  for (const colorScheme of ["light", "dark"]) {
    await page.emulateMedia({ forcedColors: "active", colorScheme });
    for (const kind of names.slice(0, 3)) {
      const svg = artwork(page, kind);
      await expect(svg).toHaveCSS("forced-color-adjust", "none");
      const palette = await svg.evaluate(element => {
        const style = getComputedStyle(element);
        return ["face", "ink", "accent"].map(role => style.getPropertyValue("--device-art-" + role).trim().toLowerCase());
      });
      expect(palette).toEqual(["canvas", "canvastext", "highlight"]);
    }
    for (const kind of names.slice(3)) {
      const svg = artwork(page, kind);
      await expect(svg).toHaveCSS("forced-color-adjust", "none");
      await expect(svg.locator("[data-material-shadow]")).toBeHidden();
      expect(await svg.evaluate(element => getComputedStyle(element).getPropertyValue("--material-accent").trim().toLowerCase())).toBe("highlight");
    }
  }
  const fn = card(page, "键盘功能").getByRole("switch", { name: "Fn 锁", exact: true });
  await fn.press("Space");
  await expect(fn).toBeFocused();
  await expect(fn).toBeChecked();
  await expect(artwork(page, "fnLocked")).toHaveAttribute("data-device-state", "on");
});
