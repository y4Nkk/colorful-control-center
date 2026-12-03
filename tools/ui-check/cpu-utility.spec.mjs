import { test, expect } from "@playwright/test";
import { MOCK_IPC } from "./mock-ipc.mjs";

const processor = (page, part) => page.getByRole("region", { name: part + " 运行读数", exact: true });
const cpu = page => processor(page, "CPU");
const frequency = (panel, part = "CPU") => panel.getByLabel(part === "CPU" ? "活跃频率" : "当前频率", { exact: true });
const usage = page => cpu(page).getByRole("meter", { name: "CPU 利用率", exact: true });
const missing = page => cpu(page).getByRole("img", { name: "CPU 利用率：暂无读数", exact: true });
async function publish(page, valuePct, age = 0, error = null) {
  await page.evaluate(async ({ valuePct, age, error }) => {
    const data = window.__uiFixture;
    const snapshot = window.__uiHardwareSnapshot();
    snapshot.sampledAtMs = data.lastCpuSample = Math.max(Date.now(), data.lastCpuSample ?? 0) + 1000;
    snapshot.cpuUtility = valuePct == null ? null : { valuePct, clockMhz: 2900, maxActiveClockMhz: 4700, sampledAtMs: snapshot.sampledAtMs - age };
    snapshot.warnings = error ? [error] : [];
    window.__uiEmitHardware(snapshot);
  }, { valuePct, age, error });
}
test.beforeEach(async ({ page }) => {
  await page.addInitScript({ content: MOCK_IPC });
  await page.addInitScript(() => {
    const invoke = window.__TAURI_INTERNALS__.invoke;
    window.__TAURI_INTERNALS__.invoke = async (command, args) => {
      const result = await invoke(command, args);
      return command === "read_system_inventory" ? { ...result, warnings: ["隔离系统资料诊断"] } : result;
    };
  });
  await page.goto("/");
  await expect(usage(page)).toHaveAttribute("aria-valuenow", "42");
});
test("CPU 指标使用文字和数字，查看不会写入", async ({ page }) => {
  await expect(cpu(page).getByLabel("风扇强度", { exact: true })).toHaveText("30 %");
  await expect(usage(page)).toHaveAttribute("aria-valuemax", "100");
  await expect(frequency(cpu(page))).toHaveText("2900 MHz");
  await expect(cpu(page).locator(".ccc-processor-metrics svg, .ccc-processor-metrics img")).toHaveCount(0);
  await expect(usage(page).locator(".ccc-meter-ring-fill")).toHaveAttribute("stroke-dasharray", "42 100");
  const writes = await page.evaluate(() => window.__uiFixture.calls.filter(call => /^(apply_|restore_|set_)/.test(call.command) && call.command !== "set_shortcut_recording"));
  expect(writes).toEqual([]);
});

test("CPU 和 GPU 功耗位于卡头底层，区分零值、缺测和停采", async ({ page }) => {
  const cpuPower = cpu(page).getByLabel("封装功耗", { exact: true });
  const gpuPower = processor(page, "GPU").getByLabel("当前功耗", { exact: true });
  await expect(cpuPower).toHaveText("暂无功耗读数");
  await expect(gpuPower).toHaveText("—");
  const emit = (cpuPackagePower, powerDrawW) => page.evaluate(async ({ cpuPackagePower, powerDrawW }) => {
    const state = window.__uiFixture;
    state.pauseHardwareSnapshots = true;
    const sample = window.__uiHardwareSnapshot();
    sample.sampledAtMs = state.lastPowerSample = Math.max(Date.now(), state.lastPowerSample ?? 0) + 1;
    sample.cpuPackagePower = cpuPackagePower;
    sample.nvidia.powerDrawW = powerDrawW;
    sample.nvidia.powerLimitW = 140;
    window.__uiEmitHardware(sample);
  }, { cpuPackagePower, powerDrawW });

  await emit({ kind: "sampling" }, null);
  await expect(cpuPower).toHaveText("功耗采样中");
  await emit({ kind: "notReported" }, null);
  await expect(cpuPower).toHaveText("功耗未上报");
  await emit({ kind: "readFailed" }, null);
  await expect(cpuPower).toHaveText("功耗读取失败");
  await emit({ kind: "measured", watts: 28.52 }, 47.64);
  await expect(cpuPower).toHaveText("28.5 W");
  await expect(gpuPower).toHaveText("47.6 W");
  for (const [part, label] of [["CPU", "封装功耗"], ["GPU", "当前功耗"]]) {
    const header = processor(page, part).locator(".ccc-hardware-identity");
    await expect(header.getByLabel(label, { exact: true })).toHaveCSS("z-index", "0");
    await expect(header.locator(".ccc-hardware-emblem")).toHaveCSS("z-index", "2");
  }
  await emit({ kind: "unavailable" }, 0);
  await expect(cpuPower).toHaveText("暂无功耗读数");
  await expect(gpuPower).toHaveText("0 W");
  await emit({ kind: "measured", watts: 0 }, null);
  await expect(cpuPower).toHaveText("0 W");
  await expect(gpuPower).toHaveText("—");
  await emit({ kind: "measured", watts: 20 }, 40);
  await expect(cpuPower).toHaveText("20 W");
  await expect(gpuPower).toHaveText("40 W");
  await expect(page.getByText("读数停滞", { exact: true })).toBeVisible({ timeout: 6000 });
  await expect(cpuPower).toHaveText("暂无功耗读数");
  await expect(gpuPower).toHaveText("—");
});

test("首次采样和读取失败显示未知，真实零值保留为零并可恢复", async ({ page }) => {
  await publish(page, null); await expect(missing(page)).toBeVisible();
  await expect(missing(page).locator("output")).toHaveText("—");
  await expect(missing(page).locator(".ccc-meter-ring-track")).toBeVisible();
  await expect(missing(page).locator(".ccc-meter-ring-fill")).toHaveCount(0);
  await publish(page, 0); await expect(usage(page)).toHaveAttribute("aria-valuenow", "0");
  await expect(usage(page).locator("output")).toHaveText("0 %");
  await expect(usage(page).locator(".ccc-meter-ring-fill")).toHaveCount(0);
  await publish(page, null, 0, "CPU效用读取失败：隔离计数器不可用"); await expect(missing(page)).toBeVisible();
  await expect(page.getByRole("button", { name: "监控诊断", exact: true })).toHaveCount(0);
  await publish(page, 76); await expect(usage(page)).toHaveAttribute("aria-valuenow", "76");
});
test("过期和未来时间戳不显示为当前利用率或频率", async ({ page }) => {
  await publish(page, 90, 2501); await expect(missing(page)).toBeVisible();
  await expect(frequency(cpu(page))).toHaveText("—");
  await publish(page, 90, -1); await expect(missing(page)).toBeVisible();
  await expect(frequency(cpu(page))).toHaveText("—");
  await publish(page, 90, 2500); await expect(usage(page)).toHaveAttribute("aria-valuenow", "90");
  await expect(frequency(cpu(page))).toHaveText("2900 MHz");
  await cpu(page).getByRole("button", { name: "CPU 规格" }).click();
  const dialog = page.getByRole("dialog", { name: "CPU 硬件参数" });
  const peak = dialog.locator(".ccc-fact-row").filter({ hasText: "最高活跃频率（估算）" });
  await expect(peak.locator("dd")).toHaveText("4700 MHz");
  await publish(page, 90, 2501);
  await expect(peak.locator("dd")).toHaveText("未知");
});

test("频率短暂缺测时保留近期值，持续缺测或停采时结束保留", async ({ page }) => {
  const start = await page.evaluate(() => {
    window.__uiFixture.pauseHardwareSnapshots = true;
    return Date.now() + 10_000;
  });
  const emit = async (offset, clockMhz, valuePct) => {
    await page.evaluate(({ sampledAtMs, clockMhz, valuePct }) => {
      const base = window.__uiHardwareSnapshot();
      const cpuUtility = valuePct === null ? null : { sampledAtMs, clockMhz, valuePct, maxActiveClockMhz: clockMhz };
      window.__uiEmitHardware({ ...base, sampledAtMs, cpuUtility });
    }, { sampledAtMs: start + offset, clockMhz, valuePct });
    if (valuePct === null) await expect(missing(page)).toBeVisible();
    else await expect(usage(page)).toHaveAttribute("aria-valuenow", String(valuePct));
  };
  const clock = frequency(cpu(page));
  await emit(0, 3266, 43);
  await expect(clock).toHaveText("3266 MHz");
  await emit(1000, null, 44);
  await expect(clock).toHaveText("3266 MHz");
  await emit(2000, 3350, 45);
  await expect(clock).toHaveText("3350 MHz");
  await emit(4500, null, 46);
  await expect(clock).toHaveText("3350 MHz");
  await emit(4501, null, 47);
  await expect(clock).toHaveText("—");

  await emit(5000, 3200, 48);
  await emit(6000, null, 49);
  await expect(clock).toHaveText("3200 MHz");
  await expect(page.getByText("读数停滞", { exact: true })).toBeVisible({ timeout: 6000 });
  await expect(clock).toHaveText("—");

  await emit(10_000, 3100, 50);
  await expect(clock).toHaveText("3100 MHz");
  await emit(11_000, null, null);
  await expect(clock).toHaveText("—");
  await emit(12_000, null, 51);
  await expect(clock).toHaveText("—");
  await emit(13_000, 3380, 52);
  await expect(clock).toHaveText("3380 MHz");
});

test("CPU 和 GPU 数字读数保留高温提示、零值和缺测状态", async ({ page }) => {
  const start = await page.evaluate(() => {
    window.__uiFixture.pauseHardwareSnapshots = true;
    const base = window.__uiHardwareSnapshot();
    window.__uiEmitHardware({ ...base,
      cpuUtility: { ...base.cpuUtility, clockMhz: 2977 },
      fan: { ...base.fan, cpu: { ...base.fan.cpu, tempC: 97, dutyPct: 100 }, gpu1: { ...base.fan.gpu1, dutyPct: 56 } },
      nvidia: { ...base.nvidia, tempC: 84, graphicsClockMhz: 2310 },
    });
    return base.sampledAtMs;
  });
  const gpu = processor(page, "GPU");
  const cpuTemp = cpu(page).getByLabel("CPU 当前温度");
  const gpuTemp = gpu.getByLabel("GPU 当前温度");
  await expect(frequency(cpu(page))).toHaveText("2977 MHz");
  await expect(frequency(gpu, "GPU")).toHaveText("2310 MHz");
  await expect(cpuTemp).toHaveText("97 °C");
  await expect(cpuTemp).toHaveAttribute("data-alert", "true");
  await expect(gpuTemp).toHaveText("84 °C");
  await expect(gpuTemp).not.toHaveAttribute("data-alert");
  await expect(cpu(page).getByLabel("风扇强度", { exact: true })).toHaveText("100 %");
  await expect(gpu.getByLabel("风扇强度", { exact: true })).toHaveText("56 %");

  await page.evaluate(start => {
    const base = window.__uiHardwareSnapshot();
    window.__uiEmitHardware({ ...base, sampledAtMs: start + 1000, cpuUtility: null,
      fan: { ...base.fan, cpu: { ...base.fan.cpu, tempC: null, dutyPct: 0 }, gpu1: { ...base.fan.gpu1, dutyPct: null } },
      nvidia: { ...base.nvidia, tempC: null, graphicsClockMhz: 0 },
    });
  }, start);
  await expect(cpuTemp).toHaveText("—");
  await expect(cpuTemp).not.toHaveAttribute("data-alert");
  await expect(gpuTemp).toHaveText("—");
  await expect(frequency(cpu(page))).toHaveText("—");
  await expect(frequency(gpu, "GPU")).toHaveText("0 MHz");
  await expect(cpu(page).getByLabel("风扇强度", { exact: true })).toHaveText("0 %");
  await expect(gpu.getByLabel("风扇强度", { exact: true })).toHaveText("—");
});

async function expectProcessorCharts(page, part, rows, sideBySide) {
  const panel = processor(page, part);
  const charts = panel.locator(".ccc-overview-charts");
  await expect(charts.getByRole("meter", { name: part + " 利用率", exact: true })).toBeVisible();
  await expect(charts.getByText("最近 5 分钟温度", { exact: true })).toHaveCount(0);
  const temperature = charts.getByRole("img", { name: new RegExp("^" + part + " 最近 5 分钟温度趋势") });
  await expect(temperature).toBeVisible();
  const [readouts, group, arc, plot] = await Promise.all([
    panel.locator(".ccc-overview-metrics").boundingBox(),
    charts.boundingBox(),
    charts.locator(".ccc-overview-utilization").boundingBox(),
    temperature.boundingBox(),
  ]);
  expect(group.y).toBeGreaterThan(readouts.y + readouts.height);
  expect(group.x).toBeCloseTo(readouts.x, 0);
  const metricLayout = await panel.locator(".ccc-processor-metrics").evaluate(grid => {
    const cells = [...grid.children];
    const bounds = grid.getBoundingClientRect();
    const rows = new Set(cells.map(cell => cell.getBoundingClientRect().top)).size;
    const unitsFit = cells.every(cell => {
      const [number, unit] = cell.querySelector("output").children;
      const valueBox = number.getBoundingClientRect(), unitBox = unit.getBoundingClientRect();
      return unitBox.height === 0 || unitBox.top < valueBox.bottom && unitBox.right <= cell.getBoundingClientRect().right + 1;
    });
    const readings = cells.map(cell => {
      const value = cell.querySelector("output").getBoundingClientRect();
      const label = cell.querySelector(".ccc-meter-label").getBoundingClientRect();
      return { x: value.left - bounds.left, width: value.width, readingY: value.top - bounds.top,
        aligned: value.left === label.left && label.bottom <= value.top
          && label.top >= cell.getBoundingClientRect().top - 1 };
    });
    return { rows, unitsFit, readings };
  });
  if (rows != null) expect(metricLayout.rows).toBe(rows);
  expect(metricLayout.unitsFit).toBe(true);
  expect(metricLayout.readings.every(reading => reading.aligned)).toBe(true);
  if (sideBySide) {
    expect(arc.x + arc.width).toBeLessThan(plot.x);
    expect(arc.y).toBeCloseTo(plot.y, 0);
    expect(arc.y + arc.height).toBeCloseTo(plot.y + plot.height, 0);
  } else {
    expect(arc.y + arc.height).toBeLessThan(plot.y);
    expect(arc.x).toBeCloseTo(plot.x, 0);
  }
  return metricLayout;
}

test("深浅宽窄布局中利用率和温度图可读，CPU 读数不溢出", async ({ page }) => {
  for (const theme of ["light", "dark"]) {
    await page.evaluate(theme => document.documentElement.dataset.theme = theme, theme);
    for (const [width, rows] of [[360, 2], [760, 1], [900, null], [1000, null], [1200, 1], [1440, 1], [1570, 1]]) {
      await page.setViewportSize({ width, height: 900 }); await cpu(page).scrollIntoViewIfNeeded();
      await page.evaluate(() => window.__uiEmitHardware(window.__uiHardwareSnapshot()));
      const layout = await cpu(page).evaluate(el => {
        const bounds = el.getBoundingClientRect();
        return { overflow: el.scrollWidth > el.clientWidth + 1, right: bounds.right,
          border: parseFloat(getComputedStyle(el).borderTopWidth), gap: parseFloat(getComputedStyle(el.parentElement).gap) };
      });
      expect(layout.overflow).toBe(false); expect(layout.right).toBeLessThanOrEqual(width);
      expect(layout.border).toBeGreaterThan(0); expect(layout.gap).toBeGreaterThan(0);
      const left = await expectProcessorCharts(page, "CPU", rows, width !== 360);
      const right = await expectProcessorCharts(page, "GPU", rows, width !== 360);
      expect(left.rows).toBe(right.rows);
      for (let index = 0; index < left.readings.length; index++) {
        for (const property of ["x", "width", "readingY"]) {
          expect(left.readings[index][property], `${width}px ${property}`).toBeCloseTo(right.readings[index][property], 0);
        }
      }
      if (width === 360 || width === 1440) await cpu(page).screenshot({ path: `target/ui-check/cpu-utility-${theme}-${width}.png` });
    }
  }
});
