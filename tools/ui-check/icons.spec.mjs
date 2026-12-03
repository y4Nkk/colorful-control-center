import { openWorkspace } from "./workspace.mjs";
import { test, expect } from "@playwright/test";
import { MOCK_IPC } from "./mock-ipc.mjs";

const calls = (page, command) => page.evaluate(command => window.__uiFixture.calls.filter(call => call.command === command), command);

test.beforeEach(async ({ page }) => { await page.addInitScript({ content: MOCK_IPC }); });

test("分类导航统一使用本地库图标，中文名称与选中状态保留", async ({ page }) => {
  await page.goto("/");
  for (const title of ["概览", "性能与散热", "键盘与灯光", "电源与档案", "设备配置", "外设电量", "设置"]) {
    const button = page.getByRole("button", { name: title, exact: true });
    await button.click();
    await expect(button).toHaveAttribute("aria-current", "page");
    for (const [weight, opacity] of [["regular", "0"], ["fill", "1"]]) {
      const svg = button.locator(`svg[data-weight="${weight}"]`);
      await expect(svg).toHaveAttribute("aria-hidden", "true");
      await expect(svg).toHaveAttribute("focusable", "false");
      await expect(svg).toHaveAttribute("data-size", "24");
      await expect(svg).toHaveCSS("opacity", opacity);
    }
  }
});

test("调校卡展示硬件插画，模块操作与设置标题使用语义图标", async ({ page }) => {
  await page.goto("/");
  await openWorkspace(page, "性能与散热");
  for (const [title, kind] of [["CPU 调校", "cpu"], ["GPU 调校", "gpu"]]) {
    const card = page.getByRole("region", { name: title, exact: true });
    await expect(card.getByRole("heading", { name: title, exact: true })).toBeVisible();
    const artwork = card.locator(`svg.ccc-hardware-art.is-${kind}`);
    await expect(artwork).toBeVisible();
    await expect(artwork).toHaveAttribute("aria-hidden", "true");
  }
  const actions = [
    ["性能与散热", "散热控制", "风扇说明与诊断", "info"],
    ["电源与档案", "电池与充电", "重新读取电池", "refresh"],
    ["设备配置", "屏幕显示", "详情", "info"],
    ["键盘与灯光", "原厂热键与屏显", "详情", "info"],
  ];
  for (const [workspace, title, label, icon] of actions) {
    await openWorkspace(page, workspace);
    const card = page.getByRole("region", { name: title, exact: true });
    await expect(card.getByRole("button", { name: label, exact: true }).locator("svg")).toHaveAttribute("data-icon", icon);
  }
  await page.getByRole("button", { name: "设置", exact: true }).click();
  for (const [title, icon] of [["外观", "appearance"], ["窗口与托盘", "window"], ["运行与诊断", "performance"], ["关于", "info"]]) {
    await expect(page.getByRole("heading", { name: title, exact: true }).locator("svg")).toHaveAttribute("data-icon", icon);
  }
});

test("深浅主题与窄窗口保持图标尺寸、模块间距和页面宽度", async ({ page }, testInfo) => {
  await page.goto("/"); await openWorkspace(page, "性能与散热");
  for (const [width, theme] of [[1440, "light"], [700, "dark"]]) {
    await page.setViewportSize({ width, height: 1000 });
    await page.evaluate(theme => { document.documentElement.dataset.theme = theme; }, theme);
    const info = page.getByRole("button", { name: "风扇说明与诊断", exact: true });
    await expect(info.locator("svg")).toHaveCSS("width", "16px");
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(overflow).toBeFalsy();
    await page.screenshot({ path: testInfo.outputPath(`lucide-${theme}-${width}.png`) });
  }
});
