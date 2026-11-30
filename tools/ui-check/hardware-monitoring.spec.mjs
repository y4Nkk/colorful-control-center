import { expect, test } from "@playwright/test";
import { MOCK_IPC } from "./mock-ipc.mjs";
import { openWorkspace } from "./workspace.mjs";

const demands = page => page.evaluate(() => window.__uiFixture.calls
  .filter(call => call.command === "update_hardware_monitoring").map(call => call.args.active));

test("实时采样只在可见的监控页面订阅，监控页之间共享连接", async ({ page }) => {
  await page.addInitScript({ content: MOCK_IPC });
  await page.goto("/");
  await expect.poll(() => demands(page)).toEqual([true]);
  await openWorkspace(page, "性能与散热");
  await expect(page.getByRole("region", { name: "风扇实况与曲线" })).toBeVisible();
  expect(await demands(page)).toEqual([true]);
  await openWorkspace(page, "设置");
  await expect.poll(() => demands(page)).toEqual([true, false]);
  await openWorkspace(page, "概览");
  await expect.poll(() => demands(page)).toEqual([true, false, true]);

  const visibility = hidden => {
    Object.defineProperty(document, "visibilityState", { configurable: true, value: hidden ? "hidden" : "visible" });
    document.dispatchEvent(new Event("visibilitychange"));
  };
  await page.evaluate(visibility, true);
  await expect.poll(() => demands(page)).toEqual([true, false, true, false]);
  await page.evaluate(visibility, false);
  await expect.poll(() => demands(page)).toEqual([true, false, true, false, true]);
  await expect(page.getByLabel("CPU 当前温度")).toHaveText("50 °C");
});

test("唤回托盘窗口时补齐 CPU、GPU 与内存曲线", async ({ page }) => {
  await page.clock.install();
  await page.addInitScript({ content: MOCK_IPC });
  await page.goto("/");
  const lines = page.locator("path.ccc-trend-line, path.ccc-processor-frequency-line");
  const paths = () => lines.evaluateAll(nodes => nodes.map(node => node.getAttribute("d")));
  await expect(lines).toHaveCount(5);
  const before = await paths();
  await page.evaluate(() => window.__uiSetTrayHidden(true));

  await page.clock.fastForward(3_000);
  await page.evaluate(() => {
    const sample = window.__uiHardwareSnapshot();
    sample.fan.cpu.tempC = 68;
    sample.cpuUtility.clockMhz = 2_450;
    sample.nvidia.tempC = 78;
    sample.nvidia.graphicsClockMhz = 1_400;
    window.__uiEmitHardware(sample);
  });
  await page.clock.fastForward(2_000);
  await page.evaluate(() => window.__uiRecordMemory({ totalBytes: 16 * 1024 ** 3, availableBytes: 4 * 1024 ** 3 }));
  await page.clock.fastForward(1_000);
  await page.evaluate(() => window.__uiEmitHardware(window.__uiHardwareSnapshot()));
  expect(await paths()).toEqual(before);

  await page.evaluate(() => window.__uiSetTrayHidden(false));
  await expect(page.locator('path[data-series="CPU"]')).toHaveAttribute("d", /L[\d.]+ 46\.667/);
  await expect(page.locator('path[data-series="GPU"]')).toHaveAttribute("d", /L[\d.]+ 35\.556/);
  await expect(page.locator('path[data-series="内存"]')).toHaveAttribute("d", /L100\.000 25\.000/);
  const frequencies = page.locator(".ccc-processor-frequency-line");
  await expect(frequencies.nth(0)).toHaveAttribute("d", /L[\d.]+ 91\.667/);
  await expect(frequencies.nth(1)).toHaveAttribute("d", /L[\d.]+ 91\.667/);
  expect(await demands(page)).toEqual([true]);
});

test("样本停滞时重新订阅并恢复，恢复后只保留一个监听入口", async ({ page }) => {
  await page.clock.install();
  await page.addInitScript({ content: MOCK_IPC });
  await page.goto("/");
  await expect(page.getByLabel("CPU 当前温度")).toHaveText("50 °C");
  await page.clock.runFor(3100);
  await expect(page.getByText("读数停滞", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "重试", exact: true }).click();
  await expect.poll(() => demands(page)).toEqual([true, false, true]);
  await expect(page.getByText("读数停滞", { exact: true })).toHaveCount(0);
  const ipc = await page.evaluate(() => window.__uiFixture.calls.filter(call =>
    /plugin:event\|(listen|unlisten)/.test(call.command) && call.args.event === "hardware-monitoring"));
  const verbs = ipc.map(call => call.command).slice(-3);
  expect(verbs).toEqual(["plugin:event|listen", "plugin:event|unlisten", "plugin:event|listen"]);
});

test("首次采样未响应时显示重试，恢复后清除连接失败", async ({ page }) => {
  await page.clock.install();
  await page.addInitScript({ content: `${MOCK_IPC}; window.__uiFixture.pauseHardwareSnapshots = true;` });
  await page.goto("/");
  await expect.poll(() => demands(page)).toEqual([true]);
  await page.clock.runFor(3100);
  await expect(page.getByText("监控不可用", { exact: true })).toBeVisible();
  await page.evaluate(() => { window.__uiFixture.pauseHardwareSnapshots = false; });
  await page.getByRole("button", { name: "重试", exact: true }).click();
  await expect(page.getByLabel("CPU 当前温度")).toHaveText("50 °C");
  await expect(page.getByText("监控不可用", { exact: true })).toHaveCount(0);
});
