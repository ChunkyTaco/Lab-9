import { ArrowLeftRight, ArrowRight, Copy, EthernetPort, Server, Trash2, TriangleAlert } from 'lucide-react';
import { AREA_KINDS, areaColor, areaVlan, areasForDevice, ipInSubnet, vlanForIp } from '../areas';
import { AreaInspector } from './AreaInspector';
import { KINDS, LINK_STYLES, STATUS_COLORS, isPassThrough, shownOnTopology } from '../catalog';
import { hopLabel, isPortFull, portUsage, tracePath } from '../cabling';
import { nextFreeIp, suggestedVlan } from '../ipam';
import { rackFits, useStore } from '../store';
import type { Device, DeviceStatus, Link, LinkType, Project, Rack } from '../types';
import { DeviceIcon } from './DeviceIcon';
import { PowerPanel, RackPowerPanel } from './PowerPanel';
import { Field, Segmented, Select, TextInput } from './fields';

const SPEEDS = ['100M', '1G', '2.5G', '5G', '10G', '25G', '40G', '100G', 'Wi-Fi 6', 'Wi-Fi 7', 'IPsec', 'WireGuard'];

export function Inspector() {
  const project = useStore((s) => s.project);
  const selection = useStore((s) => s.selection);

  let body;
  if (selection?.type === 'device') {
    const d = project.devices.find((x) => x.id === selection.id);
    body = d ? <DeviceInspector device={d} project={project} /> : null;
  } else if (selection?.type === 'link') {
    const l = project.links.find((x) => x.id === selection.id);
    body = l ? <LinkInspector link={l} project={project} /> : null;
  } else if (selection?.type === 'rack') {
    const r = project.racks.find((x) => x.id === selection.id);
    body = r ? <RackInspector rack={r} project={project} /> : null;
  } else if (selection?.type === 'area') {
    const a = project.areas.find((x) => x.id === selection.id);
    body = a ? <AreaInspector area={a} project={project} /> : null;
  }
  return <aside className="inspector panel">{body ?? <ProjectOverview project={project} />}</aside>;
}

function ProjectOverview({ project }: { project: Project }) {
  const { setProjectName } = useStore.getState();
  const byKind = Object.entries(
    project.devices.reduce<Record<string, number>>((acc, d) => ((acc[d.kind] = (acc[d.kind] ?? 0) + 1), acc), {}),
  ).sort((a, b) => b[1] - a[1]);
  const ports = project.devices.flatMap((d) => d.ports);
  const up = ports.filter((p) => p.status === 'up').length;
  const status = (s: DeviceStatus) => project.devices.filter((d) => d.status === s).length;
  return (
    <div className="inspector-body">
      <div className="panel-title">Project</div>
      <Field label="Name">
        <TextInput value={project.name} onCommit={setProjectName} />
      </Field>
      <div className="stat-grid">
        <Stat label="Devices" value={project.devices.length} />
        <Stat label="Links" value={project.links.length} />
        <Stat label="Racks" value={project.racks.length} />
        <Stat label="Ports in use" value={`${up}/${ports.length}`} />
        <Stat label="VLANs" value={project.vlans.length} />
        <Stat label="Areas" value={project.areas.length} />
      </div>
      <div className="health">
        {(['online', 'warning', 'offline'] as const).map((s) => (
          <div key={s} className="health-row">
            <span className="status-dot static" style={{ background: STATUS_COLORS[s] }} />
            <span className="cap">{s}</span>
            <span className="health-bar">
              <span style={{ width: `${(status(s) / Math.max(1, project.devices.length)) * 100}%`, background: STATUS_COLORS[s] }} />
            </span>
            <b>{status(s)}</b>
          </div>
        ))}
      </div>
      <div className="section-title">Inventory</div>
      <div className="inventory">
        {byKind.map(([k, n]) => (
          <div key={k} className="inventory-row">
            <DeviceIcon kind={k as Device['kind']} size={24} radius={7} />
            <span>{KINDS[k as Device['kind']].label}</span>
            <b>{n}</b>
          </div>
        ))}
      </div>
      <p className="muted small">Select a device, link or rack to edit it.</p>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="stat">
      <div className="stat-value">{value}</div>
      <div className="stat-label">{label}</div>
    </div>
  );
}

function DeviceInspector({ device: d, project }: { device: Device; project: Project }) {
  const { updateDevice, removeDevices, duplicateDevice, openPorts, placeInRack, unrack, select } = useStore.getState();
  const meta = KINDS[d.kind];
  const links = project.links.filter((l) => l.source === d.id || l.target === d.id);
  const devs = new Map(project.devices.map((x) => [x.id, x]));
  const rack = d.rack ? project.racks.find((r) => r.id === d.rack!.rackId) : undefined;

  const firstFreeU = (r: Rack) => {
    for (let u = r.heightU - Math.max(1, d.heightU) + 1; u >= 1; u--) if (rackFits(project, r.id, u, d.heightU, d.id)) return u;
    return null;
  };

  return (
    <div className="inspector-body">
      <div className="inspector-head">
        <DeviceIcon kind={d.kind} size={46} />
        <div>
          <div className="inspector-name">{d.name}</div>
          <div className="muted small">{meta.label}</div>
        </div>
      </div>
      <div className="row-actions">
        {d.ports.length > 0 && (
          <button className="btn grow-btn" onClick={() => openPorts(d.id)}>
            <EthernetPort size={14} /> Ports
          </button>
        )}
        <button className="btn" onClick={() => duplicateDevice(d.id)} title="Duplicate">
          <Copy size={14} />
        </button>
        <button className="btn danger" onClick={() => removeDevices([d.id])} title="Delete">
          <Trash2 size={14} />
        </button>
      </div>

      <Field label="Hostname">
        <TextInput value={d.name} onCommit={(name) => updateDevice(d.id, { name })} />
      </Field>
      <div className="field-row">
        <Field label="IP address">
          <TextInput mono value={d.ip} placeholder="10.0.0.1" onCommit={(ip) => updateDevice(d.id, { ip })} />
        </Field>
        <Field label="Model">
          <TextInput value={d.model} onCommit={(model) => updateDevice(d.id, { model })} />
        </Field>
      </div>
      <IpHelper device={d} project={project} />
      <DeviceAreas device={d} project={project} />
      <Field
        label="Topology"
        hint={
          d.hideOnTopology === undefined && !shownOnTopology(d, project.links)
            ? `${meta.label}s are hidden by default. Its rack, ports and cables are unaffected.`
            : 'Hiding only removes it from the topology canvas; rack, ports and cables are unaffected.'
        }
      >
        <Segmented<'shown' | 'hidden'>
          value={shownOnTopology(d, project.links) ? 'shown' : 'hidden'}
          onChange={(v) => updateDevice(d.id, { hideOnTopology: v === 'hidden' })}
          options={[
            { value: 'shown', label: 'Shown' },
            { value: 'hidden', label: 'Hidden' },
          ]}
        />
      </Field>
      <Field label="Status">
        <Segmented<DeviceStatus>
          value={d.status}
          onChange={(status) => updateDevice(d.id, { status })}
          options={(['online', 'warning', 'offline'] as const).map((s) => ({ value: s, label: s, color: STATUS_COLORS[s] }))}
        />
      </Field>

      {meta.rackable && (
        <>
          <div className="section-title">
            <Server size={13} /> Rack placement
          </div>
          <div className="field-row">
            <Field label="Rack">
              <Select<string>
                value={d.rack?.rackId ?? ''}
                onChange={(rid) => {
                  if (!rid) return unrack(d.id);
                  const r = project.racks.find((x) => x.id === rid)!;
                  const u = firstFreeU(r);
                  if (u) placeInRack(d.id, rid, u);
                  else alert(`No ${d.heightU}U gap free in ${r.name}`);
                }}
                options={[
                  { value: '', label: '— Not racked —' },
                  ...project.racks.map((r) => ({ value: r.id, label: r.name })),
                ]}
              />
            </Field>
            <Field label="Height (U)">
              <Select<number>
                value={Math.max(1, d.heightU)}
                onChange={(h) => {
                  if (d.rack && !rackFits(project, d.rack.rackId, d.rack.u, h, d.id)) return alert('Not enough space at this position');
                  updateDevice(d.id, { heightU: h });
                }}
                options={[1, 2, 3, 4, 5, 6, 8, 10].map((n) => ({ value: n, label: `${n}U` }))}
              />
            </Field>
          </div>
          {rack && d.rack && (
            <Field label="Position" hint={`Occupies U${d.rack.u}${d.heightU > 1 ? `–U${d.rack.u + d.heightU - 1}` : ''} in ${rack.name}`}>
              <Select<number>
                value={d.rack.u}
                onChange={(u) => placeInRack(d.id, rack.id, u)}
                options={Array.from({ length: rack.heightU - Math.max(1, d.heightU) + 1 }, (_, i) => rack.heightU - Math.max(1, d.heightU) + 1 - i).map((u) => ({
                  value: u,
                  label: `U${u}`,
                  disabled: !rackFits(project, rack.id, u, d.heightU, d.id),
                }))}
              />
            </Field>
          )}
        </>
      )}

      <div className="section-title">
        <ArrowLeftRight size={13} /> Connections ({links.length})
      </div>
      <div className="conn-list">
        {links.length === 0 && <div className="muted small">No links yet. Drag from this device's edge on the canvas.</div>}
        {links.map((l) => {
          const mine = l.source === d.id ? l.sourcePort : l.targetPort;
          const otherId = l.source === d.id ? l.target : l.source;
          const theirs = l.source === d.id ? l.targetPort : l.sourcePort;
          const other = devs.get(otherId);
          return (
            <button key={l.id} className="conn" onClick={() => select({ type: 'link', id: l.id })}>
              <span className="conn-line" style={{ background: LINK_STYLES[l.type].color }} />
              <span className="mono">{d.ports.find((p) => p.id === mine)?.name ?? '—'}</span>
              <span className="muted">→</span>
              <span className="conn-target">
                {other?.name}
                <span className="mono muted"> {other?.ports.find((p) => p.id === theirs)?.name ?? ''}</span>
              </span>
              <span className="conn-speed">{l.speed}</span>
            </button>
          );
        })}
      </div>

      <PowerPanel device={d} project={project} />
      <Field label="Notes">
        <TextInput multiline value={d.notes} placeholder="Serial, warranty, owner…" onCommit={(notes) => updateDevice(d.id, { notes })} />
      </Field>
    </div>
  );
}

function LinkInspector({ link: l, project }: { link: Link; project: Project }) {
  const { updateLink, removeLinks, select } = useStore.getState();
  const s = project.devices.find((d) => d.id === l.source);
  const t = project.devices.find((d) => d.id === l.target);
  if (!s || !t) return null;
  const used = portUsage(project.links.filter((x) => x.id !== l.id));
  const portOpts = (d: Device) => [
    { value: '', label: '— unassigned —' },
    ...d.ports.map((p) => {
      const full = isPortFull(d, p.id, used);
      return { value: p.id, label: `${p.name}  (${p.speed}${full ? ', in use' : ''})`, disabled: full };
    }),
  ];
  const end = (d: Device, port: string | undefined, key: 'sourcePort' | 'targetPort') => (
    <div className="link-end">
      <button className="link-end-dev" onClick={() => select({ type: 'device', id: d.id })}>
        <DeviceIcon kind={d.kind} size={30} radius={9} />
        <div>
          <div className="strong">{d.name}</div>
          <div className="muted small mono">{d.ip}</div>
        </div>
      </button>
      <Select<string> value={port ?? ''} options={portOpts(d)} onChange={(v) => updateLink(l.id, { [key]: v || undefined })} />
    </div>
  );
  return (
    <div className="inspector-body">
      <div className="panel-title">Link</div>
      {end(s, l.sourcePort, 'sourcePort')}
      <div className="link-mid" style={{ ['--c' as string]: LINK_STYLES[l.type].color }}>
        <span />
        {l.speed}
        <span />
      </div>
      {end(t, l.targetPort, 'targetPort')}
      {(isPassThrough(s) || isPassThrough(t)) && l.sourcePort && <LinkTrace project={project} deviceId={l.source} portId={l.sourcePort} />}
      <Field label="Medium">
        <Segmented<LinkType>
          value={l.type}
          onChange={(type) => updateLink(l.id, { type })}
          options={(Object.keys(LINK_STYLES) as LinkType[]).map((k) => ({
            value: k,
            label: LINK_STYLES[k].label.split(' ')[0],
            color: LINK_STYLES[k].color,
          }))}
        />
      </Field>
      <div className="field-row">
        <Field label="Speed">
          <Select<string>
            value={l.speed}
            onChange={(speed) => updateLink(l.id, { speed })}
            options={[...new Set([l.speed, ...SPEEDS])].map((x) => ({ value: x, label: x }))}
          />
        </Field>
        <Field label="Label">
          <TextInput value={l.label ?? ''} placeholder="e.g. Uplink" onCommit={(label) => updateLink(l.id, { label: label || undefined })} />
        </Field>
      </div>
      <button className="btn danger wide" onClick={() => removeLinks([l.id])}>
        <Trash2 size={14} /> Delete link
      </button>
    </div>
  );
}

/** Full end-to-end run for a cable that touches a patch panel or wall jack. */
function LinkTrace({ project, deviceId, portId }: { project: Project; deviceId: string; portId: string }) {
  const full = tracePath(project, deviceId, portId);
  return (
    <div className="trace-box">
      <div className="field-label">Full cable run</div>
      <div className="trace-line">
        {full.map((h, i) => (
          <span key={i} className={isPassThrough(h.device) ? 'trace-hop pass' : 'trace-hop'}>
            {i > 0 && <ArrowRight size={11} />}
            {hopLabel(h)}
          </span>
        ))}
      </div>
    </div>
  );
}

function RackInspector({ rack, project }: { rack: Rack; project: Project }) {
  const { updateRack, removeRack, select } = useStore.getState();
  const devices = project.devices.filter((d) => d.rack?.rackId === rack.id).sort((a, b) => b.rack!.u - a.rack!.u);
  const used = devices.reduce((s, d) => s + Math.max(1, d.heightU), 0);
  const minHeight = Math.max(1, ...devices.map((d) => d.rack!.u + Math.max(1, d.heightU) - 1));
  return (
    <div className="inspector-body">
      <div className="panel-title">Rack</div>
      <Field label="Name">
        <TextInput value={rack.name} onCommit={(name) => updateRack(rack.id, { name })} />
      </Field>
      <div className="field-row">
        <Field label="Height">
          <Select<number>
            value={rack.heightU}
            onChange={(heightU) => updateRack(rack.id, { heightU })}
            options={[6, 9, 12, 18, 24, 27, 32, 36, 42, 45, 48].map((n) => ({ value: n, label: `${n}U`, disabled: n < minHeight }))}
          />
        </Field>
        <Field label="Location">
          <TextInput value={rack.location} placeholder="Room / row" onCommit={(location) => updateRack(rack.id, { location })} />
        </Field>
      </div>
      <div className="util">
        <div className="util-head">
          <span>Utilization</span>
          <b>
            {used}U / {rack.heightU}U · {Math.round((used / rack.heightU) * 100)}%
          </b>
        </div>
        <div className="util-bar">
          <span style={{ width: `${(used / rack.heightU) * 100}%` }} />
        </div>
      </div>
      <div className="section-title">Contents</div>
      <div className="inventory">
        {devices.map((d) => (
          <button key={d.id} className="inventory-row clickable" onClick={() => select({ type: 'device', id: d.id })}>
            <DeviceIcon kind={d.kind} size={24} radius={7} />
            <span>{d.name}</span>
            <b className="mono">U{d.rack!.u}</b>
          </button>
        ))}
        {!devices.length && <div className="muted small">Empty rack. Drag devices into it.</div>}
      </div>
      <RackPowerPanel rack={rack} project={project} />
      <button className="btn danger wide" onClick={() => removeRack(rack.id)}>
        <Trash2 size={14} /> Delete rack
      </button>
    </div>
  );
}

/** Duplicate-address warning and a one-click next free address. */
function IpHelper({ device: d, project }: { device: Device; project: Project }) {
  const { updateDevice, setView } = useStore.getState();
  if (d.kind === 'cloud' || isPassThrough(d) || d.kind === 'pdu') return null;
  const dupes = d.ip ? project.devices.filter((x) => x.id !== d.id && x.ip?.trim() === d.ip.trim()) : [];
  const vlan = (d.ip ? vlanForIp(project.vlans, d.ip) : undefined) ?? suggestedVlan(project, d);
  const next = vlan ? nextFreeIp(project, vlan.id) : null;
  if (!dupes.length && (d.ip || !next)) return null;
  return (
    <div className="ip-helper">
      {dupes.length > 0 && (
        <div className="ip-dupe">
          <TriangleAlert size={12} /> {d.ip} is also used by {dupes.map((x) => x.name).join(', ')}
        </div>
      )}
      {next && (dupes.length > 0 || !d.ip) && (
        <div className="ip-suggest">
          <span className="muted small">
            Next free in VLAN {vlan!.id}: <b className="mono">{next}</b>
          </span>
          <button className="link-btn" onClick={() => updateDevice(d.id, { ip: next })}>
            Use it
          </button>
          <button className="link-btn" onClick={() => setView('addressing')}>
            Plan
          </button>
        </div>
      )}
    </div>
  );
}

/** Area chips and subnet checks for a device. */
function DeviceAreas({ device: d, project }: { device: Device; project: Project }) {
  const { select } = useStore.getState();
  const areas = areasForDevice(project, d);
  const subnetVlan = d.ip ? vlanForIp(project.vlans, d.ip) : undefined;
  const conflicts = areas.filter((a) => {
    const v = areaVlan(project, a);
    return v?.subnet && d.ip && ipInSubnet(d.ip, v.subnet) === false;
  });
  if (!areas.length && !subnetVlan) return null;
  return (
    <div className="device-areas">
      {areas.map((a) => {
        const Icon = AREA_KINDS[a.kind].icon;
        return (
          <button key={a.id} className="area-chip" style={{ ['--ac' as string]: areaColor(project, a) }} onClick={() => select({ type: 'area', id: a.id })}>
            <Icon size={11} />
            {a.name}
          </button>
        );
      })}
      {subnetVlan && !areas.some((a) => a.vlanId === subnetVlan.id) && (
        <span className="muted small">
          IP is in VLAN {subnetVlan.id} ({subnetVlan.name}) subnet
        </span>
      )}
      {conflicts.map((a) => (
        <span key={a.id} className="warn-line">
          <TriangleAlert size={12} /> {d.ip} is outside {areaVlan(project, a)!.subnet} ({a.name})
        </span>
      ))}
    </div>
  );
}
