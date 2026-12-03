import assert from "node:assert/strict";
import { test } from "node:test";
import { allocationRange, lockAllocation, moveAllocation } from "../src/components/performance/power-budget-allocation.ts";

const gpu = { id: "GPU-A", minMw: 70_500, maxMw: 108_500 };
const lock = lockAllocation(65, 90_037, gpu.id);

test("驱动上下界向可行域内取整并保留 GPU 的毫瓦余数", () => {
  const range = allocationRange(lock, gpu, 35, 157);
  assert.deepEqual(range, {
    gpuId: gpu.id, totalMw: 155_037, minCpuW: 47, maxCpuW: 84, minGpuMw: 71_037, maxGpuMw: 108_037,
  });
  assert.deepEqual(moveAllocation(range, "cpu", 46), { pl1W: 47, gpuMw: 108_037 });
  assert.deepEqual(moveAllocation(range, "cpu", 83.9), { pl1W: 83, gpuMw: 72_037 });
  assert.deepEqual(moveAllocation(range, "gpu", 106_999), { pl1W: 49, gpuMw: 106_037 });
  assert.deepEqual(moveAllocation(range, "gpu", 65_000), { pl1W: 84, gpuMw: 71_037 });
  assert.deepEqual(moveAllocation(range, "gpu", 120_000), { pl1W: 47, gpuMw: 108_037 });
});

test("更换 UUID、缺少驱动范围和无可行交集时保留原锁", () => {
  assert.equal(allocationRange(lock, { ...gpu, id: "GPU-B" }, 35, 157), null);
  assert.equal(allocationRange(lock, null, 35, 157), null);
  assert.equal(allocationRange(lock, { ...gpu, minMw: null }, 35, 157), null);
  assert.equal(allocationRange(lock, { ...gpu, maxMw: 0xffffffff }, 35, 157), null);
  assert.equal(allocationRange(lock, { ...gpu, minMw: 70_100, maxMw: 70_500 }, 35, 157), null);
  assert.equal(allocationRange(lock, gpu, 35, 46), null);
  assert.deepEqual(lock, { gpuId: "GPU-A", totalMw: 155_037 });
});

test("短时上限收紧可行域，单一可行点始终保持固定总和", () => {
  const range = allocationRange(lock, gpu, 35, 47.5);
  assert.equal(range.minCpuW, 47);
  assert.equal(range.maxCpuW, 47);
  assert.equal(range.minGpuMw, 108_037);
  assert.equal(range.maxGpuMw, 108_037);
  for (const [side, value] of [["cpu", 159], ["gpu", 65_000]]) {
    assert.deepEqual(moveAllocation(range, side, value), { pl1W: 47, gpuMw: 108_037 });
  }
});

test("两侧往返拖动和边界夹取在所有毫瓦余数下总和不变", () => {
  for (let remainder = 0; remainder < 1000; remainder++) {
    const start = lockAllocation(65, 90_000 + remainder, gpu.id);
    const range = allocationRange(start, gpu, 35, 157);
    for (let pl1W = range.minCpuW; pl1W <= range.maxCpuW; pl1W++) {
      const next = moveAllocation(range, "cpu", pl1W);
      assert.deepEqual(moveAllocation(range, "gpu", next.gpuMw), next);
      assert.equal(next.pl1W * 1000 + next.gpuMw, start.totalMw);
      assert.equal(next.gpuMw % 1000, remainder);
      assert.ok(next.gpuMw >= gpu.minMw && next.gpuMw <= gpu.maxMw);
    }
  }
});

test("无效输入不能创建或移动分配，单毫瓦 GPU 草稿可原样锁定", () => {
  assert.equal(lockAllocation(40.5, 70_500, gpu.id), null);
  assert.equal(lockAllocation(40, 70_500.1, gpu.id), null);
  assert.equal(lockAllocation(40, 70_500, " "), null);
  assert.equal(lockAllocation(Number.MAX_SAFE_INTEGER, 70_500, gpu.id), null);
  const range = allocationRange(lock, gpu, 35, 157);
  assert.equal(moveAllocation(range, "gpu", NaN), null);
  assert.equal(moveAllocation(range, "cpu", Infinity), null);
  for (const gpuMw of [70_500, 70_501, 70_502]) {
    assert.equal(lockAllocation(40, gpuMw, gpu.id).totalMw, 40_000 + gpuMw);
  }
});
