export type DeviceKind =
  | 'cloud'
  | 'router'
  | 'firewall'
  | 'switch'
  | 'lb'
  | 'server'
  | 'storage'
  | 'ap'
  | 'pc'
  | 'phone'
  | 'camera'
  | 'patch'
  | 'ups';

export type DeviceStatus = 'online' | 'warning' | 'offline';

export type PortKind = 'rj45' | 'sfp' | 'qsfp' | 'mgmt' | 'console';
export type PortMode = 'access' | 'trunk' | 'routed';
export type PortStatus = 'up' | 'down' | 'disabled';

export interface Port {
  id: string;
  name: string;
  kind: PortKind;
  speed: string;
  mode: PortMode;
  /** Access/native VLAN */
  vlan: number;
  /** Allowed VLANs for trunks, e.g. "10,20,30-40" or "all" */
  allowed?: string;
  status: PortStatus;
  poe?: boolean;
  description?: string;
}

export interface RackPlacement {
  rackId: string;
  /** Lowest U the device occupies (1 = bottom of the rack) */
  u: number;
  /** Rear-mounted devices (e.g. patch panels on the back rails) */
  face?: 'front' | 'rear';
}

export interface Device {
  id: string;
  kind: DeviceKind;
  name: string;
  model: string;
  ip: string;
  status: DeviceStatus;
  notes: string;
  heightU: number;
  position: { x: number; y: number };
  rack?: RackPlacement;
  ports: Port[];
}

export type LinkType = 'ethernet' | 'fiber' | 'wireless' | 'vpn';

export interface Link {
  id: string;
  source: string;
  target: string;
  sourcePort?: string;
  targetPort?: string;
  type: LinkType;
  speed: string;
  label?: string;
}

export interface Rack {
  id: string;
  name: string;
  heightU: number;
  location: string;
}

export interface Vlan {
  id: number;
  name: string;
  color: string;
}

export interface Project {
  name: string;
  devices: Device[];
  links: Link[];
  racks: Rack[];
  vlans: Vlan[];
}

export type Selection =
  | { type: 'device'; id: string }
  | { type: 'link'; id: string }
  | { type: 'rack'; id: string }
  | null;

export type ViewId = 'topology' | 'racks' | 'ports';
