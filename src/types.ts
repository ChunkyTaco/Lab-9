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
  | 'jack'
  | 'ups'
  | 'pdu';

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
  /** Description was generated from the cable path (safe to regenerate) */
  autoDescription?: boolean;
}

/** One power supply's connection to an outlet on a UPS or PDU. */
export interface PowerFeed {
  sourceId: string;
  /** 1-based outlet number on the source */
  outlet: number;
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
  /**
   * Whether the device is drawn on the topology canvas. When unset, UPS units and
   * patch panels are hidden unless cabled, and everything else is shown.
   */
  hideOnTopology?: boolean;
  /** Typical power draw in watts (whole device, across all PSUs) */
  powerW?: number;
  /** One entry per power supply */
  feeds?: PowerFeed[];
  /** Power sources (UPS / PDU): number of outlets */
  outlets?: number;
  /** Power sources (UPS / PDU): usable capacity in watts */
  capacityW?: number;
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
  /** Power budget for the whole rack, in watts */
  powerBudgetW?: number;
}

export interface Vlan {
  id: number;
  name: string;
  color: string;
  /** CIDR, e.g. 10.0.20.0/24 */
  subnet?: string;
  gateway?: string;
  /** DHCP pool, e.g. 10.0.20.100-10.0.20.199 */
  dhcp?: string;
}

export type AreaKind = 'vlan' | 'zone' | 'site';

/** A background region on the topology canvas that groups the devices inside it. */
export interface Area {
  id: string;
  name: string;
  kind: AreaKind;
  /** When set, the area represents this VLAN and takes its color and subnet. */
  vlanId?: number;
  /** Used when the area is not linked to a VLAN */
  color: string;
  position: { x: number; y: number };
  size: { width: number; height: number };
  notes?: string;
}

export interface Project {
  name: string;
  devices: Device[];
  links: Link[];
  racks: Rack[];
  vlans: Vlan[];
  areas: Area[];
}

export type Selection =
  | { type: 'device'; id: string }
  | { type: 'link'; id: string }
  | { type: 'rack'; id: string }
  | { type: 'area'; id: string }
  | null;

export type ViewId = 'topology' | 'racks' | 'ports' | 'addressing';
