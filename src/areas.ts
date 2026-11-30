import type { Area, AreaKind, Device, Project, Vlan } from './types';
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

function ipToInt(ip: string): number | null {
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
