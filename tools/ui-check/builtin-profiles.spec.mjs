import { expect, test } from "@playwright/test";
import { MOCK_IPC } from "./mock-ipc.mjs";
import { profilePanel } from "./profile-review.mjs";
import { openPowerArea, openPowerProfileEditor } from "./workspace.mjs";

const builtin = page => page.getByRole("region", { name: "内置档案", exact: true });
const personal = page => page.getByRole("region", { name: "档案列表", exact: true });
const apply = page => profilePanel(page).getByRole("button", { name: "应用档案", exact: true });
const refresh = page => profilePanel(page).getByRole("switch", { name: "随内置档案切换内屏刷新率" });
const trial = page => page.getByRole("region", { name: "档案显示确认", exact: true });
const frequencies = page => page.evaluate(() => window.__uiFixture.display.displays.map(display => display.current.frequency));

async function select(page, name) {
  await builtin(page).getByRole("button", { name: new RegExp(`^${name}`) }).click();
  await expect(profilePanel(page).getByRole("heading", { name, exact: true })).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript({ content: MOCK_IPC });
  await page.goto("/");
});

test("档案选择和模式对照共用内容轴，窄窗回流且键盘可返回列表", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.evaluate(() => { window.__uiFixture.profile = null; });
  await openPowerArea(page, "配置档案");
  await expect(builtin(page).getByRole("button", { name: /，预览$/ })).toHaveCount(3);
  await expect(personal(page)).toContainText("还没有个人档案");
  await expect(profilePanel(page)).toHaveCount(0);
  const choices = builtin(page).getByRole("button", { name: /，预览$/ });
  const rowLayout = await choices.evaluateAll(rows => rows.map(row => row.getBoundingClientRect().toJSON()));
  expect(new Set(rowLayout.map(row => row.x)).size).toBe(3);
  expect(new Set(rowLayout.map(row => row.y)).size).toBe(1);
  expect(new Set(rowLayout.map(row => Math.round(row.width))).size).toBe(1);
  expect(new Set(rowLayout.map(row => row.height)).size).toBe(1);
  expect(rowLayout[0].right).toBeLessThan(rowLayout[1].left);
  expect(rowLayout[1].right).toBeLessThan(rowLayout[2].left);
  const cards = builtin(page).locator(':scope > [data-surface="card"]');
  await expect(cards).toHaveCount(3);
  expect(await cards.evaluateAll(items => items.every(item => parseFloat(getComputedStyle(item).borderTopWidth) > 0))).toBe(true);
  expect(rowLayout[0].bottom).toBeLessThan((await personal(page).boundingBox()).y);
  const artwork = choices.locator("svg.ccc-builtin-profile-art");
  await expect(artwork).toHaveCount(3);
  expect(await artwork.evaluateAll(images => images.map(image => image.dataset.presetPalette))).toEqual(["quiet", "eco", "performance"]);
  for (const image of await artwork.all()) {
    await expect(image).toHaveAttribute("aria-hidden", "true");
    await expect(image).toHaveCSS("pointer-events", "none");
    expect(await image.evaluate(node => node.getBoundingClientRect().top >=
      node.previousElementSibling.getBoundingClientRect().bottom)).toBe(true);
  }
  await page.screenshot({ path: testInfo.outputPath("profile-groups.png") });

  const row = builtin(page).getByRole("button", { name: /^安静办公/ });
  await row.focus();
  await row.press("Enter");
  const pane = profilePanel(page);
  await expect(pane.getByRole("heading", { name: "安静办公", exact: true })).toBeFocused();
  await expect(page.getByRole("heading", { name: "配置档案", exact: true })).toBeInViewport({ ratio: 1 });
  await expect(row).toHaveAttribute("aria-pressed", "true");
  const listBox = await builtin(page).boundingBox();
  const previewBox = await pane.boundingBox();
  expect(previewBox.x).toBeCloseTo(listBox.x);
  expect(previewBox.y).toBeGreaterThan(listBox.y + listBox.height);
  const mode = pane.getByRole("group", { name: "原厂模式变化" });
  await expect(mode.getByRole("group", { name: "当前原厂模式" })).toContainText("性能");
  const targetMode = mode.getByRole("group", { name: "目标原厂模式" });
  await expect(targetMode.locator(".ccc-preset-artwork")).toHaveAttribute("data-preset-palette", "quiet");
  await expect(targetMode.getByText("安静", { exact: true })).toBeVisible();
  await expect(targetMode).toContainText("包含原厂模式联动");
  await expect(pane.getByLabel("档案设置差异", { exact: true })).toHaveCount(0);
  const refreshBox = await refresh(page).boundingBox();
  const modeBox = await mode.boundingBox();
  expect(refreshBox.y).toBeGreaterThan(modeBox.y + modeBox.height);
  const settings = pane.getByRole("button", { name: "查看全部设置" });
  const copy = pane.getByRole("button", { name: "复制为我的档案" });
  await expect(copy).toBeVisible();
  const settingsBox = await settings.boundingBox();
  const applyBox = await apply(page).boundingBox();
  expect(settingsBox.y + settingsBox.height / 2).toBeCloseTo(applyBox.y + applyBox.height / 2, 0);
  await settings.click();
  const parameters = pane.getByLabel("档案参数预览", { exact: true });
  const parametersBox = await parameters.boundingBox();
  expect((await apply(page).boundingBox()).y).toBeGreaterThan(parametersBox.y + parametersBox.height);
  await settings.click();
  await pane.getByRole("button", { name: "收起预览" }).click();
  await expect(row).toBeFocused();
  await expect(row).toHaveAttribute("aria-pressed", "false");
  await expect(profilePanel(page)).toHaveCount(0);
  await select(page, "安静办公");
  await expect(mode).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("profile-preview.png") });
  await page.setViewportSize({ width: 360, height: 760 });
  await expect(page.locator(".ccc-shell")).toHaveClass(/\bis-collapsed\b/);
  await select(page, "移动续航");
  const narrowChoices = await choices.evaluateAll(rows => rows.map(row => row.getBoundingClientRect().toJSON()));
  expect(new Set(narrowChoices.map(row => row.x)).size).toBe(1);
  expect(new Set(narrowChoices.map(row => row.y)).size).toBe(3);
  expect(narrowChoices[0].bottom).toBeLessThan(narrowChoices[1].top);
  expect(narrowChoices[1].bottom).toBeLessThan(narrowChoices[2].top);
  expect(await artwork.evaluateAll(images => images.every(image => {
    const bounds = image.getBoundingClientRect();
    const row = image.closest("button").getBoundingClientRect();
    return bounds.width > 0 && bounds.right <= row.right && bounds.bottom <= row.bottom;
  }))).toBe(true);
  const narrowList = await personal(page).boundingBox();
  const narrowPreview = await pane.boundingBox();
  expect(narrowPreview.y + narrowPreview.height).toBeLessThan(narrowList.y);
  const narrowModeCards = await mode.locator(".ccc-profile-mode").evaluateAll(cards => cards.map(card => {
    const { top, bottom, left } = card.getBoundingClientRect();
    return { top, bottom, left };
  }));
  expect(narrowModeCards[1].left).toBeCloseTo(narrowModeCards[0].left);
  expect(narrowModeCards[1].top).toBeGreaterThan(narrowModeCards[0].bottom);
  await expect(pane.getByRole("heading", { name: "移动续航", exact: true })).toBeInViewport();
  await apply(page).scrollIntoViewIfNeeded();
  await expect(apply(page)).toBeInViewport();
  expect((await copy.boundingBox()).x).toBeCloseTo(narrowPreview.x, 0);
  expect((await apply(page).boundingBox()).width).toBeCloseTo(narrowPreview.width, 0);
  expect(await profilePanel(page).evaluate(panel => panel.scrollWidth - panel.clientWidth)).toBeLessThanOrEqual(1);
  await page.screenshot({ path: testInfo.outputPath("profile-preview-narrow.png") });
  await openPowerArea(page, "电源设置");
  await openPowerArea(page, "配置档案");
  await expect(profilePanel(page).getByRole("heading", { name: "移动续航", exact: true })).toBeVisible();
  await page.evaluate(() => { document.documentElement.dataset.theme = "dark"; });
  await expect(profilePanel(page).getByRole("heading", { name: "移动续航", exact: true })).toHaveCSS("color", "rgb(255, 255, 255)");
  expect(await page.evaluate(() => window.__uiFixture.calls.filter(call => /^(apply_(builtin_)?profile|save_profile)$/.test(call.command))))
    .toEqual([]);
});

test("内置预览只读，同名个人档案存在时也能另存目标副本", async ({ page }) => {
  await page.evaluate(() => { window.__uiFixture.profile.name = "安静办公"; });
  await openPowerArea(page, "配置档案");
  await expect(builtin(page).getByRole("button")).toHaveCount(3);
  await expect(personal(page).getByRole("heading", { name: "我的档案" })).toBeVisible();
  await select(page, "安静办公");
  await expect(profilePanel(page).getByRole("button", { name: "更多", exact: true })).toHaveCount(0);
  await expect(refresh(page)).not.toBeChecked();
  await profilePanel(page).getByRole("button", { name: "复制为我的档案", exact: true }).click();
  const copy = page.getByRole("dialog", { name: "复制为我的档案" });
  const name = copy.getByRole("textbox", { name: "档案名" });
  await name.fill("安静办公");
  await expect(copy.getByRole("button", { name: "保存副本" })).toBeDisabled();
  await name.fill("图书馆");
  await copy.getByRole("button", { name: "保存副本" }).click();
  await expect(profilePanel(page).getByRole("heading", { name: "图书馆" })).toBeVisible();
  await expect(profilePanel(page).getByRole("button", { name: "更多" })).toBeVisible();
  const state = await page.evaluate(() => {
    const data = window.__uiFixture;
    return { file: data.profile, existing: data.otherProfiles.map(file => file.name),
      commands: data.calls.filter(call => /^(save_profile|apply_profile|apply_builtin_profile|set_startup_profile|save_power_profile_policy)$/.test(call.command)).map(call => call.command) };
  });
  expect(state.file.settings).toMatchObject({ oemPowerMode: 0, display: null, pl1W: null, gpu: null });
  expect(state.existing).toContain("安静办公");
  expect(state.commands).toEqual(["save_profile"]);
  await openPowerProfileEditor(page);
  await page.getByRole("combobox", { name: "启动档案", exact: true }).click();
  await expect(page.getByRole("option", { name: "图书馆", exact: true })).toBeVisible();
  await expect(page.getByRole("option", { name: "插电游戏", exact: true })).toHaveCount(0);
});

test("游戏档在电池或未知供电时阻止应用，插电后可重新预览", async ({ page }) => {
  await page.evaluate(() => { window.__uiFixture.battery.power.acOnline = false; });
  await openPowerArea(page, "配置档案");
  await select(page, "插电游戏");
  const panel = profilePanel(page);
  await expect(panel.getByRole("alert")).toContainText("当前使用电池供电");
  await expect(apply(page)).toHaveCount(0);
  await page.evaluate(() => { window.__uiFixture.battery.power.acOnline = null; });
  await panel.getByRole("button", { name: "重新预览" }).click();
  await expect(panel.getByRole("alert")).toContainText("供电状态未知");
  await page.evaluate(() => { window.__uiFixture.battery.power.acOnline = true; });
  await panel.getByRole("button", { name: "重新预览" }).click();
  await expect(apply(page)).toBeEnabled();
  await apply(page).click();
  await expect(panel.getByRole("region", { name: "最近应用记录" })).toContainText("已应用");
  expect(await page.evaluate(() => window.__uiFixture.performanceOptions.currentMode)).toBe(2);
});

test("三份档案共享刷新率选项，确认后只改变内屏", async ({ page }, testInfo) => {
  await page.evaluate(() => {
    const data = window.__uiFixture;
    const panel = data.display.displays[0];
    panel.frequencies = [60, 120, 144]; panel.current.frequency = 144;
    data.display.displays.push({ current: { ...panel.current, device: "DISPLAY2", identity: "external", name: "外接屏", frequency: 120 },
      frequencies: [60, 120, 144], primary: false });
  });
  await openPowerArea(page, "配置档案");
  await select(page, "安静办公");
  await refresh(page).check();
  await expect(refresh(page)).toBeFocused();
  await profilePanel(page).getByRole("combobox", { name: "办公刷新率" }).click();
  await page.getByRole("option", { name: "120 Hz" }).click();
  await expect(profilePanel(page)).toContainText("续航 60 Hz · 游戏 144 Hz");
  await expect(apply(page)).toBeEnabled();
  const difference = profilePanel(page).getByLabel("档案设置差异", { exact: true });
  await expect(difference).toContainText("显示试用 15 秒，需保留确认");
  await expect(difference.getByRole("group", { name: "当前值" })).toContainText("144 Hz");
  await expect(difference.getByRole("group", { name: "目标值" })).toContainText("120 Hz");
  expect(await frequencies(page)).toEqual([144, 120]);
  await page.screenshot({ path: testInfo.outputPath("builtin-profiles.png") });
  for (const [name, mode, hz] of [["移动续航", 1, 60], ["插电游戏", 2, 144], ["安静办公", 0, 120]]) {
    await select(page, name);
    await expect(apply(page)).toBeEnabled();
    await apply(page).click();
    await expect(trial(page)).toBeVisible();
    expect(await frequencies(page)).toEqual([hz, 120]);
    await trial(page).getByRole("button", { name: "保留显示并继续档案" }).click();
    await expect(trial(page)).toHaveCount(0);
    await expect(profilePanel(page).getByRole("region", { name: "最近应用记录" })).toContainText("已应用");
    expect(await page.evaluate(() => window.__uiFixture.performanceOptions.currentMode)).toBe(mode);
  }
});

test("显示试用中拔电会撤回游戏刷新率", async ({ page }) => {
  await openPowerArea(page, "配置档案");
  await select(page, "插电游戏");
  await refresh(page).check();
  await expect(apply(page)).toBeEnabled();
  await apply(page).click();
  await expect(trial(page)).toBeVisible();
  expect(await frequencies(page)).toEqual([144]);
  await page.evaluate(() => { window.__uiFixture.battery.power.acOnline = false; });
  await trial(page).getByRole("button", { name: "保留显示并继续档案" }).click();
  await expect(trial(page)).toHaveCount(0);
  await expect(profilePanel(page).getByRole("region", { name: "最近应用记录" })).toContainText("当前使用电池供电");
  expect(await frequencies(page)).toEqual([60]);
});

test("已有自动刷新率管理时只提供原厂模式预览", async ({ page }) => {
  await page.evaluate(() => { window.__uiFixture.autoRefresh.initial = [0, 0, 144]; });
  await openPowerArea(page, "配置档案");
  await select(page, "移动续航");
  await expect(refresh(page)).toBeDisabled();
  await expect(profilePanel(page)).toContainText("内屏刷新率由「自动刷新率」管理");
  await expect(apply(page)).toBeEnabled();
});
