export function installHardwareMonitoring(data, emit, snapshot) {
  const windowMs = 300_000;
  const memoryIntervalMs = 5_000;
  let active = false, inTray = false, memoryTimer;
  let hardware = [], memory = [];

  function append(samples, sample, limit) {
    const timestamp = sample.sampledAtMs;
    const previous = samples.at(-1)?.sampledAtMs;
    const kept = previous !== undefined && previous > timestamp ? [] : samples.filter(value =>
      value.sampledAtMs < timestamp && value.sampledAtMs >= timestamp - windowMs);
    return [...kept, sample].slice(-limit);
  }

  function recordMemory(capacity, sampledAtMs) {
    data.memorySamples = (data.memorySamples ?? 0) + 1;
    const sample = { sampledAtMs, capacity };
    memory = append(memory, sample, 61);
    return { kind: "memory", sample, oldestSampledAtMs: memory[0].sampledAtMs };
  }

  function readCapacity() {
    return data.memoryCapacity === undefined
      ? { totalBytes: 16 * 1024 ** 3, availableBytes: 8 * 1024 ** 3 }
      : data.memoryCapacity;
  }

  function sync() {
    clearInterval(memoryTimer);
    if (!active || inTray) return;
    if (!data.pauseHardwareSnapshots) hardware = append(hardware, snapshot(), 301);
    const now = Date.now();
    if (!memory.length || now - memory.at(-1).sampledAtMs >= memoryIntervalMs) recordMemory(readCapacity(), now);
    emit("hardware-monitoring", { kind: "history", hardware, memory });
    memoryTimer = setInterval(() => window.__uiRecordMemory(readCapacity()), memoryIntervalMs);
  }

  window.__uiEmitHardware = sample => {
    hardware = append(hardware, sample, 301);
    if (active && !inTray) emit("hardware-monitoring", { kind: "hardware", sample, oldestSampledAtMs: hardware[0].sampledAtMs });
  };
  window.__uiRecordMemory = (capacity, sampledAtMs = Date.now()) => {
    const update = recordMemory(capacity, sampledAtMs);
    if (active && !inTray) emit("hardware-monitoring", update);
  };
  window.__uiSetTrayHidden = hidden => { inTray = hidden; sync(); };
  return value => { active = value; sync(); };
}

export async function sampleMemory(page, availableBytes) {
  await page.evaluate(({ availableBytes, totalBytes }) => {
    window.__uiFixture.memoryCapacity = availableBytes === null ? null : { totalBytes, availableBytes };
  }, { availableBytes, totalBytes: 16 * 1024 ** 3 });
  await page.clock.fastForward(5_100);
}
