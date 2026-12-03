export function powerBudgetFixture() {
  return {
    gpu: { id: "fixture-gpu-a", name: "隔离独显", requestedMw: null, minMw: 5000, maxMw: 140000, enforcedMw: 140000 },
    gpuIssue: "驱动未提供当前设定值，GPU 上限暂不可调", gpuAccessDenied: false, cpuAccessDenied: false,
    platform: { kind: "measured", watts: 133.5 },
    status: { sessionId: null, active: null, stage: "idle", detail: null, averageW: null, appliedCpu: null, ownsPl1: false, ownsPl2: false },
    nextToken: 0, preview: null, session: null, stopError: null,
  };
}

export function invokePowerBudget(data, command, args) {
  const budget = data.budget, runtime = data.power.runtime, mode = data.performanceOptions.currentMode;
  const cpu = data.power.msrRuntimeAvailable ? { pl1W: runtime.pl1W, pl2W: runtime.pl2W } : null;
  const view = { mode, acOnline: data.battery.power.acOnline, cpu, cpuIssue: cpu ? null : "无法读取即时 CPU 上限",
    cpuAccessDenied: budget.cpuAccessDenied, gpuAccessDenied: budget.gpuAccessDenied,
    gpu: budget.gpu, gpuIssue: budget.gpuIssue, platform: budget.platform, status: budget.status };
  if (command === "read_power_budget") return structuredClone(view);
  if (command === "preview_power_budget") {
    const request = structuredClone(args.request);
    if ((request.cpu && !cpu) || (request.gpuLimitMw !== null && (!budget.gpu || budget.gpuIssue)))
      throw new Error("设备当前不可写");
    const preview = { token: ++budget.nextToken, mode, request, cpuBefore: request.cpu ? cpu : null,
      gpuBeforeMw: request.gpuLimitMw !== null ? budget.gpu.requestedMw : null,
      gpuId: request.gpuLimitMw !== null ? budget.gpu.id : null,
      gpuName: request.gpuLimitMw !== null ? budget.gpu.name : null };
    budget.preview = preview;
    return preview;
  }
  if (command === "start_power_budget") {
    const preview = budget.preview;
    budget.preview = null;
    if (!preview || preview.token !== args.token || mode !== preview.mode || !view.acOnline
      || (preview.cpuBefore && JSON.stringify(cpu) !== JSON.stringify(preview.cpuBefore))
      || (preview.gpuBeforeMw !== null && (budget.gpu?.id !== preview.gpuId || budget.gpu?.requestedMw !== preview.gpuBeforeMw)))
      throw new Error("功耗分配预览已过期，请重新预览");
    const { request, token } = preview;
    if (request.cpu) Object.assign(runtime, request.cpu);
    if (request.gpuLimitMw !== null) budget.gpu.requestedMw = request.gpuLimitMw;
    budget.session = preview;
    budget.status = { sessionId: token, active: request, stage: "running", detail: null, appliedCpu: request.cpu, averageW: null,
      ownsPl1: !!request.cpu, ownsPl2: !!request.cpu };
    return;
  }
  const session = budget.session;
  if (!session || session.token !== args.sessionId) throw new Error("功耗分配会话已变化");
  if (budget.stopError) {
    budget.status.stage = "recovery";
    budget.status.detail = budget.stopError;
    throw new Error(budget.stopError);
  }
  if (session.cpuBefore) Object.assign(runtime, session.cpuBefore);
  if (session.gpuBeforeMw !== null) budget.gpu.requestedMw = session.gpuBeforeMw;
  budget.session = null;
  budget.status = powerBudgetFixture().status;
}
