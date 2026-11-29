import { createDevice, uid } from './catalog';
import type { Device, DeviceKind, Link, LinkType, Port, Project } from './types';

export const DEFAULT_VLANS = [
  { id: 1, name: 'default', color: '#64748b' },
  { id: 10, name: 'Servers', color: '#10b981' },
  { id: 20, name: 'Users', color: '#3b82f6' },
  { id: 30, name: 'Voice', color: '#84cc16' },
  { id: 40, name: 'Cameras', color: '#ec4899' },
  { id: 50, name: 'Wi-Fi', color: '#06b6d4' },
  { id: 99, name: 'Management', color: '#f59e0b' },
];

export function emptyProject(): Project {
  return { name: 'Untitled network', devices: [], links: [], racks: [], vlans: DEFAULT_VLANS.map((v) => ({ ...v })) };
}

export function sampleProject(): Project {
  const devices: Device[] = [];
  const links: Link[] = [];

  const add = (kind: DeviceKind, name: string, x: number, y: number, extra: Partial<Device> = {}) => {
    const d = { ...createDevice(kind, { x, y }, devices), name, ...extra };
    devices.push(d);
    return d;
  };
  const port = (d: Device, name: string) => d.ports.find((p) => p.name === name)!;
  const cfg = (d: Device, names: string[], patch: Partial<Port>) =>
    names.forEach((n) => Object.assign(port(d, n), patch));
  const range = (prefix: string, a: number, b: number) =>
    Array.from({ length: b - a + 1 }, (_, i) => `${prefix}${a + i}`);
  const link = (a: Device, ap: string, b: Device, bp: string, type: LinkType = 'ethernet', speed = '1G') => {
    port(a, ap).status = 'up';
    port(b, bp).status = 'up';
    links.push({ id: uid('l'), source: a.id, target: b.id, sourcePort: port(a, ap).id, targetPort: port(b, bp).id, type, speed });
  };

  const rackA = { id: uid('r'), name: 'Rack A01', heightU: 42, location: 'Data Center · Row A' };
  const rackB = { id: uid('r'), name: 'Rack A02', heightU: 42, location: 'Data Center · Row A' };
  const idf = { id: uid('r'), name: 'IDF Floor 2', heightU: 18, location: 'Floor 2 · Closet' };

  const inet = add('cloud', 'Internet', 620, -60, { model: 'ISP Uplink · 1 Gbps', ip: '203.0.113.1' });
  const rtr = add('router', 'edge-rtr-01', 620, 100, { ip: '203.0.113.2', rack: { rackId: rackA.id, u: 40 } });
  const fw = add('firewall', 'fw-01', 620, 240, { ip: '10.0.99.1', rack: { rackId: rackA.id, u: 39 } });
  const core = add('switch', 'core-sw-01', 620, 400, {
    model: 'Core Switch 48X',
    ip: '10.0.99.2',
    rack: { rackId: rackA.id, u: 37 },
  });
  const lb = add('lb', 'lb-01', 260, 560, { ip: '10.0.10.5', rack: { rackId: rackB.id, u: 38 } });
  const web1 = add('server', 'web-01', 60, 740, { ip: '10.0.10.11', rack: { rackId: rackB.id, u: 34 } });
  const web2 = add('server', 'web-02', 300, 740, { ip: '10.0.10.12', rack: { rackId: rackB.id, u: 32 }, status: 'warning' });
  const db = add('server', 'db-01', 560, 740, { ip: '10.0.10.21', model: 'Rack Server R760', rack: { rackId: rackB.id, u: 29 } });
  const nas = add('storage', 'nas-01', 800, 740, { ip: '10.0.10.30', rack: { rackId: rackB.id, u: 25 } });
  add('patch', 'patch-a01', -200, 100, { rack: { rackId: rackA.id, u: 38 } });
  add('ups', 'ups-a01', -200, 240, { rack: { rackId: rackA.id, u: 1 }, notes: 'Runtime ~18 min at current load' });
  add('ups', 'ups-a02', -200, 380, { rack: { rackId: rackB.id, u: 1 } });

  const acc1 = add('switch', 'access-sw-01', 1180, 560, { ip: '10.0.99.11', rack: { rackId: idf.id, u: 16 } });
  const acc2 = add('switch', 'access-sw-02', 1000, 400, {
    ip: '10.0.99.12',
    rack: { rackId: idf.id, u: 14 },
    status: 'offline',
  });
  add('patch', 'patch-idf2', 2100, 560, { rack: { rackId: idf.id, u: 17 } });
  add('ups', 'ups-idf2', 2100, 700, { rack: { rackId: idf.id, u: 1 } });
  const ap1 = add('ap', 'ap-floor2-east', 1060, 740, { ip: '10.0.50.21' });
  const ap2 = add('ap', 'ap-floor2-west', 1290, 740, { ip: '10.0.50.22' });
  const pc = add('pc', 'ws-design-04', 1520, 740, { ip: '10.0.20.104' });
  const phone = add('phone', 'phone-2041', 1180, 900, { ip: '10.0.30.41' });
  const cam = add('camera', 'cam-lobby', 1410, 900, { ip: '10.0.40.8' });
  const laptop = add('pc', 'laptop-17', 940, 900, { ip: '10.0.50.117', model: 'Laptop' });
  const branch = add('cloud', 'Branch Office', 940, 100, { model: 'Site-to-site VPN', ip: '198.51.100.10' });

  // --- Port configuration ---------------------------------------------------
  cfg(core, range('Te1/1/', 1, 4), { mode: 'trunk', allowed: 'all', vlan: 1 });
  cfg(core, range('Gi1/0/', 1, 12), { vlan: 10, description: 'Server farm' });
  cfg(core, range('Gi1/0/', 13, 16), { vlan: 99, description: 'OOB management' });
  cfg(core, range('Gi1/0/', 41, 48), { status: 'disabled', description: 'Reserved' });
  port(core, 'Gi1/0/1').description = 'lb-01';

  for (const sw of [acc1, acc2]) {
    cfg(sw, range('Gi1/0/', 1, 24), { vlan: 20, description: 'Desks' });
    cfg(sw, range('Gi1/0/', 25, 32), { vlan: 30, description: 'Phones' });
    cfg(sw, range('Gi1/0/', 33, 38), { vlan: 40, description: 'Cameras' });
    cfg(sw, range('Gi1/0/', 39, 44), { mode: 'trunk', vlan: 99, allowed: '50,99', description: 'APs' });
    cfg(sw, range('Te1/1/', 1, 2), { mode: 'trunk', allowed: 'all' });
  }
  // Some ports that are live without a drawn link (endpoints not on the canvas)
  for (const n of [2, 3, 5, 6, 7, 9, 12, 14, 18, 21, 26, 27, 29]) port(acc1, `Gi1/0/${n}`).status = 'up';
  for (const n of [4, 8, 11, 15, 19]) port(acc2, `Gi1/0/${n}`).status = 'up';

  // --- Links -----------------------------------------------------------------
  link(inet, 'wan1', rtr, 'xe-0/1/0', 'fiber', '1G');
  link(rtr, 'ge-0/0/1', fw, 'eth1/1', 'ethernet', '1G');
  link(fw, 'eth1/9', core, 'Te1/1/1', 'fiber', '10G');
  link(core, 'Gi1/0/1', lb, 'port1', 'ethernet', '1G');
  link(lb, 'port2', web1, 'ens1', 'ethernet', '10G');
  link(lb, 'port3', web2, 'ens1', 'ethernet', '10G');
  link(core, 'Gi1/0/3', db, 'eno1', 'ethernet', '1G');
  link(core, 'Gi1/0/4', nas, 'eth1', 'ethernet', '1G');
  link(core, 'Te1/1/3', acc1, 'Te1/1/1', 'fiber', '10G');
  link(core, 'Te1/1/4', acc2, 'Te1/1/1', 'fiber', '10G');
  link(acc1, 'Gi1/0/39', ap1, 'eth1', 'ethernet', '2.5G');
  link(acc1, 'Gi1/0/40', ap2, 'eth1', 'ethernet', '2.5G');
  link(acc1, 'Gi1/0/1', pc, 'eth1', 'ethernet', '1G');
  link(acc1, 'Gi1/0/25', phone, 'eth1', 'ethernet', '1G');
  link(acc1, 'Gi1/0/33', cam, 'eth1', 'ethernet', '1G');
  links.push({ id: uid('l'), source: ap1.id, target: laptop.id, type: 'wireless', speed: 'Wi-Fi 7', label: 'SSID corp' });
  link(fw, 'eth1/2', branch, 'wan1', 'vpn', 'IPsec');

  return {
    name: 'HQ Network',
    devices,
    links,
    racks: [rackA, rackB, idf],
    vlans: DEFAULT_VLANS.map((v) => ({ ...v })),
  };
}
