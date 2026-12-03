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

test("内存概览只显示最新样本，缺测与零使用量各自显示", async ({ page }) => {
  const ram = page.getByRole("region", { name: "系统内存概览", exact: true });
  const rate = ram.locator(".ccc-hardware-watermark");
  const meter = ram.getByRole("meter", { name: "当前内存使用率", exact: true });
  await expect(rate).toHaveText("50 %");
  await expect(meter).toHaveAttribute("aria-valuenow", "50");
  await expect(ram.locator(".ccc-trend-chart")).toHaveCount(0);
  await expect(ram.getByText("总容量", { exact: true })).toBeVisible();
  await sampleMemory(page, 4 * GB);
  await expect(rate).toHaveText("75 %");
  await expect(meter).toHaveAttribute("aria-valuenow", "75");
  await expect(ram.getByLabel("内存已用容量")).toHaveText("12 GB");
  await expect(ram.getByText("4 GB", { exact: true })).toBeVisible();

  await sampleMemory(page, null);
  await expect(rate).toHaveText("—");
  await expect(ram.getByRole("img", { name: "当前内存使用率：暂无读数", exact: true })).toBeVisible();
  await expect(ram.getByLabel("内存已用容量")).toHaveText("未知");
  await expect(ram.getByLabel("内存频率", { exact: true })).toHaveText("5200 MT/s");

  await sampleMemory(page, 12 * GB);
  await expect(rate).toHaveText("25 %");
  await sampleMemory(page, 16 * GB);
  await expect(rate).toHaveText("0 %");
  await expect(meter).toHaveAttribute("aria-valuenow", "0");
});
