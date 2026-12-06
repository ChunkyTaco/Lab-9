import { farEnd, hopLabel, tracePath } from '../cabling';
import { KINDS, KIND_ORDER, createDevice, freeCanvasSpot, isPassThrough, uid } from '../catalog';
import { cellKind, intToIp, planSubnet } from '../ipam';
import type { Device, DeviceKind, DeviceStatus, Link, LinkType, Port, PortKind, PortMode, PortStatus, Project, Rack } from '../types';

// ---------------------------------------------------------------- CSV text

const cell = (v: unknown) => {
  const s = v === undefined || v === null ? '' : String(v);
  return /[",\n\r]/.test(s) || /^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function toCsv(header: string[], rows: unknown[][]): string {
  return [header, ...rows].map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
}

/** RFC 4180 parser: quoted fields, escaped quotes, newlines inside quotes. Also accepts tabs (pasted from a spreadsheet). */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^﻿/, '');
  const firstLine = src.split(/\r?\n/, 1)[0] ?? '';
  const sep = firstLine.includes('\t') && !firstLine.includes(',') ? '\t' : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let f = '';
  let q = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (q) {
      if (c === '"' && src[i + 1] === '"') {
        f += '"';
        i++;
      } else if (c === '"') q = false;
      else f += c;
    } else if (c === '"' && f === '') q = true;
    else if (c === sep) {
      row.push(f);
      f = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(f);
      rows.push(row);
      row = [];
      f = '';
    } else f += c;
  }
  if (f !== '' || row.length) {
    row.push(f);
    rows.push(row);
  }
  return rows.filter((r) => r.some((x) => x.trim() !== ''));
}

// ---------------------------------------------------------------- Export

const DEVICE_HEADER = ['name', 'type', 'model', 'ip', 'status', 'rack', 'u', 'height_u', 'power_w', 'power_feeds', 'on_topology', 'notes'];
const PORT_HEADER = ['device', 'port', 'type', 'speed', 'mode', 'vlan', 'allowed_vlans', 'status', 'poe', 'description', 'connected_to', 'cable_path'];
const LINK_HEADER = ['from_device', 'from_port', 'to_device', 'to_port', 'medium', 'speed', 'label'];
const IP_HEADER = ['vlan', 'vlan_name', 'subnet', 'gateway', 'dhcp_pool', 'address', 'device', 'device_type', 'role'];

export function devicesCsv(p: Project): string {
  const racks = new Map(p.racks.map((r) => [r.id, r.name]));
  const names = new Map(p.devices.map((d) => [d.id, d.name]));
  return toCsv(
    DEVICE_HEADER,
    p.devices.map((d) => [
      d.name,
      d.kind,
      d.model,
      d.ip,
      d.status,
      d.rack ? racks.get(d.rack.rackId) : '',
      d.rack?.u ?? '',
      d.heightU,
      d.powerW ?? '',
      (d.feeds ?? []).map((f) => `${names.get(f.sourceId) ?? '?'}#${f.outlet}`).join('; '),
      d.hideOnTopology === undefined ? '' : d.hideOnTopology ? 'no' : 'yes',
      d.notes,
    ]),
  );
}

export function portsCsv(p: Project): string {
  const rows: unknown[][] = [];
  for (const d of p.devices)
    for (const pt of d.ports) {
      const far = farEnd(p, d.id, pt.id);
      const path = far ? tracePath(p, d.id, pt.id) : [];
      rows.push([
        d.name,
        pt.name,
        pt.kind,
        pt.speed,
        pt.mode,
        pt.mode === 'routed' ? '' : pt.vlan,
        pt.mode === 'trunk' ? pt.allowed || 'all' : '',
        pt.status,
        pt.poe ? 'yes' : '',
        pt.description ?? '',
        far ? hopLabel(far) : '',
        path.length > 2 ? path.map(hopLabel).join(' > ') : '',
      ]);
    }
  return toCsv(PORT_HEADER, rows);
}

export function linksCsv(p: Project): string {
  const devs = new Map(p.devices.map((d) => [d.id, d]));
  const pn = (d: Device | undefined, id?: string) => d?.ports.find((x) => x.id === id)?.name ?? '';
  return toCsv(
    LINK_HEADER,
    p.links.map((l) => {
      const s = devs.get(l.source);
      const t = devs.get(l.target);
      return [s?.name, pn(s, l.sourcePort), t?.name, pn(t, l.targetPort), l.type, l.speed, l.label ?? ''];
    }),
  );
}

export function ipPlanCsv(p: Project): string {
  const rows: unknown[][] = [];
  for (const v of p.vlans) {
    const plan = planSubnet(p, v);
    if (!plan) continue;
    const base = [v.id, v.name, v.subnet, v.gateway ?? '', v.dhcp ?? ''];
    if (plan.gateway !== null && !plan.byIp.has(plan.gateway)) rows.push([...base, intToIp(plan.gateway), '', '', 'gateway']);
    for (const [n, ds] of [...plan.byIp.entries()].sort((a, b) => a[0] - b[0]))
      for (const d of ds) rows.push([...base, intToIp(n), d.name, d.kind, cellKind(plan, n) === 'device' ? 'static' : cellKind(plan, n)]);
    if (!plan.byIp.size && plan.gateway === null) rows.push([...base, '', '', '', '']);
  }
  return toCsv(IP_HEADER, rows);
}

export const CSV_EXPORTS = [
  { id: 'devices', label: 'Devices', hint: 'Inventory: type, model, IP, rack position, power', build: devicesCsv },
  { id: 'ports', label: 'Ports', hint: 'Every port with VLAN, mode, status and what it connects to', build: portsCsv },
  { id: 'links', label: 'Cables', hint: 'Every cable, end to end by device and port name', build: linksCsv },
  { id: 'ip-plan', label: 'IP plan', hint: 'Subnets, gateways, DHCP pools and assigned addresses', build: ipPlanCsv },
] as const;

// ---------------------------------------------------------------- Import

export type ImportKind = 'devices' | 'ports' | 'links';

export interface ImportPlan {
  kind: ImportKind;
  project: Project;
  created: string[];
  updated: string[];
  skipped: string[];
  rows: number;
}

const norm = (s: string) => s.trim().toLowerCase().replace(/[\s-]+/g, '_');

/** Map header names (with a few common aliases) to column indexes. */
function columns(header: string[]) {
  const aliases: Record<string, string[]> = {
    name: ['name', 'hostname', 'device_name'],
    type: ['type', 'kind', 'device_type', 'role'],
    device: ['device', 'switch', 'hostname', 'device_name'],
    port: ['port', 'interface', 'port_name'],
    from_device: ['from_device', 'a_device', 'source', 'source_device'],
    from_port: ['from_port', 'a_port', 'source_port'],
    to_device: ['to_device', 'b_device', 'target', 'target_device'],
    to_port: ['to_port', 'b_port', 'target_port'],
    ip: ['ip', 'ip_address', 'address', 'mgmt_ip'],
    allowed_vlans: ['allowed_vlans', 'allowed', 'trunk_vlans'],
    medium: ['medium', 'type', 'cable', 'link_type'],
    power_w: ['power_w', 'watts', 'power'],
    height_u: ['height_u', 'height', 'ru'],
  };
  const h = header.map(norm);
  return (key: string) => {
    for (const a of aliases[key] ?? [key]) {
      const i = h.indexOf(a);
      if (i >= 0) return i;
    }
    return -1;
  };
}

export function detectKind(header: string[]): ImportKind | null {
  const h = new Set(header.map(norm));
  if ((h.has('from_device') || h.has('a_device') || h.has('source_device')) && (h.has('to_device') || h.has('b_device') || h.has('target_device'))) return 'links';
  if ((h.has('port') || h.has('interface')) && (h.has('device') || h.has('switch') || h.has('hostname'))) return 'ports';
  if (h.has('name') || h.has('hostname')) return 'devices';
  return null;
}

function parseKind(s: string): DeviceKind | null {
  const v = s.trim().toLowerCase();
  if (!v) return null;
  for (const k of KIND_ORDER) if (k === v || KINDS[k].label.toLowerCase() === v || KINDS[k].label.toLowerCase().split(/[ /]/)[0] === v) return k;
  const extra: Record<string, DeviceKind> = { workstation: 'pc', desktop: 'pc', laptop: 'pc', nas: 'storage', san: 'storage', 'load balancer': 'lb', wap: 'ap', 'access point': 'ap', 'patch panel': 'patch', 'wall jack': 'jack', internet: 'cloud', isp: 'cloud' };
  return extra[v] ?? null;
}

const yes = (s: string) => /^(y|yes|true|1|on|x)$/i.test(s.trim());
const pick = <T extends string>(s: string, options: readonly T[]): T | undefined => options.find((o) => o === s.trim().toLowerCase());

/** Work out what an import would change, without touching the store. */
export function planImport(project: Project, text: string): ImportPlan | { error: string } {
  const rows = parseCsv(text);
  if (rows.length < 2) return { error: 'The file needs a header row and at least one data row.' };
  const [header, ...data] = rows;
  const kind = detectKind(header);
  if (!kind) return { error: 'Could not tell what this file holds. Devices need a "name" column, ports need "device" and "port", cables need "from_device" and "to_device".' };
  const col = columns(header);
  const get = (r: string[], key: string) => {
    const i = col(key);
    return i >= 0 ? (r[i] ?? '').trim() : '';
  };
  const has = (key: string) => col(key) >= 0;
  const p: Project = structuredClone(project);
  const plan: ImportPlan = { kind, project: p, created: [], updated: [], skipped: [], rows: data.length };
  const byName = () => new Map(p.devices.map((d) => [d.name.toLowerCase(), d]));

  if (kind === 'devices') {
    const rackByName = new Map(p.racks.map((r) => [r.name.toLowerCase(), r]));
    data.forEach((r, i) => {
      const name = get(r, 'name');
      if (!name) return plan.skipped.push(`Row ${i + 2}: no name`);
      let d = byName().get(name.toLowerCase());
      const kindText = get(r, 'type');
      const k = parseKind(kindText);
      if (!d) {
        if (!k) return plan.skipped.push(`Row ${i + 2} (${name}): unknown type "${kindText || '(blank)'}"`);
        d = { ...createDevice(k, freeCanvasSpot(p.devices), p.devices), name };
        p.devices.push(d);
        plan.created.push(name);
      } else {
        if (k && k !== d.kind) plan.skipped.push(`${name}: type change to "${kindText}" ignored (delete and re-import to change type)`);
        plan.updated.push(name);
      }
      if (has('model') && get(r, 'model')) d.model = get(r, 'model');
      if (has('ip')) d.ip = get(r, 'ip');
      const st = pick<DeviceStatus>(get(r, 'status'), ['online', 'warning', 'offline']);
      if (st) d.status = st;
      if (has('notes') && get(r, 'notes')) d.notes = get(r, 'notes');
      const h = parseInt(get(r, 'height_u'), 10);
      if (h >= 0 && h <= 20 && KINDS[d.kind].heightU > 0) d.heightU = h;
      const w = get(r, 'power_w');
      if (w !== '' && Number(w) >= 0) d.powerW = Math.round(Number(w));
      const topo = get(r, 'on_topology');
      if (topo) d.hideOnTopology = !yes(topo);
      const rackName = get(r, 'rack');
      if (rackName) {
        let rack: Rack | undefined = rackByName.get(rackName.toLowerCase());
        if (!rack) {
          rack = { id: uid('r'), name: rackName, heightU: 42, location: '' };
          p.racks.push(rack);
          rackByName.set(rackName.toLowerCase(), rack);
          plan.created.push(`rack ${rackName}`);
        }
        const u = parseInt(get(r, 'u'), 10);
        if (u >= 1 && u + Math.max(1, d.heightU) - 1 <= rack.heightU) d.rack = { rackId: rack.id, u };
        else plan.skipped.push(`${name}: no valid U position for ${rackName}`);
      }
    });
    // Power feeds reference other devices, so resolve them once every device exists
    const names = byName();
    data.forEach((r) => {
      const d = names.get(get(r, 'name').toLowerCase());
      const feeds = get(r, 'power_feeds');
      if (!d || !feeds) return;
      d.feeds = feeds
        .split(/[;|]/)
        .map((f) => f.trim())
        .filter(Boolean)
        .flatMap((f) => {
          const [src, outlet] = f.split('#');
          const s = names.get(src.trim().toLowerCase());
          if (!s || !(s.kind === 'ups' || s.kind === 'pdu')) {
            plan.skipped.push(`${d.name}: power source "${src}" not found`);
            return [];
          }
          return [{ sourceId: s.id, outlet: Math.max(1, parseInt(outlet, 10) || 1) }];
        });
    });
    // Rack overlaps
    for (const d of p.devices) {
      if (!d.rack) continue;
      const clash = p.devices.find(
        (o) => o !== d && o.rack?.rackId === d.rack!.rackId && o.rack.u <= d.rack!.u + Math.max(1, d.heightU) - 1 && d.rack!.u <= o.rack.u + Math.max(1, o.heightU) - 1,
      );
      if (clash && p.devices.indexOf(clash) < p.devices.indexOf(d)) {
        plan.skipped.push(`${d.name}: U${d.rack.u} overlaps ${clash.name}; left unracked`);
        d.rack = undefined;
      }
    }
  }

  if (kind === 'ports') {
    const names = byName();
    data.forEach((r, i) => {
      const dn = get(r, 'device');
      const pn = get(r, 'port');
      const d = names.get(dn.toLowerCase());
      if (!d) return plan.skipped.push(`Row ${i + 2}: device "${dn}" not found (import devices first)`);
      if (!pn) return plan.skipped.push(`Row ${i + 2}: no port name`);
      let pt = d.ports.find((x) => x.name.toLowerCase() === pn.toLowerCase());
      if (!pt) {
        pt = { id: uid('p'), name: pn, kind: 'rj45', speed: '1G', mode: 'access', vlan: 1, status: 'down' } as Port;
        d.ports = [...d.ports, pt];
        plan.created.push(`${d.name} ${pn}`);
      } else plan.updated.push(`${d.name} ${pn}`);
      const k = pick<PortKind>(get(r, 'type'), ['rj45', 'sfp', 'qsfp', 'mgmt', 'console']);
      if (k) pt.kind = k;
      if (get(r, 'speed')) pt.speed = get(r, 'speed');
      const m = pick<PortMode>(get(r, 'mode'), ['access', 'trunk', 'routed']);
      if (m) pt.mode = m;
      const v = parseInt(get(r, 'vlan'), 10);
      if (v >= 1 && v <= 4094) {
        pt.vlan = v;
        if (!p.vlans.some((x) => x.id === v)) {
          p.vlans.push({ id: v, name: `vlan${v}`, color: '#64748b' });
          plan.created.push(`VLAN ${v}`);
        }
      }
      if (get(r, 'allowed_vlans')) pt.allowed = get(r, 'allowed_vlans');
      const st = pick<PortStatus>(get(r, 'status'), ['up', 'down', 'disabled']);
      if (st) pt.status = st;
      if (has('poe')) pt.poe = yes(get(r, 'poe'));
      if (has('description')) {
        const desc = get(r, 'description');
        // A description that matches the cable path stays automatic
        if (desc && desc !== pt.description) {
          pt.description = desc;
          pt.autoDescription = false;
        }
      }
    });
  }

  if (kind === 'links') {
    const names = byName();
    const used = new Map<string, number>();
    for (const l of p.links) for (const id of [l.sourcePort, l.targetPort]) if (id) used.set(id, (used.get(id) ?? 0) + 1);
    data.forEach((r, i) => {
      const a = names.get(get(r, 'from_device').toLowerCase());
      const b = names.get(get(r, 'to_device').toLowerCase());
      if (!a || !b) return plan.skipped.push(`Row ${i + 2}: device "${!a ? get(r, 'from_device') : get(r, 'to_device')}" not found`);
      if (a === b) return plan.skipped.push(`Row ${i + 2}: both ends on ${a.name}`);
      const ap = get(r, 'from_port') ? a.ports.find((x) => x.name.toLowerCase() === get(r, 'from_port').toLowerCase()) : undefined;
      const bp = get(r, 'to_port') ? b.ports.find((x) => x.name.toLowerCase() === get(r, 'to_port').toLowerCase()) : undefined;
      if (get(r, 'from_port') && !ap) return plan.skipped.push(`Row ${i + 2}: ${a.name} has no port "${get(r, 'from_port')}"`);
      if (get(r, 'to_port') && !bp) return plan.skipped.push(`Row ${i + 2}: ${b.name} has no port "${get(r, 'to_port')}"`);
      const dup = p.links.find(
        (l) =>
          (l.source === a.id && l.target === b.id && l.sourcePort === ap?.id && l.targetPort === bp?.id) ||
          (l.source === b.id && l.target === a.id && l.sourcePort === bp?.id && l.targetPort === ap?.id),
      );
      if (dup) return plan.skipped.push(`Row ${i + 2}: ${a.name} ↔ ${b.name} already cabled`);
      for (const [d, pt] of [
        [a, ap],
        [b, bp],
      ] as const)
        if (pt && (used.get(pt.id) ?? 0) >= (isPassThrough(d) ? 2 : 1)) {
          plan.skipped.push(`Row ${i + 2}: ${d.name} ${pt.name} already has a cable`);
          return;
        }
      const type = pick<LinkType>(get(r, 'medium'), ['ethernet', 'fiber', 'wireless', 'vpn']) ?? 'ethernet';
      const link: Link = { id: uid('l'), source: a.id, target: b.id, sourcePort: ap?.id, targetPort: bp?.id, type, speed: get(r, 'speed') || ap?.speed || '1G' };
      if (get(r, 'label')) link.label = get(r, 'label');
      p.links.push(link);
      for (const pt of [ap, bp]) if (pt) {
        used.set(pt.id, (used.get(pt.id) ?? 0) + 1);
        if (pt.status === 'down') pt.status = 'up';
      }
      plan.created.push(`${a.name} ${ap?.name ?? ''} ↔ ${b.name} ${bp?.name ?? ''}`.replace(/\s+/g, ' ').trim());
    });
  }
  return plan;
}

/** Blank templates so people know which columns to fill in. */
export const CSV_TEMPLATES: Record<ImportKind, string> = {
  devices: toCsv(DEVICE_HEADER, [['core-sw-02', 'switch', 'Core Switch 48X', '10.0.99.3', 'online', 'Rack A01', '36', '1', '150', 'pdu-a01-a#4; pdu-a01-b#4', 'yes', '']]),
  ports: toCsv(PORT_HEADER.slice(0, 10), [['core-sw-02', 'Gi1/0/1', 'rj45', '1G', 'access', '10', '', 'up', 'yes', 'web-03']]),
  links: toCsv(LINK_HEADER, [['core-sw-02', 'Te1/1/1', 'core-sw-01', 'Te1/1/2', 'fiber', '10G', 'ISL']]),
};
