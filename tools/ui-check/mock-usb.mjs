export function invokeUsb(data, command, args) {
  const state = data.usb;
  const activeId = data.windowsPlans?.activeId ?? "22222222-2222-2222-2222-222222222222";
  const active = state.plans.find(plan => plan.id === activeId);
  const activeValues = active ? { ac: active.ac, dc: active.dc } : { ac: null, dc: null };
  const planName = data.windowsPlans?.plans.find(plan => plan.id === activeId)?.name ?? "隔离当前计划";
  const blocked = data.calibration.workerRunning || data.calibration.recoveryRequired ? "电池校准期间不能修改系统电源计划" : null;
  const acBlockedReason = blocked ?? state.acBlockedReason ?? (activeValues.ac === null ? "Windows 未报告可恢复的当前设置" : null);
  const dcBlockedReason = blocked ?? state.dcBlockedReason ?? (activeValues.dc === null ? "Windows 未报告可恢复的当前设置" : null);
  const restoreBlockedReason = blocked ?? state.restoreBlockedReason;
  const revision = JSON.stringify([state.revision, activeId, activeValues, state.initial]);
  if (command === "read_usb_policy") {
    if (data.usbReadFault) throw new Error(data.usbReadFault);
    return structuredClone({ revision, planName, activeValues, acBlockedReason, dcBlockedReason, restoreBlockedReason,
      initial: state.initial });
  }
  const expected = args.request?.expectedRevision ?? args.expectedRevision;
  if (expected !== revision) throw new Error("电源计划、休眠设置或恢复记录已变化，请重新读取后调整");
  if (command === "restore_usb_policy") {
    if (restoreBlockedReason) throw new Error(restoreBlockedReason);
    for (const initial of state.initial) {
      const plan = state.plans.find(plan => plan.id === initial.id);
      if (!plan) throw new Error("初始快照对应的计划已删除");
      for (const field of ["ac", "dc"]) if (initial.values[field] !== null) plan[field] = initial.values[field];
    }
    state.initial = [];
    return null;
  }
  const target = args.request.values;
  const fields = ["ac", "dc"].filter(field => target[field] !== null && target[field] !== activeValues[field]);
  const issue = fields.includes("ac") && acBlockedReason || fields.includes("dc") && dcBlockedReason;
  if (issue) throw new Error(issue);
  for (const field of fields) {
    let initial = state.initial.find(value => value.id === active.id);
    if (!initial) { initial = { id: active.id, name: planName, values: { ac: null, dc: null } }; state.initial.push(initial); }
    initial.values[field] ??= active[field];
    if (!data.usbFault) active[field] = target[field];
  }
  if (data.usbFault) { const error = data.usbFault; data.usbFault = null; throw new Error(error); }
  return null;
}
