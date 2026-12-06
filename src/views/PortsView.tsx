import { Cable, ChevronDown, FileCode2, Plus, RotateCcw, Search, Trash2, Unplug, Zap } from 'lucide-react';
import { useEffect, useMemo, useState, type MouseEvent } from 'react';
import { parseCidr } from '../areas';
import { AddPorts } from './AddPorts';
import { hopLabel, isAutoDescription, isPortFull, linksOnPort, portCapacity, portUsage, tracePath } from '../cabling';
import { KINDS, STATUS_COLORS, isPassThrough, parseVlanList } from '../catalog';
import { ConfigModal } from '../components/ConfigModal';
import { DeviceIcon } from '../components/DeviceIcon';
import { hasConfig } from '../exporters/ios';
import { Field, Segmented, Select, TextInput } from '../components/fields';
import { useStore } from '../store';
import type { Device, Port, PortKind, PortMode, PortStatus, Project, Vlan } from '../types';

type ColorBy = 'vlan' | 'status' | 'speed';

const SPEED_COLORS: Record<string, string> = {
  '100M': '#94a3b8',
  '1G': '#22c55e',
  '2.5G': '#14b8a6',
  '5G': '#06b6d4',
  '10G': '#3b82f6',
  '25G': '#8b5cf6',
  '40G': '#d946ef',
  '50G': '#a855f7',
  '100G': '#f43f5e',
  '200G': '#f97316',
  '400G': '#eab308',
  Serial: '#64748b',
};
const PORT_STATUS_COLORS: Record<PortStatus, string> = { up: '#22c55e', down: '#475569', disabled: '#ef4444' };

interface Peer {
  device: Device;
  port?: Port;
  linkId: string;
}

function peersFor(project: Project, device: Device): Map<string, Peer> {
  const devs = new Map(project.devices.map((d) => [d.id, d]));
  const out = new Map<string, Peer>();
  for (const l of project.links) {
    if (l.source === device.id && l.sourcePort) {
      const o = devs.get(l.target)!;
      out.set(l.sourcePort, { device: o, port: o.ports.find((p) => p.id === l.targetPort), linkId: l.id });
    }
    if (l.target === device.id && l.targetPort) {
      const o = devs.get(l.source)!;
      out.set(l.targetPort, { device: o, port: o.ports.find((p) => p.id === l.sourcePort), linkId: l.id });
    }
  }
  return out;
}

const portNumber = (p: Port) => p.name.match(/(\d+)$/)?.[1] ?? p.name;

function portColor(p: Port, by: ColorBy, vlans: Map<number, Vlan>) {
  if (by === 'status') return PORT_STATUS_COLORS[p.status];
  if (by === 'speed') return SPEED_COLORS[p.speed] ?? '#64748b';
  if (p.mode === 'routed') return '#e2e8f0';
  return vlans.get(p.vlan)?.color ?? '#64748b';
}

function PortCell({
  port,
  color,
  selected,
  peer,
  flip,
  onClick,
  vlanName,
}: {
  port: Port;
  color: string;
  selected: boolean;
  peer?: Peer;
  flip?: boolean;
  onClick: (e: MouseEvent) => void;
  vlanName?: string;
}) {
  const sfp = port.kind === 'sfp' || port.kind === 'qsfp';
  const qsfp = port.kind === 'qsfp';
  const tip = [
    `${port.name} · ${port.speed}${port.poe ? ' · PoE' : ''}`,
    port.mode === 'trunk' ? `Trunk · native ${port.vlan} · allowed ${port.allowed || 'all'}` : port.mode === 'routed' ? 'Routed' : `Access · VLAN ${port.vlan}${vlanName ? ` (${vlanName})` : ''}`,
    `Status: ${port.status}`,
    peer ? `→ ${peer.device.name} ${peer.port?.name ?? ''}` : '',
    port.description ?? '',
  ]
    .filter(Boolean)
    .join('\n');
  return (
    <button
      className={`port ${sfp ? 'sfp' : ''} ${qsfp ? 'qsfp' : ''} ${port.kind === 'mgmt' || port.kind === 'console' ? 'mgmt' : ''} ${port.kind === 'console' ? 'console' : ''} ${port.status} ${port.mode} ${selected ? 'selected' : ''} ${flip ? 'flip' : ''}`}
      style={{ ['--pc' as string]: color }}
      onClick={onClick}
      title={tip}
    >
      <span className="port-num">{portNumber(port)}</span>
      <span className="port-socket">
        <span className="port-led" />
        {port.poe && port.status === 'up' && <Zap className="port-poe" size={8} />}
      </span>
      {peer && <span className="port-linked" />}
    </button>
  );
}

function Faceplate({
  device,
  project,
  colorBy,
  selected,
  onPortClick,
}: {
  device: Device;
  project: Project;
  colorBy: ColorBy;
  selected: Set<string>;
  onPortClick: (p: Port, e: MouseEvent) => void;
}) {
  const vlans = new Map(project.vlans.map((v) => [v.id, v]));
  const peers = useMemo(() => peersFor(project, device), [project, device]);
  const copper = device.ports.filter((p) => p.kind === 'rj45');
  const sfps = device.ports.filter((p) => p.kind === 'sfp');
  const qsfps = device.ports.filter((p) => p.kind === 'qsfp');
  const other = device.ports.filter((p) => p.kind === 'mgmt' || p.kind === 'console');
  const twoRow = copper.length > 8;

  // Real switches number ports odd on top, even on the bottom, in blocks of 12.
  const blocks: Port[][] = [];
  const blockSize = twoRow ? 12 : 8;
  for (let i = 0; i < copper.length; i += blockSize) blocks.push(copper.slice(i, i + blockSize));

  const cell = (p: Port, flip = false) => (
    <PortCell
      key={p.id}
      port={p}
      color={portColor(p, colorBy, vlans)}
      selected={selected.has(p.id)}
      peer={peers.get(p.id)}
      flip={flip}
      vlanName={vlans.get(p.vlan)?.name}
      onClick={(e) => onPortClick(p, e)}
    />
  );

  return (
    <div className="faceplate" style={{ ['--accent' as string]: KINDS[device.kind].colors[0] }}>
      <div className="faceplate-brand">
        <span className="faceplate-led" style={{ background: STATUS_COLORS[device.status] }} />
        <div>
          <b>{device.name}</b>
          <small>{device.model}</small>
        </div>
      </div>
      <div className="faceplate-ports">
        {blocks.map((b, bi) => (
          <div key={bi} className="port-block">
            {twoRow ? (
              <>
                <div className="port-row">{b.filter((_, i) => i % 2 === 0).map((p) => cell(p))}</div>
                <div className="port-row">{b.filter((_, i) => i % 2 === 1).map((p) => cell(p, true))}</div>
              </>
            ) : (
              <div className="port-row">{b.map((p) => cell(p))}</div>
            )}
          </div>
        ))}
        {[sfps, qsfps].map(
          (optics, oi) =>
            optics.length > 0 && (
              <div key={oi} className="port-block optics">
                {optics.length > 4 ? (
                  <>
                    <div className="port-row">{optics.filter((_, i) => i % 2 === 0).map((p) => cell(p))}</div>
                    <div className="port-row">{optics.filter((_, i) => i % 2 === 1).map((p) => cell(p, true))}</div>
                  </>
                ) : (
                  <div className="port-row">{optics.map((p) => cell(p))}</div>
                )}
                <span className="block-caption">{oi ? 'QSFP' : 'SFP'}</span>
              </div>
            ),
        )}
        {other.length > 0 && (
          <div className="port-block mgmt-block">
            <div className="port-row">{other.map((p) => cell(p))}</div>
            <span className="block-caption">{other.some((p) => p.kind === 'console') ? 'MGMT · CON' : 'MGMT'}</span>
          </div>
        )}
      </div>
    </div>
  );
}

function Legend({ project, colorBy }: { project: Project; colorBy: ColorBy }) {
  const items =
    colorBy === 'vlan'
      ? [...project.vlans.map((v) => ({ c: v.color, l: `${v.id} · ${v.name}` })), { c: '#e2e8f0', l: 'Routed' }]
      : colorBy === 'status'
        ? (Object.keys(PORT_STATUS_COLORS) as PortStatus[]).map((s) => ({ c: PORT_STATUS_COLORS[s], l: s }))
        : Object.entries(SPEED_COLORS).map(([s, c]) => ({ c, l: s }));
  return (
    <div className="legend">
      {items.map((i) => (
        <span key={i.l} className="legend-item">
          <i style={{ background: i.c }} />
          {i.l}
        </span>
      ))}
      {colorBy === 'vlan' && (
        <span className="legend-item">
          <i className="trunk-swatch" />
          Trunk
        </span>
      )}
    </div>
  );
}

/** Delete ports, asking first when any of them has a cable attached. Returns true if removed. */
function removePortsConfirmed(device: Device, ports: Port[], project: Project): boolean {
  const ids = new Set(ports.map((p) => p.id));
  const cabled = ports.filter((p) => project.links.some((l) => (l.source === device.id && l.sourcePort === p.id) || (l.target === device.id && l.targetPort === p.id)));
  if (
    cabled.length &&
    !confirm(
      `${cabled.length} of these ports ${cabled.length === 1 ? 'has a cable' : 'have cables'} attached (${cabled
        .slice(0, 5)
        .map((p) => p.name)
        .join(', ')}${cabled.length > 5 ? '…' : ''}). The links stay but lose their port on ${device.name}. Remove anyway?`,
    )
  )
    return false;
  useStore.getState().removePorts(device.id, [...ids]);
  return true;
}

function PortEditor({ device, ports, project, onClear }: { device: Device; ports: Port[]; project: Project; onClear: () => void }) {
  const { updatePorts } = useStore.getState();
  const ids = ports.map((p) => p.id);
  const first = ports[0];
  const same = <K extends keyof Port>(k: K) => (ports.every((p) => p[k] === first[k]) ? first[k] : undefined);
  const set = (patch: Partial<Port>) => updatePorts(device.id, ids, patch);
  const mode = same('mode');
  const trunkVlans = mode === 'trunk' ? parseVlanList(first.allowed) : null;

  return (
    <div className="inspector-body">
      <div className="panel-title">
        {ports.length === 1 ? `Port ${first.name}` : `${ports.length} ports selected`}
        <button className="link-btn" onClick={onClear}>
          Clear
        </button>
      </div>
      {ports.length > 1 && <div className="muted small">Changes apply to all selected ports. Shift-click to select a range.</div>}
      <Field label="Port type">
        <Segmented<PortKind>
          value={same('kind') ?? ('' as PortKind)}
          onChange={(kind) => set({ kind, ...(kind === 'mgmt' || kind === 'console' ? { mode: 'routed' as const } : {}) })}
          options={[
            { value: 'rj45', label: 'RJ45' },
            { value: 'sfp', label: 'SFP' },
            { value: 'qsfp', label: 'QSFP' },
            { value: 'mgmt', label: 'Mgmt' },
            { value: 'console', label: 'Con' },
          ]}
        />
      </Field>
      <Field label="Mode">
        <Segmented<PortMode>
          value={mode ?? ('' as PortMode)}
          onChange={(m) => set({ mode: m, ...(m === 'trunk' && !first.allowed ? { allowed: 'all' } : {}) })}
          options={[
            { value: 'access', label: 'Access' },
            { value: 'trunk', label: 'Trunk' },
            { value: 'routed', label: 'Routed' },
          ]}
        />
      </Field>
      {mode !== 'routed' && (
        <Field label={mode === 'trunk' ? 'Native VLAN' : 'VLAN'}>
          <div className="vlan-pills">
            {project.vlans.map((v) => (
              <button
                key={v.id}
                className={`vlan-pill ${same('vlan') === v.id ? 'on' : ''}`}
                style={{ ['--vc' as string]: v.color }}
                onClick={() => set({ vlan: v.id })}
                title={v.name}
              >
                <i />
                {v.id}
                <small>{v.name}</small>
              </button>
            ))}
          </div>
        </Field>
      )}
      {mode === 'trunk' && (
        <Field label="Allowed VLANs" hint={trunkVlans ? `${trunkVlans.size} VLAN(s)` : 'All VLANs pass'}>
          <TextInput mono value={same('allowed') ?? ''} placeholder="all or 10,20,30-40" onCommit={(allowed) => set({ allowed })} />
        </Field>
      )}
      <Field label="Admin / link status">
        <Segmented<PortStatus>
          value={same('status') ?? ('' as PortStatus)}
          onChange={(status) => set({ status })}
          options={(['up', 'down', 'disabled'] as const).map((s) => ({ value: s, label: s, color: PORT_STATUS_COLORS[s] }))}
        />
      </Field>
      <div className="field-row">
        <Field label="Speed">
          <Select<string>
            value={same('speed') ?? ''}
            onChange={(speed) => set({ speed })}
            options={[{ value: '', label: 'Mixed', disabled: true }, ...Object.keys(SPEED_COLORS).map((s) => ({ value: s, label: s }))]}
          />
        </Field>
        <Field label="PoE">
          <Segmented<'on' | 'off'>
            value={same('poe') === undefined && ports.some((p) => p.poe) ? ('' as 'on') : first.poe ? 'on' : 'off'}
            onChange={(v) => set({ poe: v === 'on' })}
            options={[
              { value: 'on', label: 'On' },
              { value: 'off', label: 'Off' },
            ]}
          />
        </Field>
      </div>
      <Field
        label="Description"
        hint={
          ports.every(isAutoDescription) ? (
            'Filled in from the cable path'
          ) : ports.some((p) => p.autoDescription === false) ? (
            <button className="link-btn" onClick={() => set({ description: '', autoDescription: undefined })}>
              <RotateCcw size={11} /> Use cable path
            </button>
          ) : undefined
        }
      >
        <TextInput
          value={same('description') ?? ''}
          placeholder="e.g. Desk 2.14"
          onCommit={(description) => set({ description, autoDescription: description ? false : undefined })}
        />
      </Field>
      {ports.length === 1 && <CablePath device={device} port={first} project={project} />}
      <button className="btn danger wide" onClick={() => removePortsConfirmed(device, ports, project) && onClear()}>
        <Trash2 size={14} /> Remove {ports.length === 1 ? 'port' : `${ports.length} ports`}
        <kbd className="btn-kbd">Del</kbd>
      </button>
    </div>
  );
}

/** The end-to-end cable run through a port, with controls to patch or unplug it. */
function CablePath({ device, port, project }: { device: Device; port: Port; project: Project }) {
  const { addLink, removeLinks, select } = useStore.getState();
  const path = tracePath(project, device.id, port.id);
  const links = linksOnPort(project.links, device.id, port.id);
  const free = links.length < portCapacity(device);
  const [target, setTarget] = useState('');
  const [targetPort, setTargetPort] = useState('');
  const usage = useMemo(() => portUsage(project.links), [project.links]);
  const targetDev = project.devices.find((d) => d.id === target);
  const others = project.devices.filter((d) => d.id !== device.id && d.ports.length > 0);
  // Offer patch points first: that's where cables usually go next
  others.sort((a, b) => Number(isPassThrough(b)) - Number(isPassThrough(a)) || a.name.localeCompare(b.name));
  const portOptions = targetDev ? targetDev.ports.filter((p) => !isPortFull(targetDev, p.id, usage)) : [];

  const connect = () => {
    if (!targetDev) return;
    const tp = targetPort || portOptions[0]?.id;
    if (!tp) return;
    addLink(device.id, targetDev.id, port.id, tp);
    select(null);
    setTarget('');
    setTargetPort('');
  };

  return (
    <div className="cable-card">
      <div className="sync-head">
        <Cable size={14} />
        <b>Cable path</b>
        <span className="muted small">{path.length > 1 ? `${path.length - 1} cable${path.length > 2 ? 's' : ''}` : 'not connected'}</span>
      </div>
      {path.length > 1 && (
        <ol className="cable-path">
          {path.map((h, i) => (
            <li key={i} className={`${h.device.id === device.id && h.port?.id === port.id ? 'here' : ''} ${isPassThrough(h.device) ? 'pass' : ''}`}>
              {i > 0 && (
                <span className="cable-seg">
                  <ChevronDown size={11} />
                  {h.via?.type}
                  {h.via?.label ? ` · ${h.via.label}` : ''}
                </span>
              )}
              <button className="cable-hop" onClick={() => (h.device.ports.length >= 2 ? useStore.setState({ portsDeviceId: h.device.id }) : select({ type: 'device', id: h.device.id }))}>
                <DeviceIcon kind={h.device.kind} size={20} radius={6} />
                <span className="strong">{h.device.name}</span>
                <span className="mono muted">{h.port?.name ?? '—'}</span>
              </button>
            </li>
          ))}
        </ol>
      )}
      {free && (
        <div className="cable-connect">
          <Select<string>
            value={target}
            onChange={(v) => {
              setTarget(v);
              setTargetPort('');
            }}
            options={[{ value: '', label: isPassThrough(device) ? 'Patch to…' : 'Connect to…' }, ...others.map((d) => ({ value: d.id, label: `${d.name} · ${KINDS[d.kind].label}` }))]}
          />
          {targetDev && (
            <Select<string>
              value={targetPort || portOptions[0]?.id || ''}
              onChange={setTargetPort}
              options={portOptions.length ? portOptions.map((p) => ({ value: p.id, label: p.name })) : [{ value: '', label: 'No free ports', disabled: true }]}
            />
          )}
          <button className="btn primary" disabled={!targetDev || !portOptions.length} onClick={connect}>
            <Cable size={13} /> Connect
          </button>
        </div>
      )}
      {links.length > 0 && (
        <button className="btn wide" onClick={() => removeLinks(links.map((l) => l.id))}>
          <Unplug size={13} /> Unplug {links.length > 1 ? 'both cables' : 'cable'} from {port.name}
        </button>
      )}
      {path.length > 1 && <div className="muted small">Ends: {[path[0], path[path.length - 1]].map(hopLabel).join(' ↔ ')}</div>}
    </div>
  );
}

function VlanManager({ project }: { project: Project }) {
  const { upsertVlan, removeVlan } = useStore.getState();
  const usage = useMemo(() => {
    const m = new Map<number, number>();
    for (const d of project.devices) for (const p of d.ports) if (p.mode === 'access') m.set(p.vlan, (m.get(p.vlan) ?? 0) + 1);
    return m;
  }, [project.devices]);
  const palette = ['#ef4444', '#f97316', '#eab308', '#22c55e', '#14b8a6', '#0ea5e9', '#6366f1', '#a855f7', '#ec4899'];
  return (
    <div className="inspector-body">
      <div className="panel-title">
        VLANs
        <button
          className="link-btn"
          onClick={() => {
            let id = 100;
            while (project.vlans.some((v) => v.id === id)) id += 10;
            upsertVlan({ id, name: `vlan${id}`, color: palette[project.vlans.length % palette.length] });
          }}
        >
          <Plus size={13} /> Add
        </button>
      </div>
      <div className="vlan-list">
        {project.vlans.map((v) => (
          <div key={v.id} className="vlan-item">
            <div className="vlan-row">
              <label className="color-swatch" style={{ background: v.color }}>
                <input type="color" value={v.color} onChange={(e) => upsertVlan({ ...v, color: e.target.value })} />
              </label>
              <TextInput
                mono
                value={String(v.id)}
                onCommit={(s) => {
                  const id = parseInt(s, 10);
                  if (id >= 1 && id <= 4094 && !project.vlans.some((x) => x.id === id)) upsertVlan({ ...v, id }, v.id);
                }}
              />
              <TextInput value={v.name} onCommit={(name) => upsertVlan({ ...v, name })} />
              <span className="vlan-usage" title="Access ports">
                {usage.get(v.id) ?? 0}
              </span>
              {v.id !== 1 ? (
                <button className="icon-btn" onClick={() => removeVlan(v.id)} title="Delete VLAN (ports move to VLAN 1)">
                  <Trash2 size={13} />
                </button>
              ) : (
                <span />
              )}
            </div>
            <div className="vlan-subnet-row">
              <TextInput
                mono
                value={v.subnet ?? ''}
                placeholder="Subnet (CIDR)"
                onCommit={(subnet) => {
                  if (subnet && !parseCidr(subnet)) return alert('Enter a subnet like 10.0.20.0/24');
                  upsertVlan({ ...v, subnet: subnet || undefined });
                }}
              />
              <TextInput mono value={v.gateway ?? ''} placeholder="Gateway" onCommit={(gateway) => upsertVlan({ ...v, gateway: gateway || undefined })} />
            </div>
          </div>
        ))}
      </div>
      <p className="muted small">Select ports on the faceplate to configure them.</p>
    </div>
  );
}

export function PortsView() {
  const project = useStore((s) => s.project);
  const portsDeviceId = useStore((s) => s.portsDeviceId);
  const { select } = useStore.getState();
  const [q, setQ] = useState('');
  const [colorBy, setColorBy] = useState<ColorBy>('vlan');
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [anchor, setAnchor] = useState<string | null>(null);
  const [showConfig, setShowConfig] = useState(false);

  const candidates = project.devices
    .filter((d) => d.ports.length >= 4 || isPassThrough(d))
    .sort((a, b) => b.ports.length - a.ports.length || a.name.localeCompare(b.name));
  const device = project.devices.find((d) => d.id === portsDeviceId) ?? candidates[0];
  const filtered = candidates.filter((d) => d.name.toLowerCase().includes(q.toLowerCase()));

  const pick = (id: string) => {
    useStore.setState({ portsDeviceId: id });
    select({ type: 'device', id });
    setSel(new Set());
    setAnchor(null);
  };

  const onPortClick = (p: Port, e: MouseEvent) => {
    if (!device) return;
    if (e.shiftKey && anchor) {
      const ids = device.ports.map((x) => x.id);
      const [a, b] = [ids.indexOf(anchor), ids.indexOf(p.id)].sort((x, y) => x - y);
      setSel(new Set(ids.slice(a, b + 1)));
      return;
    }
    if (e.metaKey || e.ctrlKey) {
      const next = new Set(sel);
      if (next.has(p.id)) next.delete(p.id);
      else next.add(p.id);
      setSel(next);
    } else {
      setSel(sel.size === 1 && sel.has(p.id) ? new Set() : new Set([p.id]));
    }
    setAnchor(p.id);
  };

  const peers = useMemo(() => (device ? peersFor(project, device) : new Map<string, Peer>()), [project, device]);
  const selectedPorts = device ? device.ports.filter((p) => sel.has(p.id)) : [];
  const vlans = new Map(project.vlans.map((v) => [v.id, v]));

  // Delete / Backspace removes the selected ports; Escape clears the selection
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input, textarea, select') || !device) return;
      if (e.key === 'Escape') setSel(new Set());
      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedPorts.length) {
        e.preventDefault();
        if (removePortsConfirmed(device, selectedPorts, project)) setSel(new Set());
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const stats = device && {
    up: device.ports.filter((p) => p.status === 'up').length,
    disabled: device.ports.filter((p) => p.status === 'disabled').length,
    poe: device.ports.filter((p) => p.poe && p.status === 'up').length,
    trunks: device.ports.filter((p) => p.mode === 'trunk').length,
  };

  return (
    <div className="ports-layout">
      <aside className="panel device-list">
        <div className="panel-title">Devices</div>
        <label className="search">
          <Search size={14} />
          <input placeholder="Filter…" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
        <div className="device-list-scroll">
          {filtered.map((d) => {
            const up = d.ports.filter((p) => p.status === 'up').length;
            return (
              <button key={d.id} className={`device-list-item ${device?.id === d.id ? 'on' : ''}`} onClick={() => pick(d.id)}>
                <DeviceIcon kind={d.kind} size={30} radius={9} />
                <div className="grow">
                  <div className="strong">{d.name}</div>
                  <div className="util-bar thin">
                    <span style={{ width: `${(up / d.ports.length) * 100}%` }} />
                  </div>
                </div>
                <small className="muted mono">
                  {up}/{d.ports.length}
                </small>
              </button>
            );
          })}
        </div>
      </aside>

      <main className="ports-main">
        {!device ? (
          <div className="empty-state">Add a switch, router or firewall to configure its ports.</div>
        ) : (
          <>
            <div className="ports-header">
              <DeviceIcon kind={device.kind} size={44} />
              <div className="grow">
                <h2>{device.name}</h2>
                <div className="muted small">
                  {device.model} · {device.ip || 'no IP'} · {KINDS[device.kind].label}
                </div>
              </div>
              {stats && (
                <div className="mini-stats">
                  <span><b>{stats.up}</b> up</span>
                  <span><b>{device.ports.length - stats.up - stats.disabled}</b> free</span>
                  <span><b>{stats.disabled}</b> disabled</span>
                  <span><b>{stats.trunks}</b> trunks</span>
                  <span><b>{stats.poe}</b> PoE</span>
                </div>
              )}
            </div>
            <div className="ports-toolbar">
              <Segmented<ColorBy>
                value={colorBy}
                onChange={setColorBy}
                options={[
                  { value: 'vlan', label: 'Color by VLAN' },
                  { value: 'status', label: 'Status' },
                  { value: 'speed', label: 'Speed' },
                ]}
              />
              <div className="grow" />
              <button className="btn" onClick={() => setSel(new Set(device.ports.map((p) => p.id)))}>
                Select all
              </button>
              {hasConfig(device) && (
                <button className="btn" onClick={() => setShowConfig(true)} title="Generate a Cisco IOS-style config from these ports">
                  <FileCode2 size={14} /> Config
                </button>
              )}
              <AddPorts device={device} />
            </div>

            <div className="faceplate-wrap">
              <Faceplate device={device} project={project} colorBy={colorBy} selected={sel} onPortClick={onPortClick} />
            </div>
            <Legend project={project} colorBy={colorBy} />

            <div className="port-table-wrap">
              <table className="port-table">
                <thead>
                  <tr>
                    <th>Port</th>
                    <th>Status</th>
                    <th>Mode</th>
                    <th>VLAN</th>
                    <th>Speed</th>
                    <th>Connected to</th>
                    <th>Description</th>
                  </tr>
                </thead>
                <tbody>
                  {device.ports.map((p) => {
                    const peer = peers.get(p.id);
                    const path = peer ? tracePath(project, device.id, p.id) : [];
                    const ends = path.filter((h, i) => i > 0 && (i === path.length - 1 || isPassThrough(device)) && h.device.id !== device.id);
                    const far = isPassThrough(device) ? [path[0], path[path.length - 1]].filter((h) => h && h.device.id !== device.id) : ends.slice(-1);
                    const via = path.slice(1, -1).filter((h) => isPassThrough(h.device));
                    const v = vlans.get(p.vlan);
                    return (
                      <tr key={p.id} className={sel.has(p.id) ? 'on' : ''} onClick={(e) => onPortClick(p, e)}>
                        <td className="mono strong">{p.name}</td>
                        <td>
                          <span className="status-pill" style={{ ['--c' as string]: PORT_STATUS_COLORS[p.status] }}>
                            {p.status}
                          </span>
                        </td>
                        <td className="cap">{p.mode}</td>
                        <td>
                          {p.mode === 'routed' ? (
                            <span className="muted">—</span>
                          ) : (
                            <span className="vlan-tag" style={{ ['--vc' as string]: v?.color ?? '#64748b' }}>
                              {p.vlan}
                              {v && <small>{v.name}</small>}
                              {p.mode === 'trunk' && <small className="muted"> +{p.allowed || 'all'}</small>}
                            </span>
                          )}
                        </td>
                        <td className="mono">{p.speed}{p.poe && <Zap size={11} className="inline-poe" />}</td>
                        <td>
                          {peer && far.length ? (
                            <span className="peer-cell">
                              {far.map((h, i) => (
                                <button
                                  key={i}
                                  className="peer-link"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    if (h.device.ports.length >= 4 || isPassThrough(h.device)) pick(h.device.id);
                                    else select({ type: 'device', id: h.device.id });
                                  }}
                                >
                                  <DeviceIcon kind={h.device.kind} size={18} radius={5} />
                                  {h.device.name}
                                  <span className="mono muted">{h.port?.name}</span>
                                </button>
                              ))}
                              {!isPassThrough(device) && via.length > 0 && (
                                <span className="via-chip" title={via.map(hopLabel).join(' → ')}>
                                  via {via.map(hopLabel).join(' → ')}
                                </span>
                              )}
                            </span>
                          ) : (
                            <span className="muted">—</span>
                          )}
                        </td>
                        <td className="muted">{p.description}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </main>

      {showConfig && device && <ConfigModal deviceId={device.id} onClose={() => setShowConfig(false)} />}
      <aside className="panel inspector">
        {device && selectedPorts.length > 0 ? (
          <PortEditor device={device} ports={selectedPorts} project={project} onClear={() => setSel(new Set())} />
        ) : (
          <VlanManager project={project} />
        )}
      </aside>
    </div>
  );
}
