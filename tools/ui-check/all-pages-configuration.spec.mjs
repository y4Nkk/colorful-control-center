import { test, expect } from "@playwright/test";
import { MOCK_IPC } from "./mock-ipc.mjs";
import { openWorkspace, openPowerArea } from "./workspace.mjs";
import { supplyModeFixture } from "./supply-mode-fixture.mjs";
import { installConfigurationFixture } from "./configuration-fixture.mjs";
import { previewConfiguration } from "./configuration-review.mjs";
import { colorHex, keyboardColor, lightingEffect, setKeyboardColor } from "./keyboard-lighting.mjs";
const views = [
  { name: "概览", copy: ".ccc-hardware-description > p" },
  { name: "性能与散热", copy: '[aria-label="CPU 调校"] .ccc-tuning-stage-copy > .ccc-control-caption' },
  { name: "键盘与灯光", copy: ".ccc-color-picker-fields label > span" },
  { name: "电源与档案", area: "电源设置", copy: ".ccc-charge-board .ccc-settings-label" },
  { name: "电源与档案", area: "配置档案", copy: ".ccc-profile-row .ccc-control-caption" },
  { name: "设备配置", copy: ".ccc-display-settings .ccc-settings-label" },
  { name: "设置", copy: ".ccc-settings-label" },
];
const stageTitleColors = {
  ".ccc-tuning-heading .ccc-panel-title": "color-mix(in srgb, var(--ccc-series-from) 68%, var(--ccc-text))",
  ".ccc-budget-stage .ccc-panel-title": "color-mix(in srgb, var(--ccc-series-from) 68%, var(--ccc-text))",
  ".ccc-budget-grid h3": "color-mix(in srgb, var(--ccc-series-from) 78%, var(--ccc-text))",
  ".ccc-keyboard-stage .ccc-panel-title": "var(--ccc-lighting-stage-ink)",
  ".ccc-hardware-identity:not([data-kind='storage']) .ccc-hardware-description h3": "color-mix(in srgb, var(--ccc-series-from) 72%, var(--ccc-text))",
  ".ccc-hardware-identity[data-kind='storage'] .ccc-hardware-description h3, .ccc-storage-info h4": "var(--ccc-storage-ink)",
  ".ccc-battery-scene .ccc-panel-title": "var(--ccc-battery-stage-ink)",
  ".ccc-device-display-scene > .ccc-group-heading .ccc-panel-title": "light-dark(var(--ccc-display-art-depth), var(--ccc-display-art-ice))",
};
async function setup(page) {
  await page.addInitScript({ content: MOCK_IPC });
  await page.addInitScript(installConfigurationFixture, supplyModeFixture());
  await page.goto("/");
}
const writes = page => page.evaluate(() => window.__uiFixture.calls.filter(call => /^(apply_|set_|enable_|restore_|save_|start_battery)/.test(call.command) && call.command !== "set_shortcut_recording"));
async function ready(page, name) {
  if (name === "性能与散热") {
    await expect(page.getByRole("radio", { name: "自动", exact: true })).toBeEnabled();
    await expect(page.getByRole("slider", { name: "持续功耗上限", exact: true })).toBeVisible();
  }
  if (name === "设备配置") await expect(page.locator('[data-mode-frequency="60"]').first()).toBeVisible();
  if (name === "键盘与灯光") {
    await expect(page.getByRole("radiogroup", { name: "灯效", exact: true })).toBeVisible();
    await expect(page.getByRole("region", { name: "按键映射与宏", exact: true })).toBeVisible();
    await expect(page.getByRole("region", { name: "原厂热键与屏显", exact: true })).toBeVisible();
    const workspace = page.getByRole("main", { name, exact: true }).locator(".ccc-page:not([hidden])");
    await expect(workspace.locator('button:has(> svg[data-icon="refresh"])')).toHaveCount(0);
  }
  if (name === "设备配置") await expect(page.getByRole("switch", { name: "Fn 锁", exact: true })).toBeVisible();
  if (name === "电源设置") {
    await expect(page.getByRole("img", { name: "适配器报告功率 · 100 W", exact: true })).toBeVisible();
    await expect(page.getByRole("switch", { name: "启用原厂自动切换", exact: true })).toBeEnabled();
    await expect(page.getByRole("region", { name: "档案应用", exact: true })).toContainText("自动档案已关闭");
    const power = page.getByRole("main", { name: "电源与档案", exact: true });
    await expect(power.getByText("外接电源 · 未在充电", { exact: true })).toHaveCount(1);
    await expect(power.getByText("已插电", { exact: true })).toHaveCount(0);
  }
  if (name === "配置档案") await expect(page.getByRole("region", { name: "档案预览", exact: true }).getByRole("heading", { name: "隔离档案", exact: true })).toBeVisible();
}

async function misplacedModules(main) {
  return main.locator(".ccc-control, .ccc-module-grid").evaluateAll(grids => {
    const visibleGrids = grids.filter(grid => grid.checkVisibility());
    if (!visibleGrids.length) return ["没有可见的模块网格"];
    return visibleGrids.flatMap(grid => {
      const style = getComputedStyle(grid);
      const widths = style.gridTemplateColumns.split(" ").map(Number.parseFloat).filter(width => width > 0);
      if (!widths.length) return [grid.className];

      let nextLeft = grid.getBoundingClientRect().left;
      const tracks = widths.map(width => {
        const track = { left: nextLeft, right: nextLeft + width };
        nextLeft = track.right + Number.parseFloat(style.columnGap);
        return track;
      });
      return [...grid.children].filter(child => child.checkVisibility()).flatMap((child, index) => {
        if (!child.matches("[data-surface], [role=region], .ccc-control, .ccc-module-grid")) return [];
        const track = tracks[index % tracks.length];
        const { left, right } = child.getBoundingClientRect();
        if (Math.abs(left - track.left) <= 1 && Math.abs(right - track.right) <= 1) return [];
        return [child.getAttribute("aria-label") ?? child.className];
      });
    });
  });
}

for (const theme of ["light", "dark"]) {
  test(`各工作区 ${theme} 宽窄、模块边界与只读浏览`, async ({ page }) => {
    await setup(page);
    await openWorkspace(page, "设置");
    const appearance = page.getByRole("radio", { name: theme === "light" ? "浅色" : "深色", exact: true });
    await appearance.click();
    await expect(appearance).toBeChecked();
    const before = (await writes(page)).length;
    const [headingColor, copyColor] = theme === "light"
      ? ["rgb(29, 29, 31)", "rgb(51, 51, 51)"]
      : ["rgb(255, 255, 255)", "rgb(204, 204, 204)"];
    for (const width of [1440, 360]) {
      await page.setViewportSize({ width, height: 1000 });
      for (const [index, { name, area, copy }] of views.entries()) {
        if (area) await openPowerArea(page, area);
        else await openWorkspace(page, name);
        if (area === "配置档案") await page.getByRole("region", { name: "档案列表" }).getByRole("button", { name: /隔离档案/ }).click();
        await ready(page, area ?? name);
        const main = page.getByRole("main", { name, exact: true });
        await expect(main.getByRole("heading").first()).toBeVisible();
        await expect(main.locator(copy).filter({ visible: true }).first()).toHaveCSS("color", copyColor);
        const wrongHeadingColors = await main.getByRole("heading").or(main.locator(".ccc-icon-title:visible"))
          .evaluateAll((headings, { headingColor, stageTitleColors }) => headings.filter(heading => {
            const actual = getComputedStyle(heading).color;
            const stage = Object.entries(stageTitleColors).find(([selector]) => heading.matches(selector));
            if (!stage) return actual !== headingColor;
            const sample = document.createElement("span");
            sample.style.color = stage[1];
            heading.append(sample);
            const expected = getComputedStyle(sample).color;
            sample.remove();
            return actual !== expected || actual === headingColor;
          }).map(heading => heading.textContent), { headingColor, stageTitleColors });
        expect(wrongHeadingColors, `${area ?? name} · 标题色`).toEqual([]);
        const wrongInfoButtons = await main.locator('button:has(> svg[data-icon="info"])').evaluateAll(buttons => buttons
          .filter(button => button.checkVisibility() && (button.textContent.trim() || !button.getAttribute("aria-label")
            || button.getAttribute("aria-haspopup") !== "dialog" || button.dataset.size !== "icon-compact"))
          .map(button => button.getAttribute("aria-label") ?? button.textContent.trim()));
        expect(wrongInfoButtons, `${area ?? name} · 信息按钮`).toEqual([]);
        // 每个模块只有标题栏的一个信息图标；「翻转主屏」开关旁的说明图标是登记在 DESIGN.md 的唯一例外。
        const extraInfo = { "屏幕显示": 1 };
        const duplicateInfo = await main.locator('button:has(> svg[data-icon="info"])').evaluateAll((buttons, extra) => {
          const counts = new Map();
          for (const button of buttons.filter(button => button.checkVisibility())) {
            const module = button.closest("section[aria-label], section[aria-labelledby], [role=region][aria-label]");
            if (module) counts.set(module, (counts.get(module) ?? 0) + 1);
          }
          return [...counts].flatMap(([module, count]) => {
            const name = module.getAttribute("aria-label") ?? document.getElementById(module.getAttribute("aria-labelledby"))?.textContent;
            return count > 1 + (extra[name] ?? 0) ? [name] : [];
          });
        }, extraInfo);
        expect(duplicateInfo, `${area ?? name} · 重复信息按钮`).toEqual([]);
        expect(await misplacedModules(main), `${area ?? name} · ${width}px 模块边缘`).toEqual([]);
        const misaligned = await main.locator(".ccc-panel-head, .ccc-control-status").evaluateAll(rows => rows
          .filter(row => row.checkVisibility())
          .flatMap(row => {
            const children = [...row.children].filter(child => child.checkVisibility());
            const topAligned = ["start", "flex-start"].includes(getComputedStyle(row).alignItems);
            const boxes = children.map(child => {
              const target = !topAligned && child.matches(".ccc-group-copy") ? child.querySelector(".ccc-panel-title") ?? child : child;
              return target.getBoundingClientRect();
            });
            const edge = box => topAligned ? box.top : box.top + box.height / 2;
            return boxes.flatMap((box, index) => boxes.slice(index + 1)
              .filter(next => box.top < next.bottom && next.top < box.bottom)
              .filter(next => Math.abs(edge(box) - edge(next)) > 1)
              .map(() => children[index].textContent));
          }));
        expect(misaligned).toEqual([]);
        const overflow = await main.locator("section,button,input:not([hidden]),.ccc-surface").evaluateAll(elements => elements.filter(element => element.checkVisibility())
          .filter(element => element.getBoundingClientRect().right > innerWidth + 1).map(element => element.getAttribute("aria-label") ?? element.className));
        expect(overflow).toEqual([]);
        const viewport = page.locator(".ccc-workspace > .ccc-scroll-viewport");
        await viewport.evaluate(element => { element.scrollTop = 0; });
        await page.screenshot({ path: `target/ui-check/all-pages-${index}-${theme}-${width}-top.png` });
        await viewport.evaluate(element => { element.scrollTop = element.scrollHeight; });
        await page.screenshot({ path: `target/ui-check/all-pages-${index}-${theme}-${width}-bottom.png` });
      }
    }
    expect((await writes(page)).length).toBe(before);
    expect(await page.evaluate(() => window.__uiFixture.faults)).toEqual([]);
  });
}

test("显示SVG跟随IPC变化，读失败撤销画面与执行资格，重新读取显示实际值", async ({ page }) => {
  await setup(page); await openWorkspace(page, "设备配置");
  const panel = page.getByRole("region", { name: "屏幕显示", exact: true });
  await expect(panel.locator('[data-mode-frequency="60"]').first()).toBeVisible();
  await page.evaluate(() => {
    const invoke = window.__TAURI_INTERNALS__.invoke;
    window.__displayReadFail = true;
    window.__TAURI_INTERNALS__.invoke = (command, args) => command === "read_display_modes" && window.__displayReadFail ? Promise.reject(new Error("隔离读取失败")) : invoke(command, args);
  });
  await expect(panel.getByRole("alert")).toContainText("隔离读取失败");
  await expect(panel.locator("[data-mode-frequency]")).toHaveCount(0);
  const rates = panel.getByRole("radiogroup", { name: "目标刷新率", exact: true });
  await expect(rates).toHaveCount(0);
  await panel.getByRole("button", { name: "重新读取屏幕", exact: true }).click();
  await expect(panel.getByRole("alert")).toContainText("隔离读取失败");
  await page.evaluate(() => {
    window.__displayReadFail = false;
    Object.assign(window.__uiFixture.display.displays[0].current, { width: 1080, height: 1920, orientation: 1, frequency: 144 });
  });
  await expect(rates.getByRole("radio", { name: "144 Hz", exact: true })).toBeChecked();
  await expect(panel.locator('[data-mode-orientation="1"]')).toBeVisible();
  await expect(panel.getByRole("alert")).toHaveCount(0);
  expect(await writes(page)).toEqual([]);
});

test("白光SVG区分保存值和草稿，跨页与外部读数更新不混同", async ({ page }) => {
  await setup(page);
  await page.evaluate(() => { window.__uiFixture.family = "white"; });
  await openWorkspace(page, "键盘与灯光");
  const panel = page.getByRole("region", { name: "键盘灯光", exact: true });
  await expect(panel.getByRole("img", { name: "当前保存亮度：3 级", exact: true })).toBeVisible();
  await expect(panel.getByText("3 级", { exact: true })).toHaveCount(1);
  await expect(panel.getByRole("heading", { name: "灯效设置", exact: true })).toBeVisible();
  await expect(panel.getByRole("heading", { name: "灯效颜色", exact: true })).toHaveCount(0);
  await expect(panel.locator('[data-zone-color="#ffffff"]')).toHaveCount(1);
  await panel.getByRole("slider", { name: "亮度", exact: true }).fill("5");
  await expect(panel.getByRole("img", { name: "目标亮度：5 级", exact: true })).toBeVisible();
  await expect(panel.locator(".ccc-backlight-visual strong")).toHaveCount(0);
  await expect(panel.locator(".ccc-slider-read")).toHaveText("3 → 5 级");
  await page.evaluate(() => { window.__uiFixture.keyboard.current.brightnessLevel = 2; });
  await openWorkspace(page, "概览"); await openWorkspace(page, "键盘与灯光");
  await expect(panel.getByRole("img", { name: "目标亮度：5 级", exact: true })).toBeVisible();
  await expect(await previewConfiguration(page, "键盘灯光")).toContainText("2 级 → 5 级");
  expect(await writes(page)).toEqual([]);
  await panel.getByRole("button", { name: "应用键盘亮度", exact: true }).click();
  await expect(panel.getByRole("img", { name: "当前保存亮度：5 级", exact: true })).toBeVisible();
  await expect(panel.locator("[data-module-restore]")).toHaveCount(0);
});

test("适配器瓦数随实际报告变化，未知不冒充零", async ({ page }) => {
  await setup(page); await openPowerArea(page, "电源设置");
  const pd = page.getByRole("region", { name: "平台电源", exact: true });
  await expect(pd.getByRole("img", { name: "适配器报告功率 · 100 W", exact: true })).toBeVisible();
  await page.evaluate(() => { window.__uiFixture.platform.powerDelivery.adapterWatts = null; });
  await pd.getByRole("button", { name: "重新读取平台电源", exact: true }).click();
  await expect(pd.getByRole("img", { name: "适配器报告功率 · 未报告功率", exact: true })).toBeVisible();
  await expect(pd).toContainText("未报告"); await expect(pd).not.toContainText("0 W"); await expect(pd).not.toContainText("已插电");
});

test("关灯保留真实档位，读取失败撤销图形，重新进入页面保留亮度草稿", async ({ page }) => {
  await setup(page);
  await page.evaluate(() => { const data = window.__uiFixture; data.family = "white"; data.keyboard.current.enabled = false; data.keyboard.current.brightnessLevel = 4; });
  await openWorkspace(page, "键盘与灯光");
  const panel = page.getByRole("region", { name: "键盘灯光", exact: true });
  await expect(panel.getByRole("img", { name: "当前保存亮度：已关闭 · 保留 4 级", exact: true })).toBeVisible();
  await expect(panel.locator(".ccc-backlight-visual strong")).toHaveText("保留 4 级");
  await expect(panel.locator('[data-backlight-level="4"]')).toHaveAttribute("data-backlight-enabled", "false");
  await panel.getByRole("slider", { name: "亮度", exact: true }).fill("5");
  await page.evaluate(() => {
    const invoke = window.__TAURI_INTERNALS__.invoke;
    window.__lightingReadFail = true;
    window.__TAURI_INTERNALS__.invoke = (command, args) => command === "read_keyboard_lighting" && window.__lightingReadFail ? Promise.reject(new Error("隔离白光读取失败")) : invoke(command, args);
  });
  await openWorkspace(page, "概览"); await openWorkspace(page, "键盘与灯光");
  await expect(panel.getByRole("alert")).toContainText("隔离白光读取失败");
  await expect(panel.locator("[data-backlight-level]")).toHaveCount(0);
  await page.evaluate(() => { window.__lightingReadFail = false; });
  await openWorkspace(page, "概览");
  await openWorkspace(page, "键盘与灯光");
  await expect(panel.getByRole("img", { name: "目标亮度：5 级", exact: true })).toBeVisible();
  await expect(panel.getByRole("alert")).toHaveCount(0);
  expect(await writes(page)).toEqual([]);
});

test("全键盘预览配色，开关、灯效和亮度提交后直接回读", async ({ page }) => {
  await setup(page); await openWorkspace(page, "键盘与灯光");
  const panel = page.getByRole("region", { name: "键盘灯光", exact: true });
  const board = panel.getByRole("img", { name: "全键盘背光示意" });
  const stage = panel.locator(".ccc-keyboard-stage");
  await expect(stage).toHaveCSS("background-image", "none");
  await expect(stage.locator(".ccc-keyboard-stage-tint linearGradient")).toHaveCount(1);
  await expect(board.locator(".ccc-lighting-deck-edge")).toHaveCount(1);
  await expect(board.locator(".ccc-lighting-board-key")).toHaveCount(102);
  await expect(board.locator(".ccc-lighting-key-rim")).toHaveCount(102);
  await expect(board.locator(".ccc-lighting-key-face")).toHaveCount(102);
  await expect(board.locator(".ccc-lighting-key-label")).toHaveCount(102);
  await expect(board).toContainText("Num");
  await expect(panel.locator("[data-keyboard-zone]")).toHaveCount(3);
  await panel.getByRole("tab", { name: "右区", exact: true }).click();
  await setKeyboardColor(panel, "右区颜色", "#123456");
  const right = panel.locator('[data-keyboard-zone="2"]');
  await expect(right).toHaveAttribute("data-selected", "true");
  await expect(right).toHaveAttribute("data-zone-color", "#123456");
  const key = right.locator(".ccc-lighting-board-key").first();
  const face = key.locator(".ccc-lighting-key-face");
  const label = key.locator(".ccc-lighting-key-label");
  const rim = right.locator(".ccc-lighting-key-rim").first();
  const fill = node => node.evaluate(el => getComputedStyle(el).fill);
  await expect(rim).toHaveCSS("stroke", "rgb(18, 52, 86)");
  await expect(face).toHaveCSS("fill-opacity", "1");
  const litFace = await fill(face);
  expect(litFace).not.toBe("none");
  expect(litFace).not.toBe("rgb(18, 52, 86)");
  const litLabel = await fill(label);
  await panel.getByRole("checkbox", { name: "右区开关" }).click();
  await expect(right).toHaveAttribute("data-zone-brightness", "0");
  await expect(right.locator(".ccc-lighting-board-glow")).toHaveCount(0);
  const left = panel.locator('[data-keyboard-zone="0"]');
  await expect(left).toHaveAttribute("data-zone-brightness", "3");
  await expect(label).not.toHaveCSS("fill", litLabel);
  await expect(face).not.toHaveCSS("fill", litFace);
  const offLabel = await fill(label);
  await panel.getByRole("tab", { name: "左区", exact: true }).click();
  await expect(left).toHaveAttribute("data-selected", "true");
  await expect(label).toHaveCSS("fill", offLabel);
  await page.emulateMedia({ forcedColors: "active" });
  const selectedFace = left.locator(".ccc-lighting-key-face").first();
  await expect(selectedFace).not.toHaveCSS("fill", await fill(face));
  await page.emulateMedia({ forcedColors: "none" });
  await lightingEffect(panel, "呼吸").click();
  await expect(await previewConfiguration(page, "键盘灯光")).toContainText("关闭 · #123456");
  await page.keyboard.press("Escape");
  const brightness = panel.getByRole("slider", { name: "亮度", exact: true });
  await expect(brightness).toHaveValue("3");
  await expect(brightness).toHaveAttribute("max", "4");
  await brightness.press("Home");
  await expect(brightness).toHaveAttribute("aria-valuetext", "关闭");
  await expect(panel.getByLabel("预览亮度")).toHaveText(/0\s*级/);
  await expect(panel.locator('[data-zone-brightness="0"]')).toHaveCount(3);
  await expect(board.locator(".ccc-lighting-board-glow")).toHaveCount(0);
  await expect(panel.getByText("背光关闭", { exact: true })).toBeVisible();
  await lightingEffect(panel, "波浪").click();
  await expect(panel.locator('[data-zone-color="firmware"]')).toHaveCount(3);
  await expect(panel.getByText("固件配色", { exact: true })).toBeVisible();
  await expect(panel.getByRole("slider", { name: "色相" })).toHaveCount(0);
  const applied = (await writes(page)).filter(call => call.command === "apply_keyboard_lighting");
  expect(applied).toHaveLength(4);
  expect(applied[0].args.request.zones[2].color).toEqual({ r: 0, g: 100, b: 255 });
  await expect(panel.locator("[data-module-restore]")).toHaveCount(0);
});

test("键盘灯圈随亮度变化，呼吸只在可见且允许动态时运行", async ({ page }) => {
  await setup(page);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await openWorkspace(page, "键盘与灯光");
  const panel = page.getByRole("region", { name: "键盘灯光", exact: true });
  const glow = page.locator(".ccc-lighting-board-glow");
  const rim = panel.locator(".ccc-lighting-key-rim").first();
  const brightness = panel.getByRole("slider", { name: "亮度", exact: true });
  const opacity = () => rim.evaluate(el => Number(getComputedStyle(el).opacity));
  await expect(glow).toHaveCount(3);
  const high = await opacity();
  await brightness.scrollIntoViewIfNeeded();
  const rail = await brightness.locator("..").locator(".ccc-range-ticks").boundingBox();
  const y = rail.y + rail.height / 2;
  await page.mouse.move(rail.x + rail.width * .75, y);
  await page.mouse.down();
  await page.mouse.move(rail.x + rail.width * .25, y);
  await expect(brightness).toHaveValue("1");
  await expect.poll(opacity).toBeLessThan(high);
  expect(await opacity()).toBeGreaterThan(0);
  expect(await writes(page)).toEqual([]);
  await page.mouse.up();
  await expect.poll(async () => (await writes(page)).map(call => call.args.request.brightness)).toEqual([1]);
  await expect(brightness).toHaveValue("1");
  await lightingEffect(panel, "呼吸").click();
  await expect(glow.first()).toHaveCSS("animation-name", "none");
  await openWorkspace(page, "设置");
  await page.getByRole("switch", { name: "减少动态效果", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("data-motion", "system");
  await openWorkspace(page, "键盘与灯光");
  const animations = () => glow.evaluateAll(nodes => nodes.flatMap(node => node.getAnimations().map(animation => animation.animationName)));
  await expect.poll(animations).toEqual(Array(3).fill("ccc-keyboard-breathe"));
  await openWorkspace(page, "概览");
  await expect.poll(animations).toEqual([]);
  await openWorkspace(page, "键盘与灯光");
  await expect.poll(animations).toEqual(Array(3).fill("ccc-keyboard-breathe"));
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect.poll(animations).toEqual([]);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await lightingEffect(panel, "分区").click();
  await expect.poll(animations).toEqual([]);
});

test("内联色域和色相跟随拖动与键盘，同色先预览再确认", async ({ page }) => {
  await setup(page); await openWorkspace(page, "键盘与灯光");
  const panel = page.getByRole("region", { name: "键盘灯光", exact: true });
  await lightingEffect(panel, "同色").click();
  await setKeyboardColor(panel, "键盘颜色", "#FF0000");
  const editor = keyboardColor(panel, "键盘颜色");
  const hue = editor.getByRole("slider", { name: "色相", exact: true });
  const hex = colorHex(editor);
  const plane = editor.locator(".ccc-color-picker-plane");
  await expect(hue).toHaveAttribute("aria-orientation", "vertical");
  await plane.scrollIntoViewIfNeeded();
  const { x, y, width, height } = await plane.boundingBox();
  await page.mouse.move(x + width / 2, y + height / 2);
  await page.mouse.down();
  await expect(hex).not.toHaveValue("#FF0000");
  await page.mouse.move(x + width + 3, y - 3, { steps: 4 });
  await page.mouse.up();
  await expect(hex).toHaveValue("#FF0000");
  await expect(panel.locator('[data-zone-color="#ff0000"]')).toHaveCount(3);
  await hue.scrollIntoViewIfNeeded();
  const rail = await hue.locator("..").locator(".ccc-range-ticks").boundingBox();
  const railX = rail.x + rail.width / 2;
  await page.mouse.move(railX, rail.y + rail.height * 0.2);
  await page.mouse.down();
  const initialHue = Number(await hue.inputValue());
  await page.mouse.move(railX, rail.y + rail.height * 0.8, { steps: 4 });
  await page.mouse.up();
  expect(Number(await hue.inputValue())).toBeGreaterThan(initialHue);
  await hue.press("Home");
  await hue.press("ArrowRight");
  await expect(hex).toHaveValue("#FF0400");
  await expect(hue).toBeFocused();
  await expect(await previewConfiguration(page, "键盘灯光")).toContainText("#ff0400");
  expect((await writes(page)).map(call => call.command)).toEqual(["apply_keyboard_lighting"]);
  await panel.getByRole("button", { name: "应用键盘配色", exact: true }).click();
  await expect(panel.locator("[data-module-action]")).toHaveCount(0);
  expect((await writes(page)).at(-1).args.request.allColor).toEqual({ r: 255, g: 4, b: 0 });
});

test("内联 HEX、RGB 与色相同步，各灯区保留草稿", async ({ page }) => {
  await setup(page); await openWorkspace(page, "键盘与灯光");
  const panel = page.getByRole("region", { name: "键盘灯光", exact: true });
  await lightingEffect(panel, "同色").click();
  const editor = keyboardColor(panel, "键盘颜色");
  const hue = editor.getByRole("slider", { name: "色相", exact: true });
  const hex = colorHex(editor);
  await expect(panel.locator('input[type="color"]')).toHaveCount(0);
  await expect(panel.getByRole("dialog")).toHaveCount(0);
  await expect(editor.getByRole("spinbutton")).toHaveCount(3);
  await setKeyboardColor(panel, "键盘颜色", "#123456");
  await expect(hue).toHaveValue("210");
  for (const [channel, value] of [["R", "18"], ["G", "52"], ["B", "86"]]) {
    await expect(editor.getByRole("spinbutton", { name: channel, exact: true })).toHaveValue(value);
  }
  await expect(panel.locator('[data-zone-color="#123456"]')).toHaveCount(3);
  const red = editor.getByRole("spinbutton", { name: "R", exact: true });
  await red.fill("20");
  await red.press("Tab");
  await expect(hex).toHaveValue("#143456");
  await expect(panel.locator('[data-zone-color="#143456"]')).toHaveCount(3);
  await hue.press("Home");
  await expect(hex).toHaveValue("#561414");
  const preset = editor.getByRole("group", { name: "常用色", exact: true }).getByRole("button", { name: "紫色", exact: true });
  await preset.click();
  await expect(preset).toHaveAttribute("aria-pressed", "true");
  await expect(hex).toHaveValue("#804CEF");
  await expect(panel.locator('[data-zone-color="#804cef"]')).toHaveCount(3);

  await lightingEffect(panel, "呼吸").click();
  await panel.getByRole("tab", { name: "右区", exact: true }).click();
  await setKeyboardColor(panel, "右区颜色", "#ff64ff");
  await expect(panel.locator('[data-keyboard-zone="2"]')).toHaveAttribute("data-zone-color", "#ff64ff");
  await expect(panel.locator('[data-zone-color="#0064ff"]')).toHaveCount(2);
  await panel.getByRole("tab", { name: "左区", exact: true }).click();
  await expect(colorHex(keyboardColor(panel, "左区颜色"))).toHaveValue("#0064FF");
  await lightingEffect(panel, "分区").click();
  await expect(panel.locator('[data-keyboard-zone="2"]')).toHaveAttribute("data-zone-color", "#ff64ff");
  await expect(await previewConfiguration(page, "键盘灯光")).toContainText("#ff64ff");
  await lightingEffect(panel, "波浪").click();
  await expect(panel.getByRole("region", { name: "灯效颜色", exact: true })).toHaveCount(0);
  expect((await writes(page)).map(call => call.command)).toEqual(Array(4).fill("apply_keyboard_lighting"));
});

test("键盘灯光与设置卡片在深浅主题及不同宽度对齐", async ({ page }) => {
  await setup(page);
  await page.evaluate(() => Object.assign(window.__uiFixture.keyboard.current,
    { effect: "solid", brightnessLevel: 4, allColor: { r: 132, g: 0, b: 205 } }));
  await openWorkspace(page, "键盘与灯光");
  const main = page.getByRole("main", { name: "键盘与灯光", exact: true });
  const board = main.getByRole("img", { name: "全键盘背光示意" });
  const lighting = main.getByRole("region", { name: "键盘灯光", exact: true });
  const settings = main.getByRole("region", { name: "键盘设置", exact: true });
  const rows = ["按键映射与宏", "原厂热键与屏显", "灯光策略与外围灯区"]
    .map(name => settings.getByRole("region", { name, exact: true }));
  const hex = colorHex(keyboardColor(lighting, "键盘颜色"));
  const brightness = lighting.getByRole("slider", { name: "亮度", exact: true });
  const bounds = async controls => Promise.all(controls.map(async control => {
    await expect(control).toBeVisible();
    return control.boundingBox();
  }));
  await expect(hex).toHaveValue("#8400CD");
  await expect(rows[2].getByRole("button", { name: "配置灯光参数", exact: true })).toHaveAttribute("aria-haspopup", "dialog");
  await expect(rows[2].getByRole("switch", { name: "启用闲置关灯", exact: true })).not.toBeVisible();
  for (const theme of ["light", "dark"]) {
    await page.evaluate(value => document.documentElement.dataset.theme = value, theme);
    for (const width of [1440, 900, 600, 480, 360]) {
      await page.setViewportSize({ width, height: width === 1440 ? 1200 : 960 });
      await expect(board).toBeVisible();
      const [hero, group, keymap, hotkeys, options, color, levels] = await bounds([lighting, settings, ...rows, hex, brightness]);
      expect(group.y).toBeGreaterThanOrEqual(hero.y + hero.height);
      expect(group.x).toBeCloseTo(hero.x);
      expect(group.width).toBeCloseTo(hero.width);
      if (width === 1440) {
        expect(hotkeys.y).toBeCloseTo(keymap.y);
        expect(options.y).toBeCloseTo(keymap.y);
        expect(hotkeys.x).toBeGreaterThanOrEqual(keymap.x + keymap.width);
        expect(options.x).toBeGreaterThanOrEqual(hotkeys.x + hotkeys.width);
      } else if (width <= 600) {
        expect(hotkeys.y).toBeGreaterThanOrEqual(keymap.y + keymap.height);
        expect(options.y).toBeGreaterThanOrEqual(hotkeys.y + hotkeys.height);
        expect(options.x).toBeCloseTo(keymap.x);
        expect(options.width).toBeCloseTo(keymap.width);
      }
      for (const row of [keymap, hotkeys, options]) {
        expect(row.x + row.width).toBeLessThanOrEqual(group.x + group.width);
        expect(row.y + row.height).toBeLessThanOrEqual(group.y + group.height);
      }
      for (const control of [color, levels]) {
        expect(control.x).toBeGreaterThanOrEqual(hero.x);
        expect(control.x + control.width).toBeLessThanOrEqual(hero.x + hero.width);
      }
      expect(await main.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
      expect(await board.evaluate(el => {
        const frame = el.getBoundingClientRect();
        return Array.from(el.querySelectorAll(".ccc-lighting-board-key")).every(key => {
          const bounds = key.getBoundingClientRect();
          return bounds.width > 0 && bounds.height > 0 && bounds.left >= frame.left && bounds.right <= frame.right + 1
            && bounds.top >= frame.top && bounds.bottom <= frame.bottom + 1;
        });
      })).toBe(true);
      if (width === 1440 || width === 360 && theme === "light") {
        await page.screenshot({ path: `target/ui-check/keyboard-rgb-${theme}-${width}.png` });
      }
    }
  }
  for (const [index, action, title] of [[0, "编辑映射", "编辑按键映射与宏"], [1, "配置热键", "配置热键与屏显"], [2, "详情", "灯光策略说明"]]) {
    await rows[index].getByRole("button", { name: action, exact: true }).click();
    const dialog = page.getByRole("dialog", { name: title, exact: true });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "关闭弹窗", exact: true }).click();
  }
  expect(await writes(page)).toEqual([]);
});
