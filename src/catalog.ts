import {
  BatteryCharging,
  Camera,
  Cloud,
  Database,
  EthernetPort,
  Monitor,
  Phone,
  Router,
  Server,
  ShieldCheck,
  Split,
  Network,
  PlugZap,
  RectangleHorizontal,
  Wifi,
  type LucideIcon,
} from 'lucide-react';
import type { Device, DeviceKind, LinkType, Port, PortKind } from './types';

export interface KindMeta {
  label: string;
  icon: LucideIcon;
  /** Two-stop gradient used for the device's icon tile */
  colors: [string, string];
  heightU: number;
  rackable: boolean;
  model: string;
  ports: () => Port[];
  group: 'Edge' | 'Core' | 'Compute' | 'Endpoints' | 'Infrastructure';
}

let seq = 0;
export const uid = (prefix = 'id') =>
  `${prefix}-${Date.now().toString(36)}-${(seq++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export function makePorts(
  count: number,
  opts: { prefix: string; kind?: PortKind; speed?: string; start?: number; poe?: boolean; vlan?: number; mode?: Port['mode'] },
): Port[] {
  const { prefix, kind = 'rj45', speed = '1G', start = 1, poe, vlan = 1, mode = 'access' } = opts;
  return Array.from({ length: count }, (_, i) => ({
    id: uid('p'),
    name: `${prefix}${start + i}`,
    kind,
    speed,
    mode,
    vlan,
    status: 'down' as const,
    poe,
  }));
}

const mgmt = (): Port[] => [
  { id: uid('p'), name: 'mgmt0', kind: 'mgmt', speed: '1G', mode: 'routed', vlan: 1, status: 'down' },
];

export const KINDS: Record<DeviceKind, KindMeta> = {
  cloud: {
    label: 'Internet / Cloud',
    icon: Cloud,
    colors: ['#38bdf8', '#6366f1'],
    heightU: 0,
    rackable: false,
    model: 'ISP',
    group: 'Edge',
    ports: () => makePorts(2, { prefix: 'wan', speed: '10G', kind: 'sfp' }),
  },
  router: {
    label: 'Router',
    icon: Router,
    colors: ['#22d3ee', '#0ea5e9'],
    heightU: 1,
    rackable: true,
    model: 'Edge Router ER-4000',
    group: 'Edge',
    ports: () => [
      ...makePorts(4, { prefix: 'ge-0/0/', start: 0 }),
      ...makePorts(2, { prefix: 'xe-0/1/', start: 0, kind: 'sfp', speed: '10G' }),
      ...mgmt(),
    ],
  },
  firewall: {
    label: 'Firewall',
    icon: ShieldCheck,
    colors: ['#fb7185', '#f43f5e'],
    heightU: 1,
    rackable: true,
    model: 'NGFW 3400',
    group: 'Edge',
    ports: () => [
      ...makePorts(8, { prefix: 'eth1/' }),
      ...makePorts(2, { prefix: 'eth1/', start: 9, kind: 'sfp', speed: '10G' }),
      ...mgmt(),
    ],
  },
  switch: {
    label: 'Switch',
    icon: Network,
    colors: ['#a78bfa', '#7c3aed'],
    heightU: 1,
    rackable: true,
    model: 'Access Switch 48P',
    group: 'Core',
    ports: () => [
      ...makePorts(48, { prefix: 'Gi1/0/', poe: true }),
      ...makePorts(4, { prefix: 'Te1/1/', kind: 'sfp', speed: '10G' }),
      ...mgmt(),
    ],
  },
  lb: {
    label: 'Load Balancer',
    icon: Split,
    colors: ['#f59e0b', '#ea580c'],
    heightU: 1,
    rackable: true,
    model: 'ADC 2200',
    group: 'Core',
    ports: () => [...makePorts(4, { prefix: 'port', kind: 'sfp', speed: '10G' }), ...mgmt()],
  },
  server: {
    label: 'Server',
    icon: Server,
    colors: ['#34d399', '#059669'],
    heightU: 2,
    rackable: true,
    model: 'Rack Server R750',
    group: 'Compute',
    ports: () => [
      ...makePorts(2, { prefix: 'eno', speed: '1G' }),
      ...makePorts(2, { prefix: 'ens', speed: '25G', kind: 'sfp' }),
      { id: uid('p'), name: 'idrac', kind: 'mgmt', speed: '1G', mode: 'access', vlan: 1, status: 'down' },
    ],
  },
  storage: {
    label: 'Storage',
    icon: Database,
    colors: ['#2dd4bf', '#0d9488'],
    heightU: 2,
    rackable: true,
    model: 'NAS 12-Bay',
    group: 'Compute',
    ports: () => [...makePorts(4, { prefix: 'eth', speed: '10G', kind: 'sfp' }), ...mgmt()],
  },
  ap: {
    label: 'Access Point',
    icon: Wifi,
    colors: ['#60a5fa', '#2563eb'],
    heightU: 0,
    rackable: false,
    model: 'Wi-Fi 7 AP',
    group: 'Endpoints',
    ports: () => makePorts(1, { prefix: 'eth', speed: '2.5G' }),
  },
  pc: {
    label: 'Workstation',
    icon: Monitor,
    colors: ['#94a3b8', '#64748b'],
    heightU: 0,
    rackable: false,
    model: 'Workstation',
    group: 'Endpoints',
    ports: () => makePorts(1, { prefix: 'eth' }),
  },
  phone: {
    label: 'IP Phone',
    icon: Phone,
    colors: ['#a3e635', '#65a30d'],
    heightU: 0,
    rackable: false,
    model: 'VoIP Phone',
    group: 'Endpoints',
    ports: () => makePorts(1, { prefix: 'eth' }),
  },
  camera: {
    label: 'IP Camera',
    icon: Camera,
    colors: ['#f472b6', '#db2777'],
    heightU: 0,
    rackable: false,
    model: 'PoE Camera',
    group: 'Endpoints',
    ports: () => makePorts(1, { prefix: 'eth' }),
  },
  patch: {
    label: 'Patch Panel',
    icon: EthernetPort,
    colors: ['#cbd5e1', '#94a3b8'],
    heightU: 1,
    rackable: true,
    model: 'Cat6A 24-Port',
    group: 'Infrastructure',
    ports: () => makePorts(24, { prefix: '', speed: '10G' }),
  },
  jack: {
    label: 'Wall Jack',
    icon: RectangleHorizontal,
    colors: ['#a8a29e', '#78716c'],
    heightU: 0,
    rackable: false,
    model: 'Cat6A wall plate',
    group: 'Infrastructure',
    ports: () => makePorts(2, { prefix: '', speed: '10G' }),
  },
  ups: {
    label: 'UPS',
    icon: BatteryCharging,
    colors: ['#facc15', '#ca8a04'],
    heightU: 2,
    rackable: true,
    model: 'UPS 3000VA',
    group: 'Infrastructure',
    ports: () => [],
  },
  pdu: {
    label: 'PDU',
    icon: PlugZap,
    colors: ['#fb923c', '#c2410c'],
    heightU: 1,
    rackable: true,
    model: 'Metered PDU 16A',
    group: 'Infrastructure',
    ports: () => [],
  },
};

/** Patch panels and wall jacks pass a cable straight through: each port takes one cable on each side. */
export const PASS_THROUGH_KINDS: DeviceKind[] = ['patch', 'jack'];
export const isPassThrough = (d: { kind: DeviceKind }) => PASS_THROUGH_KINDS.includes(d.kind);

/** UPS units and PDUs supply power to other devices through numbered outlets. */
export const POWER_SOURCE_KINDS: DeviceKind[] = ['ups', 'pdu'];
export const isPowerSource = (d: { kind: DeviceKind }) => POWER_SOURCE_KINDS.includes(d.kind);

/** Typical draw used when a device has no explicit wattage. */
export const DEFAULT_WATTS: Record<DeviceKind, number> = {
  cloud: 0, router: 80, firewall: 120, switch: 150, lb: 200, server: 450, storage: 350,
  ap: 0, pc: 0, phone: 0, camera: 0, patch: 0, jack: 0, ups: 60, pdu: 10,
};
export const deviceWatts = (d: Device) => d.powerW ?? DEFAULT_WATTS[d.kind];

/** Defaults for new power sources: outlets and usable watts. */
export const SOURCE_DEFAULTS: Partial<Record<DeviceKind, { outlets: number; capacityW: number }>> = {
  ups: { outlets: 8, capacityW: 2700 },
  pdu: { outlets: 12, capacityW: 3680 },
};

export const KIND_ORDER: DeviceKind[] = [
  'cloud',
  'router',
  'firewall',
  'switch',
  'lb',
  'server',
  'storage',
  'ap',
  'pc',
  'phone',
  'camera',
  'patch',
  'jack',
  'ups',
  'pdu',
];

/** Kinds kept off the topology canvas by default (they rarely matter to the logical design). */
export const INFRA_KINDS: DeviceKind[] = ['patch', 'jack', 'ups', 'pdu'];

export function shownOnTopology(d: Device, links: { source: string; target: string }[]): boolean {
  if (d.hideOnTopology !== undefined) return !d.hideOnTopology;
  // Patch panels and jacks are drawn as part of the cable they carry, so they stay hidden by default
  if (isPassThrough(d)) return false;
  return !INFRA_KINDS.includes(d.kind) || links.some((l) => l.source === d.id || l.target === d.id);
}

/** A free spot on the canvas for a device created outside the topology view (e.g. from a rack). */
export function freeCanvasSpot(devices: Device[]): { x: number; y: number } {
  if (!devices.length) return { x: 0, y: 0 };
  const x = Math.max(...devices.map((d) => d.position.x)) + 260;
  let y = Math.min(...devices.map((d) => d.position.y));
  // Stack new devices in a column to the right of everything else
  while (devices.some((d) => Math.abs(d.position.x - x) < 200 && Math.abs(d.position.y - y) < 90)) y += 110;
  return { x, y };
}

export const LINK_STYLES: Record<LinkType, { color: string; dash?: string; label: string }> = {
  ethernet: { color: '#818cf8', label: 'Ethernet' },
  fiber: { color: '#f59e0b', label: 'Fiber' },
  wireless: { color: '#38bdf8', dash: '2 6', label: 'Wireless' },
  vpn: { color: '#f472b6', dash: '8 6', label: 'VPN / Tunnel' },
};

export const STATUS_COLORS = {
  online: '#22c55e',
  warning: '#f59e0b',
  offline: '#ef4444',
} as const;

export function createDevice(kind: DeviceKind, position = { x: 0, y: 0 }, existing: Device[] = []): Device {
  const meta = KINDS[kind];
  const base = meta.label.split(' ')[0].toLowerCase().replace(/[^a-z]/g, '');
  let n = 1;
  const names = new Set(existing.map((d) => d.name));
  while (names.has(`${base}-${String(n).padStart(2, '0')}`)) n++;
  return {
    id: uid('d'),
    kind,
    name: `${base}-${String(n).padStart(2, '0')}`,
    model: meta.model,
    ip: '',
    status: 'online',
    notes: '',
    heightU: meta.heightU,
    position,
    ports: meta.ports(),
    ...SOURCE_DEFAULTS[kind],
  };
}

/** Parse "10,20,30-32" into a Set of VLAN ids. "all" returns null (meaning every VLAN). */
export function parseVlanList(s: string | undefined): Set<number> | null {
  if (!s || s.trim().toLowerCase() === 'all') return null;
  const out = new Set<number>();
  for (const part of s.split(',')) {
    const [a, b] = part.split('-').map((x) => parseInt(x.trim(), 10));
    if (Number.isNaN(a)) continue;
    if (b && !Number.isNaN(b)) for (let i = a; i <= b && i - a < 4096; i++) out.add(i);
    else out.add(a);
  }
  return out;
}
