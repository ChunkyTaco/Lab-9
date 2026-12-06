import { areasForDevice, areaVlan, ipToInt, parseCidr, vlanForIp } from './areas';
import { farEnd } from './cabling';
import type { Device, Project, Vlan } from './types';

export const intToIp = (n: number) => [24, 16, 8, 0].map((s) => Math.floor(n / 2 ** s) % 256).join('.');

export interface SubnetRange {
  network: number;
  broadcast: number;
  /** First and last usable host addresses */
  first: number;
  last: number;
  bits: number;
}

export function subnetRange(cidr: string | undefined): SubnetRange | null {
  const c = parseCidr(cidr);
  if (!c) return null;
  const size = 2 ** (32 - c.bits);
  const network = Math.floor(c.base / size) * size;
  const broadcast = network + size - 1;
  if (c.bits >= 31) return { network, broadcast, first: network, last: broadcast, bits: c.bits };
  return { network, broadcast, first: network + 1, last: broadcast - 1, bits: c.bits };
}

/** Parse a DHCP pool "a.b.c.d-e.f.g.h" (or "a.b.c.d-h" shorthand for the last octet). */
export function parseRange(text: string | undefined): { start: number; end: number } | null {
  if (!text) return null;
  const [a, b] = text.split('-').map((x) => x.trim());
  const start = ipToInt(a ?? '');
  if (start === null || !b) return null;
  let end = ipToInt(b);
  if (end === null && /^\d{1,3}$/.test(b) && Number(b) < 256) end = start - (start % 256) + Number(b);
  if (end === null || end < start) return null;
  return { start, end };
}

export type CellKind = 'network' | 'broadcast' | 'gateway' | 'device' | 'duplicate' | 'dhcp' | 'free';

export interface SubnetPlan {
  vlan: Vlan;
  range: SubnetRange;
  /** Devices by address (more than one = duplicate) */
  byIp: Map<number, Device[]>;
  gateway: number | null;
  dhcp: { start: number; end: number } | null;
  hosts: number;
  used: number;
  dhcpSize: number;
  free: number;
  nextFree: string | null;
}

/** Everything assigned inside a VLAN's subnet. */
export function planSubnet(project: Project, vlan: Vlan): SubnetPlan | null {
  const range = subnetRange(vlan.subnet);
  if (!range) return null;
  const byIp = new Map<number, Device[]>();
  for (const d of project.devices) {
    const n = d.ip ? ipToInt(d.ip) : null;
    if (n === null || n < range.network || n > range.broadcast) continue;
    byIp.set(n, [...(byIp.get(n) ?? []), d]);
  }
  const gw = vlan.gateway ? ipToInt(vlan.gateway) : null;
  const dhcp = parseRange(vlan.dhcp);
  const inPool = (n: number) => !!dhcp && n >= dhcp.start && n <= dhcp.end;
  const hosts = range.last - range.first + 1;
  let used = 0;
  let dhcpSize = 0;
  let nextFree: number | null = null;
  for (let n = range.first; n <= range.last; n++) {
    const taken = byIp.has(n) || n === gw;
    if (taken) used++;
    else if (inPool(n)) dhcpSize++;
    else if (nextFree === null) nextFree = n;
  }
  return {
    vlan,
    range,
    byIp,
    gateway: gw,
    dhcp,
    hosts,
    used,
    dhcpSize,
    free: hosts - used - dhcpSize,
    nextFree: nextFree === null ? null : intToIp(nextFree),
  };
}

export function cellKind(plan: SubnetPlan, n: number): CellKind {
  const { range } = plan;
  if (range.bits < 31 && n === range.network) return 'network';
  if (range.bits < 31 && n === range.broadcast) return 'broadcast';
  const devs = plan.byIp.get(n);
  if (devs && (devs.length > 1 || n === plan.gateway)) return n === plan.gateway && devs.length === 1 ? 'gateway' : 'duplicate';
  if (n === plan.gateway) return 'gateway';
  if (devs) return 'device';
  if (plan.dhcp && n >= plan.dhcp.start && n <= plan.dhcp.end) return 'dhcp';
  return 'free';
}

/** IP addresses used by more than one device. */
export function duplicateIps(project: Project): Map<string, Device[]> {
  const m = new Map<string, Device[]>();
  for (const d of project.devices) {
    const ip = d.ip?.trim();
    if (!ip || ipToInt(ip) === null) continue;
    m.set(ip, [...(m.get(ip) ?? []), d]);
  }
  for (const [ip, ds] of m) if (ds.length < 2) m.delete(ip);
  return m;
}

/** Next unused, non-DHCP address in the VLAN's subnet. */
export function nextFreeIp(project: Project, vlanId: number): string | null {
  const v = project.vlans.find((x) => x.id === vlanId);
  return v ? (planSubnet(project, v)?.nextFree ?? null) : null;
}

/** RFC 1918 private ranges */
export const isPrivate = (n: number) =>
  Math.floor(n / 2 ** 24) === 10 || Math.floor(n / 2 ** 20) === (172 * 16 + 1) || Math.floor(n / 2 ** 16) === 192 * 256 + 168;

export interface IpIssue {
  kind: 'duplicate' | 'unplanned' | 'invalid' | 'network' | 'dhcp';
  ip: string;
  devices: Device[];
  text: string;
}

/** Addressing problems across the whole project. */
export function ipIssues(project: Project): IpIssue[] {
  const out: IpIssue[] = [];
  for (const [ip, ds] of duplicateIps(project)) out.push({ kind: 'duplicate', ip, devices: ds, text: `${ip} is used by ${ds.map((d) => d.name).join(', ')}` });
  const planned = project.vlans.filter((v) => v.subnet);
  for (const d of project.devices) {
    const ip = d.ip?.trim();
    if (!ip) continue;
    const n = ipToInt(ip);
    if (n === null) {
      out.push({ kind: 'invalid', ip, devices: [d], text: `${d.name} has "${ip}", which is not an IPv4 address` });
      continue;
    }
    if (d.kind === 'cloud') continue; // public / provider addresses
    const v = vlanForIp(planned, ip);
    if (!v) {
      if (!isPrivate(n)) continue; // public addresses (ISP hand-offs) are not planned here
      out.push({ kind: 'unplanned', ip, devices: [d], text: `${d.name} (${ip}) is not in any VLAN subnet` });
      continue;
    }
    const r = subnetRange(v.subnet)!;
    if (r.bits < 31 && (n === r.network || n === r.broadcast))
      out.push({ kind: 'network', ip, devices: [d], text: `${d.name} uses the ${n === r.network ? 'network' : 'broadcast'} address of ${v.subnet}` });
    const pool = parseRange(v.dhcp);
    if (pool && n >= pool.start && n <= pool.end)
      out.push({ kind: 'dhcp', ip, devices: [d], text: `${d.name} (${ip}) is a static address inside the VLAN ${v.id} DHCP pool` });
  }
  return out;
}

/** The VLAN a device most likely belongs on: its area's VLAN, else the access VLAN of the switch port it is cabled to. */
export function suggestedVlan(project: Project, d: Device): Vlan | undefined {
  for (const a of areasForDevice(project, d)) {
    const v = areaVlan(project, a);
    if (v?.subnet) return v;
  }
  for (const p of d.ports) {
    const far = farEnd(project, d.id, p.id);
    if (far?.device.kind === 'switch' && far.port && far.port.mode === 'access') {
      const v = project.vlans.find((x) => x.id === far.port!.vlan);
      if (v?.subnet) return v;
    }
  }
  return undefined;
}
