export async function invokeLan(data, command, args) {
  const profile = data.lan;
  if (command === "read_lan_policy") {
    if (data.lanReadFault) throw new Error(data.lanReadFault);
    return structuredClone(profile);
  }
  const request = args.request ?? { expectedRevision: args.expectedRevision, deviceId: args.deviceId };
  if (request.expectedRevision !== profile.revision) throw new Error("网卡预览、驱动或恢复记录已变化");
  const device = profile.frame.devices.find(value => value.identity.instance === request.deviceId);
  if (!device) throw new Error("原网卡已移除");
  let initial = profile.initial.find(item => item.identity.instance === request.deviceId);
  const restore = command === "restore_lan_policy";
  if (restore && (!initial || JSON.stringify(initial.identity) !== JSON.stringify(device.identity))) {
    throw new Error("原驱动已变化，保留恢复记录");
  }
  const entries = Object.entries(restore ? initial.fields : request.values);
  if (entries.some(([field, target]) => typeof target !== "boolean" || typeof device.values[field] !== "boolean")) {
    throw new Error("该网卡未提供所选电源设置");
  }
  const changes = entries.filter(([field, target]) => device.values[field] !== target)
    .map(([field, target]) => ({ field, before: device.values[field], target }));
  if (command === "preview_lan_policy") {
    if (data.lanPreviewFault) throw new Error(data.lanPreviewFault);
    return changes;
  }
  if (profile.blockedReason || data.calibration.workerRunning || data.calibration.recoveryRequired) {
    throw new Error(profile.blockedReason ?? "电池校准正在接管");
  }
  for (const change of changes) {
    if (!restore) {
      if (!initial) { initial = { identity: structuredClone(device.identity), fields: {} }; profile.initial.push(initial); }
      initial.fields[change.field] ??= change.before;
    }
    if (!data.lanFault) device.values[change.field] = change.target;
  }
  if (data.lanFault) {
    const error = data.lanFault; data.lanFault = null; profile.lastError = error; throw new Error(error);
  }
  profile.lastError = null;
  profile.revision = "lan-" + (data.lanRevision = (data.lanRevision ?? 0) + 1);
  return null;
}
