import { SOURCE_DEFAULTS, deviceWatts, isPowerSource } from './catalog';
import type { Device, Project, Rack } from './types';

export const outletCount = (d: Device) => d.outlets ?? SOURCE_DEFAULTS[d.kind]?.outlets ?? 0;
export const capacityOf = (d: Device) => d.capacityW ?? SOURCE_DEFAULTS[d.kind]?.capacityW ?? 0;

export const fmtW = (w: number) => (w >= 1000 ? `${Number((w / 1000).toFixed(w >= 10000 ? 1 : 2))} kW` : `${Math.round(w)} W`);

export interface OutletUse {
  outlet: number;
  device: Device;
  /** Watts this outlet carries in normal operation (load split across the device's feeds) */
  watts: number;
}

export interface SourceLoad {
  source: Device;
  outlets: number;
  capacity: number;
  /** Outlet number → what is plugged in (normally one device) */
  byOutlet: Map<number, OutletUse[]>;
  /** Normal load with dual-fed devices sharing their draw across feeds */
  load: number;
  /** Load if every dual-fed device's other feed fails and it all lands here */
  failover: number;
  /** Feeds pointing at outlets this source does not have */
  invalid: OutletUse[];
}

/** Total draw of a device, including whatever a PDU or UPS supplies downstream. */
export function deviceDraw(project: Project, d: Device, seen = new Set<string>()): number {
  const own = deviceWatts(d);
  if (!isPowerSource(d) || seen.has(d.id)) return own;
  seen.add(d.id);
  return own + sourceLoad(project, d, seen).load;
}

export function sourceLoad(project: Project, source: Device, seen = new Set<string>([source.id])): SourceLoad {
  const outlets = outletCount(source);
  const byOutlet = new Map<number, OutletUse[]>();
  const invalid: OutletUse[] = [];
  let load = 0;
  let failover = 0;
  for (const d of project.devices) {
    const feeds = d.feeds ?? [];
    const mine = feeds.filter((f) => f.sourceId === source.id);
    if (!mine.length) continue;
    const draw = seen.has(d.id) ? deviceWatts(d) : deviceDraw(project, d, new Set(seen));
    const share = draw / feeds.length;
    for (const f of mine) {
      const use = { outlet: f.outlet, device: d, watts: share };
      if (f.outlet < 1 || f.outlet > outlets) invalid.push(use);
      else byOutlet.set(f.outlet, [...(byOutlet.get(f.outlet) ?? []), use]);
      load += share;
    }
    failover += draw;
  }
  return { source, outlets, capacity: capacityOf(source), byOutlet, load, failover, invalid };
}

export const powerSources = (project: Project) => project.devices.filter(isPowerSource);

/** First outlet on a source with nothing plugged in. */
export function freeOutlet(project: Project, source: Device): number | null {
  const { byOutlet, outlets } = sourceLoad(project, source);
  for (let i = 1; i <= outlets; i++) if (!byOutlet.has(i)) return i;
  return null;
}

export interface RackPower {
  /** Sum of every device's own draw in the rack (PDUs and UPSes only add their own overhead) */
  draw: number;
  budget?: number;
  unfed: Device[];
  sources: Device[];
}

export function rackPower(project: Project, rack: Rack): RackPower {
  const devices = project.devices.filter((d) => d.rack?.rackId === rack.id);
  const draw = devices.reduce((s, d) => s + deviceWatts(d), 0);
  const unfed = devices.filter((d) => !isPowerSource(d) && deviceWatts(d) > 0 && !(d.feeds ?? []).length);
  return { draw, budget: rack.powerBudgetW, unfed, sources: devices.filter(isPowerSource) };
}

export const loadLevel = (load: number, cap: number) => (!cap ? 'ok' : load > cap ? 'over' : load > cap * 0.8 ? 'high' : 'ok');
