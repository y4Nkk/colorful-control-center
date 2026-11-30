export function captureProfileLan(data) {
  const devices = data.lan.frame.devices.flatMap(device => {
    const values = Object.fromEntries(Object.entries(device.values).filter(([, value]) => typeof value === "boolean"));
    return Object.keys(values).length ? [{ identity: device.identity, name: device.name, values }] : [];
  });
  return devices.length ? structuredClone({ devices }) : null;
}

export function reviewProfileLan(data, target) {
  if (!target) return;
  for (const device of target.devices) {
    const current = data.lan.frame.devices.find(value => value.identity.instance === device.identity.instance);
    if (!current || JSON.stringify(current.identity) !== JSON.stringify(device.identity)) throw new Error("网卡档案驱动身份已变化");
    if (Object.entries(device.values).some(([field, value]) => typeof value !== "boolean" || typeof current.values[field] !== "boolean")) {
      throw new Error("网卡档案的设置不再可用");
    }
  }
}
