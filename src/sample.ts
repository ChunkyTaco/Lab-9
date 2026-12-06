import { createDevice, uid } from './catalog';
import { boundsFor } from './areas';
import { syncAutoDescriptions } from './cabling';
import type { Area, AreaKind, Device, DeviceKind, Link, LinkType, Port, Project, Vlan } from './types';

export const DEFAULT_VLANS: Vlan[] = [
  { id: 1, name: 'default', color: '#64748b' },
  { id: 10, name: 'Servers', color: '#10b981', subnet: '10.0.10.0/24', gateway: '10.0.10.1' },
  { id: 20, name: 'Users', color: '#3b82f6', subnet: '10.0.20.0/24', gateway: '10.0.20.1', dhcp: '10.0.20.150-10.0.20.249' },
  { id: 30, name: 'Voice', color: '#84cc16', subnet: '10.0.30.0/24', gateway: '10.0.30.1' },
  { id: 40, name: 'Cameras', color: '#ec4899', subnet: '10.0.40.0/24', gateway: '10.0.40.1' },
  { id: 50, name: 'Wi-Fi', color: '#06b6d4', subnet: '10.0.50.0/23', gateway: '10.0.50.1', dhcp: '10.0.51.1-10.0.51.250' },
  { id: 99, name: 'Management', color: '#f59e0b', subnet: '10.0.99.0/24', gateway: '10.0.99.1' },
];

const GENERIC = new Set(['Desks', 'Phones', 'Cameras', 'APs', 'Server farm', 'OOB management']);

export function emptyProject(): Project {
  return { name: 'Untitled network', devices: [], links: [], racks: [], vlans: DEFAULT_VLANS.map((v) => ({ ...v })), areas: [] };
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

  const rackA = { id: uid('r'), name: 'Rack A01', heightU: 42, location: 'Data Center · Row A', powerBudgetW: 3000 };
  const rackB = { id: uid('r'), name: 'Rack A02', heightU: 42, location: 'Data Center · Row A', powerBudgetW: 5000 };
  const idf = { id: uid('r'), name: 'IDF Floor 2', heightU: 18, location: 'Floor 2 · Closet', powerBudgetW: 1500 };

  const inet = add('cloud', 'Internet', 620, -60, { model: 'ISP Uplink · 1 Gbps', ip: '203.0.113.1' });
  const rtr = add('router', 'edge-rtr-01', 620, 100, { ip: '203.0.113.2', rack: { rackId: rackA.id, u: 40 } });
  const fw = add('firewall', 'fw-01', 620, 240, { ip: '10.0.99.1', rack: { rackId: rackA.id, u: 39 } });
  const core = add('switch', 'core-sw-01', 620, 400, {
    model: 'Core Switch 48X',
    ip: '10.0.99.2',
    rack: { rackId: rackA.id, u: 37 },
  });
  const lb = add('lb', 'lb-01', 190, 560, { ip: '10.0.10.5', rack: { rackId: rackB.id, u: 38 } });
  const web1 = add('server', 'web-01', -40, 740, { ip: '10.0.10.11', rack: { rackId: rackB.id, u: 34 } });
  const web2 = add('server', 'web-02', 190, 740, { ip: '10.0.10.12', rack: { rackId: rackB.id, u: 32 }, status: 'warning' });
  const db = add('server', 'db-01', 420, 740, { ip: '10.0.10.21', model: 'Rack Server R760', rack: { rackId: rackB.id, u: 29 } });
  const nas = add('storage', 'nas-01', 650, 740, { ip: '10.0.10.30', rack: { rackId: rackB.id, u: 25 } });
  add('patch', 'patch-a01', -300, 100, { rack: { rackId: rackA.id, u: 38 } });
  const upsA = add('ups', 'ups-a01', -300, 240, { rack: { rackId: rackA.id, u: 1 }, notes: 'Runtime ~18 min at current load' });
  const upsB = add('ups', 'ups-a02', -300, 380, { rack: { rackId: rackB.id, u: 1 } });
  const pduA = add('pdu', 'pdu-a01-a', -520, 240, { rack: { rackId: rackA.id, u: 5 }, feeds: [{ sourceId: upsA.id, outlet: 1 }] });
  const pduA2 = add('pdu', 'pdu-a01-b', -520, 380, { rack: { rackId: rackA.id, u: 6 }, notes: 'B feed, utility circuit 14' });
  const pduB = add('pdu', 'pdu-a02-a', -740, 240, { rack: { rackId: rackB.id, u: 5 }, feeds: [{ sourceId: upsB.id, outlet: 1 }] });
  const pduB2 = add('pdu', 'pdu-a02-b', -740, 380, { rack: { rackId: rackB.id, u: 6 }, notes: 'B feed, utility circuit 15' });

  const acc1 = add('switch', 'access-sw-01', 1300, 560, { ip: '10.0.99.11', rack: { rackId: idf.id, u: 16 } });
  const acc2 = add('switch', 'access-sw-02', 1020, 400, {
    ip: '10.0.99.12',
    rack: { rackId: idf.id, u: 14 },
    status: 'offline',
  });
  const pp = add('patch', 'patch-idf2', 2050, 560, { rack: { rackId: idf.id, u: 17 } });
  const jackDesk = add('jack', 'jack-2.14', 2050, 820, { notes: 'Design studio, desk 4' });
  const jackLobby = add('jack', 'jack-2.02', 2280, 820, { notes: 'Lobby ceiling' });
  const upsIdf = add('ups', 'ups-idf2', 2050, 700, { rack: { rackId: idf.id, u: 1 }, outlets: 6, capacityW: 1500 });
  const pduIdf = add('pdu', 'pdu-idf2', 2280, 700, { rack: { rackId: idf.id, u: 4 }, outlets: 8, capacityW: 1800, feeds: [{ sourceId: upsIdf.id, outlet: 1 }] });
  const ap1 = add('ap', 'ap-floor2-east', 1000, 740, { ip: '10.0.50.21' });
  const ap2 = add('ap', 'ap-floor2-west', 1230, 740, { ip: '10.0.50.22' });
  const pc = add('pc', 'ws-design-04', 1500, 740, { ip: '10.0.20.104' });
  const phone = add('phone', 'phone-2041', 1730, 740, { ip: '10.0.30.41' });
  const cam = add('camera', 'cam-lobby', 1730, 900, { ip: '10.0.40.8' });
  // Same address as cam-lobby, to show the duplicate-IP warning
  const cam2 = add('camera', 'cam-dock', 1960, 900, { ip: '10.0.40.8', notes: 'Installer reused the lobby camera config' });
  const laptop = add('pc', 'laptop-17', 1115, 900, { ip: '10.0.50.117', model: 'Laptop' });
  const branch = add('cloud', 'Branch Office', 900, 100, { model: 'Site-to-site VPN', ip: '198.51.100.10' });

  // --- Power: A+B feeds for redundant gear --------------------------------------
  const feed = (d: Device, ...f: [Device, number][]) => (d.feeds = f.map(([src, outlet]) => ({ sourceId: src.id, outlet })));
  feed(rtr, [pduA, 1]);
  feed(fw, [pduA, 2], [pduA2, 2]);
  feed(core, [pduA, 3], [pduA2, 3]);
  feed(lb, [pduB, 1], [pduB2, 1]);
  feed(web1, [pduB, 2], [pduB2, 2]);
  feed(web2, [pduB, 3], [pduB2, 3]);
  feed(db, [pduB, 4], [pduB2, 4]);
  feed(nas, [pduB, 5], [pduB2, 5]);
  feed(acc1, [pduIdf, 1]);
  feed(acc2, [pduIdf, 2]);
  db.powerW = 750;
  acc1.powerW = 480; // includes PoE budget for phones, APs and cameras

  // --- Port configuration ---------------------------------------------------
  cfg(core, range('Te1/1/', 1, 4), { mode: 'trunk', allowed: 'all', vlan: 1 });
  cfg(core, range('Gi1/0/', 1, 12), { vlan: 10, description: 'Server farm' });
  cfg(core, range('Gi1/0/', 13, 16), { vlan: 99, description: 'OOB management' });
  cfg(core, range('Gi1/0/', 41, 48), { status: 'disabled', description: 'Reserved' });
  port(core, 'Gi1/0/1').description = 'lb-01';
  // Left on the default VLAN to show the area's port-sync check
  Object.assign(port(core, 'Gi1/0/4'), { vlan: 1, description: 'nas-01 (not migrated yet)' });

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
  // Desk and lobby runs go switch → patch panel → wall jack → device
  link(acc1, 'Gi1/0/1', pp, '14', 'ethernet', '1G');
  link(pp, '14', jackDesk, '1', 'ethernet', '1G');
  link(jackDesk, '1', pc, 'eth1', 'ethernet', '1G');
  link(acc1, 'Gi1/0/25', pp, '15', 'ethernet', '1G');
  link(pp, '15', jackDesk, '2', 'ethernet', '1G');
  link(jackDesk, '2', phone, 'eth1', 'ethernet', '1G');
  link(acc1, 'Gi1/0/33', pp, '2', 'ethernet', '1G');
  link(pp, '2', jackLobby, '1', 'ethernet', '1G');
  link(jackLobby, '1', cam, 'eth1', 'ethernet', '1G');
  link(acc1, 'Gi1/0/34', cam2, 'eth1', 'ethernet', '1G');
  links.push({ id: uid('l'), source: ap1.id, target: laptop.id, type: 'wireless', speed: 'Wi-Fi 7', label: 'SSID corp' });
  link(fw, 'eth1/2', branch, 'wan1', 'vpn', 'IPsec');

  // --- Areas -----------------------------------------------------------------
  const areas: Area[] = [];
  const area = (name: string, kind: AreaKind, members: Device[], extra: Partial<Area> = {}, grow = 0) => {
    const b = boundsFor(members)!;
    areas.push({
      id: uid('a'),
      name,
      kind,
      color: '#94a3b8',
      position: { x: b.position.x - grow, y: b.position.y - grow },
      size: { width: b.size.width + grow * 2, height: b.size.height + grow * 2 },
      ...extra,
    });
  };
  area('Floor 2', 'site', [acc1, ap1, ap2, laptop, pc, phone, cam, cam2], { notes: 'IDF closet, east wing' }, 26);
  area('Edge / Perimeter', 'zone', [inet, rtr, fw, branch], { color: '#f43f5e' });
  area('Server farm', 'vlan', [lb, web1, web2, db, nas], { vlanId: 10 });
  area('Corporate Wi-Fi', 'vlan', [ap1, ap2, laptop], { vlanId: 50 });

  // Cabled ports describe themselves from their cable path; range labels were placeholders
  const cabled = new Set(links.flatMap((l) => [l.sourcePort, l.targetPort]));
  for (const d of devices) for (const p of d.ports) if (cabled.has(p.id) && p.description && GENERIC.has(p.description)) p.description = '';

  return syncAutoDescriptions({
    name: 'HQ Network',
    devices,
    links,
    racks: [rackA, rackB, idf],
    vlans: DEFAULT_VLANS.map((v) => ({ ...v })),
    areas,
  });
}
