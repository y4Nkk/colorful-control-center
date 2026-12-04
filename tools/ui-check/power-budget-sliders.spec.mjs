import { expect, test } from "@playwright/test";
import { MOCK_IPC } from "./mock-ipc.mjs";
import { openWorkspace } from "./workspace.mjs";

const cpuCard = page => page.getByRole("region", { name: "CPU 调校", exact: true });
const gpuCard = page => page.getByRole("region", { name: "GPU 调校", exact: true });
const budgetCard = page => page.getByRole("region", { name: "功耗分配", exact: true });
const platform = page => budgetCard(page).getByRole("region", { name: "整机功耗", exact: true });
const cpu = page => budgetCard(page).getByRole("region", { name: "CPU 功耗上限", exact: true });
const participate = page => cpu(page).getByRole("switch", { name: "参与功耗分配", exact: true });
const actions = page => budgetCard(page).getByRole("region", { name: "功耗分配操作", exact: true });
const gpu = page => budgetCard(page).getByRole("region", { name: "GPU 功耗上限", exact: true });
const slider = (section, name) => section.getByRole("slider", { name, exact: true });
const button = (section, name) => section.getByRole("button", { name, exact: true });
const pl1 = page => slider(cpu(page), "持续功耗上限");
const pl2 = page => slider(cpu(page), "短时功耗上限");
const gpuLimit = page => slider(gpu(page), "GPU 设定上限");
const totalLock = page => platform(page).getByRole("switch", { name: "锁定 CPU + GPU 功耗上限合计", exact: true });
const gpuInput = page => gpu(page).getByRole("spinbutton", { name: "GPU 设定上限（W）" });

async function openBudget(page, { hasCpu = true, writableGpu = false } = {}) {
  await page.addInitScript({ content: MOCK_IPC });
  await page.goto("/");
  await page.evaluate(({ hasCpu, writableGpu }) => {
    const { power, budget } = window.__uiFixture;
    power.msrRuntimeAvailable = hasCpu;
    power.runtime.pl1W = 65.125;
    if (writableGpu) {
      Object.assign(budget.gpu, { requestedMw: 110125, minMw: 5003, maxMw: 140777 });
      budget.gpuIssue = null;
    }
  }, { hasCpu, writableGpu });
  await openWorkspace(page, "性能与散热");
}

async function drag(page, field, fraction, duringDrag) {
  await expect(field).toBeEnabled();
  await field.evaluate(input => input.scrollIntoView({ block: "center", behavior: "instant" }));
  const track = field.locator("..");
  const rail = await track.locator(".ccc-range-ticks").boundingBox();
  const thumb = track.locator(".ccc-range-thumb");
  const thumbBox = (await thumb.count()) > 0 ? await thumb.boundingBox() : null;
  expect(rail?.width).toBeGreaterThan(0);
  const x = thumbBox ? thumbBox.x + thumbBox.width / 2 : rail.x - 3;
  const y = rail.y + rail.height / 2;
  const edge = fraction === 0 ? -3 : fraction === 1 ? 3 : 0;
  await page.mouse.move(x, y);
  await page.mouse.down();
  try {
    await page.mouse.move(rail.x + rail.width * fraction + edge, y, { steps: 8 });
    await duringDrag?.();
  } finally {
    await page.mouse.up();
  }
}

function hardware(page) {
  return page.evaluate(() => {
    const { budget, power, calls } = window.__uiFixture;
    return {
      cpu: [power.runtime.pl1W, power.runtime.pl2W], gpu: budget.gpu.requestedMw,
      writes: calls.map(item => item.command).filter(name => [
        "start_power_budget", "stop_power_budget", "apply_runtime_cpu", "apply_saved_cpu",
      ].includes(name)),
    };
  });
}

async function expectAlignedRows(sections) {
  for (const selector of ["h3", ".ccc-budget-primary .ccc-range-track"]) {
    const boxes = await Promise.all(sections.map(section => section.locator(selector).boundingBox()));
    for (const box of boxes.slice(1)) expect(box.y).toBeCloseTo(boxes[0].y, 1);
  }
}

async function expectSwitchRows(sections, sideBySide = true) {
  const positions = await Promise.all(sections.map(section => section.locator(".ccc-budget-switch-row").evaluate(row => {
    const box = row.getBoundingClientRect();
    const label = row.querySelector(".ccc-settings-label").getBoundingClientRect();
    const track = row.querySelector(".ccc-switch-track").getBoundingClientRect();
    return { labelY: label.y + label.height / 2, trackY: track.y + track.height / 2,
      labelInset: label.left - box.left, trackInset: box.right - track.right };
  })));
  for (const position of positions) {
    expect(position.labelInset).toBeCloseTo(0, 1);
    expect(position.trackInset).toBeCloseTo(0, 1);
    expect(position.labelY).toBeCloseTo(position.trackY, 1);
    if (sideBySide) expect(position.trackY).toBeCloseTo(positions[0].trackY, 1);
  }
}

async function captureBudget(page, size, theme = "light") {
  await page.mouse.move(0, 0);
  await page.evaluate(theme => {
    document.documentElement.dataset.theme = theme;
    const sample = window.__uiHardwareSnapshot();
    sample.cpuPackagePower = { kind: "measured", watts: 47.2 };
    sample.nvidia.powerDrawW = 86.4;
    window.__uiEmitHardware(sample);
  }, theme);
  await expect(cpuCard(page).getByRole("group", { name: "实时封装功耗" })).toContainText("47.2 W");
  await cpuCard(page).evaluate(element => element.scrollIntoView({ block: "start", behavior: "instant" }));
  const stage = budgetCard(page).locator(":scope > header");
  const artwork = stage.locator(".ccc-power-budget-artwork");
  await expect(artwork).toBeVisible();
  await expect(artwork).toHaveAttribute("aria-hidden", "true");
  await expect(artwork).toHaveCSS("pointer-events", "none");
  const [titleBox, artworkBox, infoBox] = await Promise.all([
    stage.getByRole("heading").boundingBox(), artwork.boundingBox(), stage.getByRole("button").boundingBox(),
  ]);
  expect(titleBox.x + titleBox.width).toBeLessThanOrEqual(artworkBox.x);
  expect(artworkBox.x + artworkBox.width).toBeLessThanOrEqual(infoBox.x);
  const palettes = await budgetCard(page).locator(".ccc-budget-grid > section").evaluateAll(regions =>
    regions.map(region => [region.dataset.palette, getComputedStyle(region).backgroundColor]));
  expect(palettes.map(([palette]) => palette)).toEqual(["power-budget", "overview-cpu", "overview-gpu"]);
  expect(new Set(palettes.map(([, background]) => background)).size).toBe(3);
  const cooling = page.getByRole("region", { name: "散热控制", exact: true });
  const [cpuBox, gpuBox, budgetBox, coolingBox, platformBox, cpuLimits, gpuLimits] = await Promise.all(
    [cpuCard(page), gpuCard(page), budgetCard(page), cooling, platform(page), cpu(page), gpu(page)].map(region => region.boundingBox()));
  expect(budgetBox.y).toBeGreaterThanOrEqual(Math.max(cpuBox.y + cpuBox.height, gpuBox.y + gpuBox.height));
  expect(budgetBox.y + budgetBox.height).toBeLessThan(coolingBox.y);
  expect(budgetBox.x).toBeCloseTo(cpuBox.x, 0);
  expect(budgetBox.x + budgetBox.width).toBeCloseTo(gpuBox.x + gpuBox.width, 0);
  if (size === "wide") {
    expect(cpuLimits.y).toBeCloseTo(platformBox.y, 0);
    expect(gpuLimits.y).toBeCloseTo(platformBox.y, 0);
    expect(cpuLimits.x).toBeGreaterThan(platformBox.x);
    expect(gpuLimits.x).toBeGreaterThan(cpuLimits.x);
    expect(cpuLimits.width).toBeCloseTo(platformBox.width, 0);
    expect(gpuLimits.width).toBeCloseTo(platformBox.width, 0);
    await expectAlignedRows([platform(page), cpu(page), gpu(page)]);
  } else {
    expect(cpuLimits.y).toBeGreaterThan(platformBox.y + platformBox.height);
    expect(gpuLimits.y).toBeGreaterThan(cpuLimits.y + cpuLimits.height);
  }
  await expectSwitchRows([platform(page), cpu(page), gpu(page)], size === "wide");
  await budgetCard(page).screenshot({
    path: `target/ui-check/power-budget-switches-${size}${theme === "dark" ? "-dark" : ""}.png`, animations: "disabled",
  });
}

test("GPU 仅有执行上限时显示紧凑摘要，整机和 CPU 使用可用宽度", async ({ page }, testInfo) => {
  await openBudget(page);
  const summary = gpu(page);
  await expect(summary.getByText("生效上限", { exact: true })).toBeVisible();
  await expect(summary).toContainText("140 W");
  await expect(summary).toContainText("驱动未提供当前设定值，GPU 上限暂不可调");
  await expect(platform(page)).toContainText("先在 CPU 区开启「参与功耗分配」。");
  await expect(summary.getByRole("switch")).toHaveCount(0);
  await expect(gpuLimit(page)).toHaveCount(0);

  for (const width of [1440, 960, 430]) {
    await page.setViewportSize({ width, height: 900 });
    const [whole, processor, graphics] = await Promise.all([platform(page), cpu(page), summary].map(panel => panel.boundingBox()));
    expect(graphics.y).toBeGreaterThan(processor.y + processor.height);
    expect(graphics.height).toBeLessThan(processor.height);
    expect(graphics.x).toBeCloseTo(whole.x, 0);
    expect(graphics.x + graphics.width).toBeCloseTo(processor.x + processor.width, 0);
    if (width > 430) {
      expect(processor.y).toBeCloseTo(whole.y, 0);
      expect(processor.width).toBeCloseTo(whole.width, 0);
    } else {
      expect(processor.y).toBeGreaterThan(whole.y + whole.height);
      expect(processor.x).toBeCloseTo(whole.x, 0);
    }
    expect(await budgetCard(page).evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    if (width === 1440) await budgetCard(page).screenshot({ path: testInfo.outputPath("gpu-power-read-only.png"), animations: "disabled" });
  }
});

async function preview(page, original, request) {
  expect(await hardware(page)).toEqual(original);
  await expect(button(page, "预览功耗分配")).toHaveCount(1);
  await button(actions(page), "预览功耗分配").click();
  const dialog = page.getByRole("dialog", { name: "确认功耗分配" });
  await expect(dialog).toBeVisible();
  expect(await page.evaluate(() => window.__uiFixture.budget.preview.request)).toEqual(request);
  expect(await hardware(page)).toEqual(original);
  return dialog;
}

test("并排功耗区对齐开关、文案和主滑轨，提示换行后仍对齐", async ({ page }) => {
  await page.setViewportSize({ width: 1460, height: 1200 });
  await openBudget(page, { writableGpu: true });
  await participate(page).check();
  const gpuSwitch = gpu(page).getByRole("switch", { name: "指定 GPU 功耗上限" });
  await gpuSwitch.check();
  await expect(totalLock(page)).toBeVisible();
  const total = platform(page).getByLabel("CPU 与 GPU 功耗上限合计", { exact: true });
  await expect(total).toContainText("175.125 W");
  await totalLock(page).check();
  await expect(actions(page).getByRole("switch")).toHaveCount(0);
  await expectAlignedRows([platform(page), cpu(page), gpu(page)]);
  await expectSwitchRows([platform(page), cpu(page), gpu(page)]);
  const [totalBox, platformTrack] = await Promise.all([
    total.locator("dd").boundingBox(), platform(page).locator(".ccc-range-track").boundingBox(),
  ]);
  expect(totalBox.x + totalBox.width).toBeCloseTo(platformTrack.x + platformTrack.width, 1);
  const gpuReadback = gpu(page).getByLabel("显卡功耗上限读数", { exact: true });
  const [totalLabel, gpuLabel] = await Promise.all([total.locator("dt").boundingBox(), gpuReadback.locator("dt").first().boundingBox()]);
  expect(totalLabel.y).toBeCloseTo(gpuLabel.y, 1);
  const readback = await gpuReadback.locator("dd").evaluateAll(values =>
    values.map(value => value.getBoundingClientRect().right));
  expect(readback).toHaveLength(2);
  expect(readback[0]).toBeCloseTo(readback[1], 1);

  const issue = "显卡驱动暂停接受功耗设置。请检查显卡的连接和当前供电，重新读取显卡后再设置请求上限。";
  await page.evaluate(issue => { window.__uiFixture.budget.gpuIssue = issue; }, issue);
  await expect(gpu(page).getByText(issue, { exact: true })).toBeVisible();
  await expect(gpuSwitch).toHaveAccessibleDescription(issue);
  await expectAlignedRows([platform(page), cpu(page), gpu(page)]);
  await expectSwitchRows([platform(page), cpu(page), gpu(page)]);
  const [platformNote, gpuNote] = await Promise.all(
    [platform(page), gpu(page)].map(section => section.locator(".ccc-budget-status").boundingBox()));
  expect(platformNote.y).toBeCloseTo(gpuNote.y, 1);

  await cpu(page).getByRole("tab", { name: "保存设置" }).click();
  await expect(participate(page)).toHaveCount(0);
  await expectAlignedRows([platform(page), cpu(page), gpu(page)]);
  await cpu(page).getByRole("tab", { name: "即时调整" }).click();
  await page.setViewportSize({ width: 1024, height: 1250 });
  await expectAlignedRows([cpu(page), gpu(page)]);
  await expectSwitchRows([cpu(page), gpu(page)]);
  const [platformBox, cpuBox, gpuBox] = await Promise.all([platform(page).boundingBox(), cpu(page).boundingBox(), gpu(page).boundingBox()]);
  expect(platformBox.y + platformBox.height).toBeLessThan(cpuBox.y);
  expect(platformBox.width).toBeGreaterThan(cpuBox.width);
  expect(cpuBox.x + cpuBox.width).toBeLessThan(gpuBox.x);
});

test("CPU 双滑块保持上下限顺序，拖动可选整机目标后须确认才写入", async ({ page }) => {
  await openBudget(page);
  const original = await hardware(page);
  await expect(gpu(page).getByText("140 W", { exact: true })).toBeVisible();
  await expect(gpuLimit(page)).toHaveCount(0);
  const average = platform(page).getByRole("spinbutton", { name: "整机平均功耗目标（W）" });
  const averageRail = slider(platform(page), "整机平均功耗目标");
  await expect(average).toBeVisible();
  await expect(averageRail).toBeDisabled();
  await participate(page).check();
  await expect(totalLock(page)).toHaveCount(0);
  await drag(page, pl1(page), 1);
  await expect(pl1(page)).toHaveValue("157");
  await expect(pl2(page)).toHaveValue("157");
  await drag(page, pl2(page), 0);
  await expect(pl2(page)).toHaveValue("35");
  await expect(pl1(page)).toHaveValue("35");
  await expect(average).toHaveValue("");
  await expect(platform(page).locator(".ccc-range-thumb, .ccc-range-fill")).toHaveCount(0);
  await drag(page, averageRail, 0);
  await expect(average).toHaveValue("0.1");
  await average.fill("");
  await drag(page, averageRail, 0.38);
  await expect(platform(page).locator(".ccc-range-thumb")).toBeVisible();
  const watts = Number(await average.inputValue());
  expect(watts).toBeGreaterThan(0);
  const request = { cpu: { pl1W: 35, pl2W: 35 }, averageTargetW: watts, gpuLimitMw: null };
  const dialog = await preview(page, original, request);
  await expect(dialog.getByText("65.125 → 35 W", { exact: true })).toBeVisible();
  await expect(dialog.getByText(`${watts} W`, { exact: true })).toBeVisible();
  await button(dialog, "启用功耗分配").click();
  await expect(actions(page).getByRole("status")).toHaveText("功耗分配运行中");
  expect(await hardware(page)).toEqual({ cpu: [35, 35], gpu: null, writes: ["start_power_budget"] });
});

test("整机平均功耗目标在拖动时提示量程，松开或取消后收起", async ({ page }) => {
  const width = 430;
  await page.setViewportSize({ width, height: 760 });
  await openBudget(page);
  const original = await hardware(page);
  await participate(page).check();
  const averageRail = slider(platform(page), "整机平均功耗目标");
  const hint = "滑块设定范围为 0.1–300 W，其他正瓦数可直接输入。适配器额定功率以铭牌为准，整机上限由固件决定。短时功耗可能超过目标。";
  const tooltip = page.getByRole("tooltip", { name: hint, exact: true });
  await expect(averageRail).toHaveAccessibleDescription(hint);
  await expect(tooltip).toHaveCount(0);
  await drag(page, averageRail, 0.4, async () => {
    await expect(tooltip).toBeVisible();
    const { x, width: popupWidth } = await page.locator(".ccc-tooltip").filter({ hasText: hint }).boundingBox();
    expect(x).toBeGreaterThanOrEqual(0);
    expect(x + popupWidth).toBeLessThanOrEqual(width);
  });
  await expect(tooltip).toHaveCount(0);
  await drag(page, averageRail, 0.6, async () => {
    await expect(tooltip).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(tooltip).toHaveCount(0);
  });
  expect(await hardware(page)).toEqual(original);
});

test("仅 GPU 可调时能拖至驱动报告的两个毫瓦边界", async ({ page }) => {
  await page.setViewportSize({ width: 640, height: 720 });
  await openBudget(page, { hasCpu: false, writableGpu: true });
  const original = await hardware(page);
  await cpu(page).getByRole("tab", { name: "即时调整" }).click();
  await expect(participate(page)).toBeDisabled();
  await expect(gpuLimit(page)).toBeVisible();
  await expect(gpuLimit(page)).toBeDisabled();
  await expect(gpuInput(page)).toHaveValue("110.125");
  await gpu(page).getByRole("switch", { name: "指定 GPU 功耗上限" }).check();
  await expect(totalLock(page)).toHaveCount(0);
  await drag(page, gpuLimit(page), 0);
  await expect(gpuInput(page)).toHaveValue("5.003");
  await drag(page, gpuLimit(page), 1);
  await expect(gpuInput(page)).toHaveValue("140.777");
  const dialog = await preview(page, original, { cpu: null, averageTargetW: null, gpuLimitMw: 140777 });
  await expect(dialog.getByText("110.125 W → 140.777 W")).toBeVisible();
  await expect(dialog.getByText("CPU 持续上限", { exact: true })).toHaveCount(0);
  await button(dialog, "启用功耗分配").click();
  await expect(actions(page).getByRole("status")).toHaveText("功耗分配运行中");
  await expect(gpuLimit(page)).toBeDisabled();
  await expect(gpuInput(page)).toHaveValue("140.777");
  expect(await hardware(page)).toEqual({ ...original, gpu: 140777, writes: ["start_power_budget"] });
});

test("锁定合计后从 CPU 和 GPU 两端拖动均保留总毫瓦数，PL2 独立限幅", async ({ page }) => {
  await page.setViewportSize({ width: 1460, height: 1600 });
  await openBudget(page, { writableGpu: true });
  const original = await hardware(page);
  await participate(page).check();
  await gpu(page).getByRole("switch", { name: "指定 GPU 功耗上限" }).check();
  await expect(gpuCard(page).getByRole("slider")).toHaveCount(2);
  await expect(cpuCard(page).getByRole("slider")).toHaveCount(2);
  for (const section of [platform(page), cpu(page), gpu(page)]) await expect(section).toBeVisible();
  await expect(budgetCard(page).locator("[aria-expanded], details")).toHaveCount(0);
  await totalLock(page).check();
  const totalMw = 65_000 + 110_125;
  await drag(page, pl1(page), 1);
  await expect(pl1(page)).toHaveValue("100");
  await expect(pl2(page)).toHaveValue("100");
  await expect(gpuInput(page)).toHaveValue("75.125");
  await drag(page, gpuLimit(page), 1);
  await expect(pl1(page)).toHaveValue("35");
  await expect(gpuInput(page)).toHaveValue("140.125");
  await drag(page, gpuLimit(page), 0.52);
  const cpuW = Number(await pl1(page).inputValue());
  const gpuW = Number(await gpuInput(page).inputValue());
  expect(cpuW).toBeGreaterThan(35);
  expect(cpuW).toBeLessThan(100);
  expect(cpuW * 1000 + Math.round(gpuW * 1000)).toBe(totalMw);
  await captureBudget(page, "wide");
  await captureBudget(page, "wide", "dark");
  await drag(page, pl2(page), 0);
  await expect(pl2(page)).toHaveValue(String(cpuW));
  await expect(pl1(page)).toHaveValue(String(cpuW));
  await expect(gpuInput(page)).toHaveValue(String(gpuW));
  const request = { cpu: { pl1W: cpuW, pl2W: cpuW }, gpuLimitMw: totalMw - cpuW * 1000, averageTargetW: null };
  const dialog = await preview(page, original, request);
  await expect(dialog.getByText(`65.125 → ${cpuW} W`, { exact: true })).toBeVisible();
  await expect(dialog.getByText(`110.125 W → ${gpuW} W`, { exact: true })).toBeVisible();
  await button(dialog, "取消").click();
  expect(await hardware(page)).toEqual(original);
  await page.setViewportSize({ width: 390, height: 2250 });
  await captureBudget(page, "narrow", "dark");
});
