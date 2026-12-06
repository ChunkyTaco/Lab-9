import { isPassThrough } from './catalog';
import type { Device, Link, Port, Project } from './types';

/** One stop on a cable path: a device and the port the cable uses on it. */
export interface Hop {
  device: Device;
  port?: Port;
  /** The link that arrives at this hop (undefined for the first hop) */
  via?: Link;
}

/** How many cables each port carries (ports on both ends of every link). */
export function portUsage(links: Link[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const l of links) {
    if (l.sourcePort) m.set(l.sourcePort, (m.get(l.sourcePort) ?? 0) + 1);
    if (l.targetPort) m.set(l.targetPort, (m.get(l.targetPort) ?? 0) + 1);
  }
  return m;
}

/** Patch panel and jack ports take one cable on each side; every other port takes one. */
export const portCapacity = (d: Device) => (isPassThrough(d) ? 2 : 1);

export function isPortFull(d: Device, portId: string, usage: Map<string, number>) {
  return (usage.get(portId) ?? 0) >= portCapacity(d);
}

export function linksOnPort(links: Link[], deviceId: string, portId: string): Link[] {
  return links.filter((l) => (l.source === deviceId && l.sourcePort === portId) || (l.target === deviceId && l.targetPort === portId));
}

/** The device and port at the other end of a link, seen from `deviceId`. */
export function otherEnd(project: Project, link: Link, deviceId: string): { device?: Device; port?: Port } {
  const fromSource = link.source === deviceId;
  const device = project.devices.find((d) => d.id === (fromSource ? link.target : link.source));
  const portId = fromSource ? link.targetPort : link.sourcePort;
  return { device, port: device?.ports.find((p) => p.id === portId) };
}

/** Follow a cable away from (deviceId, portId) along `link`, passing through patch panels and jacks. */
function walk(project: Project, deviceId: string, link: Link, seen: Set<string>): Hop[] {
  const hops: Hop[] = [];
  let cur = deviceId;
  let next: Link | undefined = link;
  while (next && !seen.has(next.id)) {
    seen.add(next.id);
    const { device, port } = otherEnd(project, next, cur);
    if (!device) break;
    hops.push({ device, port, via: next });
    if (!isPassThrough(device) || !port) break;
    // Continue out of the other side of the patch port
    next = linksOnPort(project.links, device.id, port.id).find((l) => !seen.has(l.id));
    cur = device.id;
  }
  return hops;
}

/**
 * The full cable path through a port, end to end. For a switch port this runs
 * switch → patch panel → wall jack → endpoint; for a patch port it extends both ways.
 */
export function tracePath(project: Project, deviceId: string, portId: string): Hop[] {
  const device = project.devices.find((d) => d.id === deviceId);
  const port = device?.ports.find((p) => p.id === portId);
  if (!device || !port) return [];
  const links = linksOnPort(project.links, deviceId, portId);
  const seen = new Set<string>();
  const start: Hop = { device, port };
  if (!links.length) return [start];
  const forward = walk(project, deviceId, links[0], seen);
  if (!isPassThrough(device) || links.length < 2) return [start, ...forward];
  // Patch port: walk the other side too, then join the two halves through this port
  const back = walk(project, deviceId, links[1], seen);
  const reversed: Hop[] = [];
  for (let i = back.length - 1; i >= 0; i--) {
    reversed.push({ device: back[i].device, port: back[i].port, via: i === back.length - 1 ? undefined : back[i + 1].via });
  }
  return [...reversed, { ...start, via: back[0]?.via }, ...forward];
}

/** The device and port a cable finally reaches, skipping patch panels and jacks. */
export function farEnd(project: Project, deviceId: string, portId: string): Hop | undefined {
  const path = tracePath(project, deviceId, portId);
  const last = path[path.length - 1];
  return path.length > 1 && last.device.id !== deviceId ? last : undefined;
}

/** Patch panels / jacks a path passes through. */
export const passThroughHops = (path: Hop[]) => path.slice(1, -1).filter((h) => isPassThrough(h.device));

export const hopLabel = (h: Hop) => `${h.device.name}${h.port ? ` ${h.port.name}` : ''}`;

/** A port takes its description from its cable path unless someone typed their own. */
export const isAutoDescription = (p: Port) => p.autoDescription === true || (!p.description && p.autoDescription !== false);

/** The description a port gets from its cable path: the far end, plus the patch point it runs through. */
export function autoDescriptionFor(project: Project, deviceId: string, portId: string): string {
  const path = tracePath(project, deviceId, portId);
  if (path.length < 2) return '';
  const device = project.devices.find((d) => d.id === deviceId)!;
  if (isPassThrough(device)) {
    // Patch ports describe both ends of the run
    const ends = [path[0], path[path.length - 1]].filter((h) => h.device.id !== deviceId);
    return ends.map(hopLabel).join(' ↔ ');
  }
  const far = path[path.length - 1];
  const via = passThroughHops(path).find((h) => h.device.kind === 'jack') ?? passThroughHops(path)[0];
  if (isPassThrough(far.device)) return `→ ${hopLabel(far)}`; // run ends at a patch point with nothing plugged in
  return via ? `${hopLabel(far)} (via ${hopLabel(via)})` : hopLabel(far);
}

/** Refresh every auto description in the project. Returns the same project when nothing changed. */
export function syncAutoDescriptions(project: Project): Project {
  let changed = false;
  const devices = project.devices.map((d) => {
    let dChanged = false;
    const ports = d.ports.map((p) => {
      if (!isAutoDescription(p)) return p;
      const description = autoDescriptionFor(project, d.id, p.id);
      const next = description ? { ...p, description, autoDescription: true } : { ...p, description: '', autoDescription: undefined };
      if (next.description === (p.description ?? '') && next.autoDescription === p.autoDescription) return p;
      dChanged = true;
      return next;
    });
    if (!dChanged) return d;
    changed = true;
    return { ...d, ports };
  });
  return changed ? { ...project, devices } : project;
}
