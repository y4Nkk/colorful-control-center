import { useCallback, useEffect, useRef, useState } from "react";
import { readPeripheralBatteries, type PeripheralBatteryDevice, type PeripheralBatterySnapshot } from "../api/client";
import { Button } from "../components/Button";
import { GroupCard } from "../components/GroupCard";
import { Icon } from "../components/Icon";
import { Loading } from "../components/Loading";
import { BatteryArtwork } from "../components/control/BatteryArtwork";

const CONNECTION_LABELS = { bluetooth: "蓝牙", receiver: "2.4G 接收器", usb: "USB" } as const;
const REFRESH_INTERVAL_MS = 60_000;

function usePeripheralBatteries(active: boolean) {
  const [snapshot, setSnapshot] = useState<PeripheralBatterySnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const reading = useRef(false);
  const refresh = useCallback(async () => {
    if (reading.current) return;
    reading.current = true;
    setBusy(true);
    setError(null);
    try {
      setSnapshot(await readPeripheralBatteries());
    } catch (reason) {
      setSnapshot(null);
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      reading.current = false;
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    if (!active) return;
    const refreshVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    refreshVisible();
    const timer = window.setInterval(refreshVisible, REFRESH_INTERVAL_MS);
    document.addEventListener("visibilitychange", refreshVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refreshVisible);
    };
  }, [active, refresh]);

  return { snapshot, error, busy, refresh };
}

function PeripheralRow({ device }: { device: PeripheralBatteryDevice }) {
  const { battery } = device;
  const measured = battery.status === "measured";
  const percent = measured ? battery.percent : null;
  const charging = measured && battery.charging === true;
  const low = percent !== null && percent <= 20;
  const state = charging ? "charging" : low ? "low" : measured ? undefined : "unavailable";

  return <li className="ccc-peripheral-row">
    <div className="ccc-peripheral-device">
      <Icon name={device.connection === "bluetooth" ? "bluetooth" : "usb"} />
      <div className="ccc-peripheral-name">
        <strong>{device.name}</strong>
        <span className="ccc-control-caption">{CONNECTION_LABELS[device.connection]}</span>
      </div>
    </div>
    <div className="ccc-peripheral-reading" data-battery-state={state}>
      <BatteryArtwork percent={percent} charging={charging} />
      {measured ? <div className="ccc-peripheral-readout">
        <span className="ccc-peripheral-percent ccc-mono" role="meter" aria-label={`${device.name}电量`}
          aria-valuemin={0} aria-valuemax={100} aria-valuenow={battery.percent} aria-valuetext={`${battery.percent}%`}>
          <span aria-hidden="true">{battery.percent}%</span>
        </span>
        {charging || low ? <span className="ccc-control-caption">{charging ? "充电中" : "电量偏低"}</span> : null}
      </div> : <p className="ccc-control-caption ccc-peripheral-unavailable">{battery.reason}</p>}
    </div>
  </li>;
}

export function PeripheralsWorkspace({ active }: { active: boolean }) {
  const { snapshot, error, busy, refresh } = usePeripheralBatteries(active);
  return <div className="ccc-control">
    <GroupCard title="已连接外设" icon="battery" actions={<Button variant="secondary" size="compact"
      icon="refresh" busy={busy} onClick={() => void refresh()}>刷新</Button>}>
      {error !== null ? <p className="ccc-control-error" role="alert">无法读取外设电量（{error}）</p> : null}
      {snapshot === null && error === null ? <Loading label="正在读取外设电量…" /> : null}
      {snapshot?.warnings.map(warning => <p key={warning} className="ccc-control-error" role="status">{warning}</p>)}
      {snapshot && (snapshot.devices.length > 0 ? <ul className="ccc-peripheral-list" aria-label="外设列表">
        {snapshot.devices.map(device => <PeripheralRow key={device.id} device={device} />)}
      </ul> : snapshot.warnings.length === 0 && <p className="ccc-control-caption">连接无线鼠标、键盘或耳机后，支持的设备会显示在这里。</p>)}
    </GroupCard>
  </div>;
}
