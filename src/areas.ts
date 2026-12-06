import { parseVlanList } from './catalog';
import type { Area, AreaKind, Device, Port, Project, Vlan } from './types';
import { Building2, Layers, ShieldHalf, type LucideIcon } from 'lucide-react';

/** Approximate size of a device card on the canvas (matches .device-node). */
export const DEVICE_W = 200;
export const DEVICE_H = 66;
const PAD = 28;
const HEADER = 38;

export const AREA_KINDS: Record<AreaKind, { label: string; icon: LucideIcon; color: string }> = {
  vlan: { label: 'VLAN', icon: Layers, color: '#6366f1' },
  zone: { label: 'Zone', icon: ShieldHalf, color: '#f43f5e' },
  site: { label: 'Site', icon: Building2, color: '#94a3b8' },
};

export function areaVlan(project: Project, area: Area): Vlan | undefined {
  return area.vlanId === undefined ? undefined : project.vlans.find((v) => v.id === area.vlanId);
}

export function areaColor(project: Project, area: Area): string {
  return areaVlan(project, area)?.color ?? area.color;
}

const contains = (a: Area, x: number, y: number) =>
  x >= a.position.x && x <= a.position.x + a.size.width && y >= a.position.y && y <= a.position.y + a.size.height;

/** A device belongs to an area when the centre of its card is inside the area. */
export function deviceInArea(d: Device, a: Area) {
  return contains(a, d.position.x + DEVICE_W / 2, d.position.y + DEVICE_H / 2);
}

export function areaMembers(project: Project, area: Area): Device[] {
  return project.devices.filter((d) => deviceInArea(d, area));
}

/** Areas fully inside `outer` (used to drag nested areas along with their parent). */
export function nestedAreas(areas: Area[], outer: Area): Area[] {
  return areas.filter(
    (a) =>
      a.id !== outer.id &&
      contains(outer, a.position.x, a.position.y) &&
      contains(outer, a.position.x + a.size.width, a.position.y + a.size.height),
  );
}

/** Areas containing the device, outermost first. */
export function areasForDevice(project: Project, d: Device): Area[] {
  return project.areas
    .filter((a) => deviceInArea(d, a))
    .sort((a, b) => b.size.width * b.size.height - a.size.width * a.size.height);
}

/** Bounding rectangle around a set of devices, with room for the area header. */
export function boundsFor(devices: Device[]): Pick<Area, 'position' | 'size'> | null {
  if (!devices.length) return null;
  const xs = devices.map((d) => d.position.x);
  const ys = devices.map((d) => d.position.y);
  const x = Math.min(...xs) - PAD;
  const y = Math.min(...ys) - PAD - HEADER;
  return {
    position: { x, y },
    size: { width: Math.max(...xs) + DEVICE_W + PAD - x, height: Math.max(...ys) + DEVICE_H + PAD - y },
  };
}

// ---- IPv4 helpers ----------------------------------------------------------

export function ipToInt(ip: string): number | null {
  const parts = ip.trim().split('.');
  if (parts.length !== 4) return null;
  let n = 0;
  for (const p of parts) {
    const v = Number(p);
    if (!/^\d{1,3}$/.test(p) || v > 255) return null;
    n = n * 256 + v;
  }
  return n;
}

export function parseCidr(cidr: string | undefined): { base: number; bits: number } | null {
  if (!cidr) return null;
  const [ip, b] = cidr.trim().split('/');
  const base = ipToInt(ip);
  const bits = b === undefined ? 32 : Number(b);
  if (base === null || !Number.isInteger(bits) || bits < 0 || bits > 32) return null;
  return { base, bits };
}

export function ipInSubnet(ip: string, cidr: string | undefined): boolean | null {
  const c = parseCidr(cidr);
  const n = ipToInt(ip);
  if (!c || n === null) return null;
  if (c.bits === 0) return true;
  const shift = 32 - c.bits;
  return Math.floor(n / 2 ** shift) === Math.floor(c.base / 2 ** shift);
}

export function subnetSize(cidr: string | undefined): number | null {
  const c = parseCidr(cidr);
  if (!c) return null;
  return c.bits >= 31 ? 2 ** (32 - c.bits) : 2 ** (32 - c.bits) - 2;
}

/** VLAN whose subnet contains the IP. */
export function vlanForIp(vlans: Vlan[], ip: string): Vlan | undefined {
  return vlans.find((v) => ipInSubnet(ip, v.subnet) === true);
}

// ---- Port VLAN sync ----------------------------------------------------------

export interface PortChange {
  switchId: string;
  switchName: string;
  portId: string;
  portName: string;
  memberName: string;
  /** Human-readable before → after */
  from: string;
  to: string;
  patch: Partial<Port>;
}

export interface VlanSyncPlan {
  vlan: Vlan;
  changes: PortChange[];
  /** Switch ports already carrying the VLAN */
  inSync: { switchName: string; portName: string; memberName: string }[];
  /** Member devices that could not be synced, with the reason */
  skipped: { name: string; reason: string }[];
}

/** Devices whose ports are configured as the network side of a link. */
const SWITCHING: Device['kind'][] = ['switch'];

/**
 * Work out which switch ports need to change so every device in a VLAN area
 * is attached to that VLAN: access ports get the VLAN, trunks get it added
 * to their allowed list. Switches inside the area are left alone (their
 * uplinks usually carry many VLANs).
 */
export function planVlanSync(project: Project, area: Area): VlanSyncPlan | null {
  const vlan = areaVlan(project, area);
  if (!vlan) return null;
  const devs = new Map(project.devices.map((d) => [d.id, d]));
  const plan: VlanSyncPlan = { vlan, changes: [], inSync: [], skipped: [] };

  for (const member of areaMembers(project, area)) {
    if (SWITCHING.includes(member.kind)) continue;
    let attached = 0;
    const others: string[] = [];
    let wireless = false;
    for (const l of project.links) {
      const mine = l.source === member.id ? 'source' : l.target === member.id ? 'target' : null;
      if (!mine) continue;
      if (l.type === 'wireless') wireless = true;
      if (l.type === 'wireless' || l.type === 'vpn') continue;
      const sw = devs.get(mine === 'source' ? l.target : l.source);
      const portId = mine === 'source' ? l.targetPort : l.sourcePort;
      if (!sw) continue;
      if (!SWITCHING.includes(sw.kind)) {
        others.push(sw.name);
        continue;
      }
      attached++;
      const port = sw.ports.find((p) => p.id === portId);
      if (!port) {
        plan.skipped.push({ name: member.name, reason: `link to ${sw.name} has no port assigned` });
        continue;
      }
      const ref = { switchId: sw.id, switchName: sw.name, portId: port.id, portName: port.name, memberName: member.name };
      if (port.mode === 'routed') {
        plan.skipped.push({ name: member.name, reason: `${sw.name} ${port.name} is a routed port` });
      } else if (port.mode === 'trunk') {
        const allowed = parseVlanList(port.allowed);
        if (allowed === null || allowed.has(vlan.id) || port.vlan === vlan.id) plan.inSync.push(ref);
        else
          plan.changes.push({
            ...ref,
            from: `trunk ${port.allowed || '—'}`,
            to: `trunk ${port.allowed ? `${port.allowed},${vlan.id}` : vlan.id}`,
            patch: { allowed: port.allowed ? `${port.allowed},${vlan.id}` : String(vlan.id) },
          });
      } else if (port.vlan === vlan.id) {
        plan.inSync.push(ref);
      } else {
        plan.changes.push({ ...ref, from: `VLAN ${port.vlan}`, to: `VLAN ${vlan.id}`, patch: { vlan: vlan.id } });
      }
    }
    if (!attached)
      plan.skipped.push({
        name: member.name,
        reason: others.length
          ? `connects through ${others.join(', ')}, not a switch`
          : wireless
            ? 'wireless client (VLAN comes from the SSID)'
            : 'not cabled to a switch',
      });
  }
  return plan;
}
