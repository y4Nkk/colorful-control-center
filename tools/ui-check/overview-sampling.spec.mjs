import { expect, test } from "@playwright/test";
import { MOCK_IPC } from "./mock-ipc.mjs";
import { sampleMemory } from "./monitoring-fixture.mjs";

const GB = 1024 ** 3;

const memory = page => page.getByLabel("内存已用容量");
const storage = page => page.getByRole("region", { name: "本地存储概览", exact: true });
const overviewCalls = page => page.evaluate(() => {
  const calls = window.__uiFixture.calls;
  return {
    memory: window.__uiFixture.memorySamples,
    inventory: calls.filter(({ command }) => command === "read_system_inventory")
      .map(({ args }) => args.refreshVolumeMetadata),
  };
});

function installSamplingFixture() {
  const state = { label: "隔离原卷", failStorage: false };
  window.__samplingFixture = state;
  let visible = true;
  Object.defineProperty(document, "visibilityState", { get: () => visible ? "visible" : "hidden" });
  window.__setOverviewVisibility = value => {
    visible = value;
    document.dispatchEvent(new Event("visibilitychange"));
  };
  const invoke = window.__TAURI_INTERNALS__.invoke;
  window.__TAURI_INTERNALS__.invoke = async (command, args) => {
    const reply = await invoke(command, args);
    if (command === "read_system_inventory") {
      const volumes = state.failStorage ? null : [{ mount: "C:", label: state.label,
        fileSystem: "NTFS", capacity: { totalBytes: 4 * 1024 ** 3, availableBytes: 3 * 1024 ** 3 } }];
      if (state.holdInventory) {
        state.holdInventory = false;
        await new Promise(resolve => { state.resumeInventory = resolve; });
      }
      return { ...reply, volumes };
    }
    return reply;
  };
}

test.beforeEach(async ({ page }) => {
  await page.clock.install();
  await page.addInitScript({ content: `${MOCK_IPC}; (${installSamplingFixture})();` });
  await page.goto("/");
  await expect(memory(page)).toHaveText("8 GB");
  await expect(storage(page)).toContainText("隔离原卷");
});

test("内存沿用五秒采样，固定卷单独刷新，两个读取失败互不覆盖", async ({ page }) => {
  const initial = await overviewCalls(page);
  expect(initial.inventory.at(-1)).toBe(true);
  await page.evaluate(() => {
    window.__uiFixture.memoryCapacity = null;
    window.__samplingFixture.failStorage = true;
  });
  await page.clock.fastForward(5_100);
  await expect(memory(page)).toHaveText("未知");
  await expect(storage(page)).toContainText("隔离原卷");
  expect(await overviewCalls(page)).toEqual({ ...initial, memory: initial.memory + 1 });

  await page.evaluate(() => { delete window.__uiFixture.memoryCapacity; });
  await page.clock.fastForward(25_100);
  await expect(memory(page)).toHaveText("8 GB");
  await expect(storage(page)).toContainText("容量未读取");
  expect((await overviewCalls(page)).inventory).toEqual([...initial.inventory, false]);

  await page.evaluate(() => Object.assign(window.__samplingFixture, { failStorage: false, label: "隔离新卷" }));
  await page.clock.fastForward(30_100);
  await expect(storage(page)).toContainText("隔离新卷");
  await expect(memory(page)).toHaveText("8 GB");
});

test("页面隐藏暂停设备资料读取，恢复时立即刷新卷元数据", async ({ page }) => {
  const initial = await overviewCalls(page);
  await page.evaluate(() => window.__setOverviewVisibility(false));
  await page.clock.runFor(31_000);
  expect((await overviewCalls(page)).inventory).toEqual(initial.inventory);

  await page.evaluate(() => {
    window.__samplingFixture.label = "恢复后卷标";
    window.__setOverviewVisibility(true);
  });
  await expect(storage(page)).toContainText("恢复后卷标");
  expect(await overviewCalls(page)).toEqual({ memory: initial.memory + 1, inventory: [...initial.inventory, true] });
});

test("恢复后等待在途卷读取结束并丢弃上一可见周期的结果", async ({ page }) => {
  const initial = (await overviewCalls(page)).inventory;
  await page.evaluate(() => Object.assign(window.__samplingFixture, { label: "仍在读取的旧卷标", holdInventory: true }));
  await page.clock.fastForward(30_100);
  await expect.poll(async () => (await overviewCalls(page)).inventory).toEqual([...initial, false]);

  await page.evaluate(() => window.__setOverviewVisibility(false));
  await page.clock.runFor(100);
  await page.evaluate(() => {
    window.__samplingFixture.label = "重入后的新卷标";
    window.__setOverviewVisibility(true);
  });
  await page.clock.runFor(100);
  expect((await overviewCalls(page)).inventory).toEqual([...initial, false]);
  await expect(storage(page)).toContainText("隔离原卷");

  await page.evaluate(() => window.__samplingFixture.resumeInventory());
  await expect(storage(page)).toContainText("重入后的新卷标");
  expect((await overviewCalls(page)).inventory).toEqual([...initial, false, true]);
});

test("内存趋势随回读改变，保留采样缺口和五分钟时间范围", async ({ page }) => {
  const ram = page.getByRole("region", { name: "系统内存概览", exact: true });
  const chart = ram.getByRole("img", { name: /最近 5 分钟内存使用率面积图/ });
  const utilization = ram.locator(".ccc-overview-utilization");
  const meter = utilization.getByRole("meter", { name: "当前内存使用率", exact: true });
  const fill = utilization.locator(".ccc-meter-ring-fill");
  const rate = utilization.locator("output");
  const line = chart.locator('path[data-series="内存"]');
  const area = chart.locator(".ccc-trend-area");
  await expect(rate).toHaveText("50 %");
  await expect(meter).toHaveAttribute("aria-valuenow", "50");
  await expect(fill).toHaveAttribute("stroke-dasharray", "50 100");
  await expect(chart.getByText("当前使用率", { exact: true })).toHaveCount(0);
  await expect(ram.getByText(/^(?:5 分钟前|现在)$/)).toHaveCount(0);
  await expect(chart.getByText(/^采样 \d{2}:\d{2}:\d{2}$/)).toHaveCount(0);
  await expect(chart.getByText(/^\d{2}:\d{2}:\d{2}$/)).toHaveCount(0);
  await expect(line).toHaveAttribute("d", "M100.000 50.000");
  await expect(area).toHaveCount(0);
  await expect(ram.getByText("总容量", { exact: true })).toBeVisible();
  await sampleMemory(page, 4 * GB);
  await expect(rate).toHaveText("75 %");
  await expect(fill).toHaveAttribute("stroke-dasharray", "75 100");
  await expect(line).toHaveAttribute("d", /^M[\d.]+ 50\.000 L100\.000 25\.000$/);
  await expect(area).toHaveAttribute("d", / L100\.000 100 L[\d.]+ 100 Z$/);
  await expect(ram.getByLabel("内存已用容量")).toHaveText("12 GB");
  await expect(ram.getByText("4 GB", { exact: true })).toBeVisible();

  await sampleMemory(page, null);
  await expect(rate).toHaveText("—");
  await expect(utilization.getByRole("img", { name: "当前内存使用率：暂无读数", exact: true })).toBeVisible();
  await expect(fill).toHaveCount(0);
  await expect(ram.getByLabel("内存已用容量")).toHaveText("未知");
  await expect(ram.getByLabel("内存频率", { exact: true })).toHaveText("5200 MT/s");
  await expect(line).toHaveAttribute("d", /^M[\d.]+ 50\.000 L[\d.]+ 25\.000$/);

  await sampleMemory(page, 12 * GB);
  await expect(rate).toHaveText("25 %");
  await expect(line).toHaveAttribute("d", /25\.000 M100\.000 75\.000$/);
  await page.clock.fastForward(20_000);
  await expect(line).toHaveAttribute("d", /75\.000 M100\.000 75\.000$/);

  await page.evaluate(gigabyte => { window.__uiFixture.memoryCapacity = { totalBytes: 16 * gigabyte, availableBytes: 16 * gigabyte }; }, GB);
  await page.clock.fastForward(300_001);
  await expect(rate).toHaveText("0 %");
  await expect(meter).toHaveAttribute("aria-valuenow", "0");
  await expect(fill).toHaveCount(0);
  await expect(line).toHaveAttribute("d", "M100.000 100.000");
  await expect(area).toHaveCount(0);
});
