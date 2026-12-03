import { invoke } from "./client";
export interface AirplaneProfile {
  revision: string | null;
  current: { enabled: boolean } | null;
  error: string | null;
}
export const readAirplane = (): Promise<AirplaneProfile> => invoke("read_airplane");
export const applyAirplane = (request: { expectedRevision: string; enabled: boolean }): Promise<void> => invoke("apply_airplane", { request });
