import { ArrowRight, Cable, CircleCheck, Scan, Trash2, TriangleAlert } from 'lucide-react';
import { AREA_KINDS, areaColor, areaMembers, areaVlan, boundsFor, ipInSubnet, parseCidr, planVlanSync, subnetSize } from '../areas';
import { useStore } from '../store';
import type { Area, AreaKind, Project } from '../types';
import { DeviceIcon } from './DeviceIcon';
import { Field, Segmented, Select, TextInput } from './fields';

export function AreaInspector({ area: a, project }: { area: Area; project: Project }) {
  const { updateArea, removeAreas, upsertVlan, select } = useStore.getState();
  const vlan = areaVlan(project, a);
  const members = areaMembers(project, a);
  const color = areaColor(project, a);
  const Icon = AREA_KINDS[a.kind].icon;
  const outside = vlan?.subnet ? members.filter((d) => d.ip && ipInSubnet(d.ip, vlan.subnet) === false) : [];
  const size = subnetSize(vlan?.subnet);
  const used = vlan?.subnet ? project.devices.filter((d) => d.ip && ipInSubnet(d.ip, vlan.subnet)).length : 0;

  const linkVlan = (id: number | '' | 'new') => {
    if (id === '') return updateArea(a.id, { vlanId: undefined, kind: a.kind === 'vlan' ? 'zone' : a.kind, color });
    if (id === 'new') {
      let n = 100;
      while (project.vlans.some((v) => v.id === n)) n += 10;
      upsertVlan({ id: n, name: a.name, color: a.color });
      return updateArea(a.id, { vlanId: n, kind: 'vlan' });
    }
    updateArea(a.id, { vlanId: id, kind: 'vlan' });
  };

  return (
    <div className="inspector-body">
      <div className="inspector-head">
        <div className="area-icon" style={{ ['--ac' as string]: color }}>
          <Icon size={22} />
        </div>
        <div>
          <div className="inspector-name">{a.name}</div>
          <div className="muted small">
            {vlan ? `VLAN ${vlan.id}` : AREA_KINDS[a.kind].label} · {members.length} device{members.length === 1 ? '' : 's'}
          </div>
        </div>
      </div>

      <Field label="Name">
        <TextInput value={a.name} onCommit={(name) => updateArea(a.id, { name })} />
      </Field>
      <Field label="Type">
        <Segmented<AreaKind>
          value={a.kind}
          onChange={(kind) => updateArea(a.id, { kind, ...(kind !== 'vlan' ? { vlanId: undefined, color } : {}) })}
          options={(Object.keys(AREA_KINDS) as AreaKind[]).map((k) => ({ value: k, label: AREA_KINDS[k].label }))}
        />
      </Field>

      {a.kind === 'vlan' && (
        <Field label="VLAN">
          <Select<number | '' | 'new'>
            value={a.vlanId ?? ''}
            onChange={linkVlan}
            options={[
              { value: '', label: '— Not linked —' },
              ...project.vlans.map((v) => ({ value: v.id, label: `${v.id} · ${v.name}` })),
              { value: 'new', label: '+ New VLAN from this area' },
            ]}
          />
        </Field>
      )}

      {vlan ? (
        <div className="vlan-card" style={{ ['--ac' as string]: vlan.color }}>
          <div className="field-row">
            <Field label="Subnet" hint={size !== null ? `${used} of ${size} host addresses in use` : 'CIDR, e.g. 10.0.20.0/24'}>
              <TextInput
                mono
                value={vlan.subnet ?? ''}
                placeholder="10.0.20.0/24"
                onCommit={(subnet) => {
                  if (subnet && !parseCidr(subnet)) return alert('Enter a subnet like 10.0.20.0/24');
                  upsertVlan({ ...vlan, subnet: subnet || undefined });
                }}
              />
            </Field>
            <Field label="Gateway">
              <TextInput mono value={vlan.gateway ?? ''} placeholder="10.0.20.1" onCommit={(gateway) => upsertVlan({ ...vlan, gateway: gateway || undefined })} />
            </Field>
          </div>
          {size !== null && (
            <div className="util-bar thin">
              <span style={{ width: `${Math.min(100, (used / Math.max(1, size)) * 100)}%`, background: vlan.color }} />
            </div>
          )}
          <Field label="Color" hint="Shared with the VLAN everywhere (ports, legend)">
            <ColorRow value={vlan.color} onChange={(c) => upsertVlan({ ...vlan, color: c })} />
          </Field>
        </div>
      ) : (
        <Field label="Color">
          <ColorRow value={a.color} onChange={(c) => updateArea(a.id, { color: c })} />
        </Field>
      )}

      {vlan && <PortSync area={a} project={project} />}

      {outside.length > 0 && (
        <div className="warn-box">
          <TriangleAlert size={14} />
          <div>
            <b>{outside.length} device{outside.length > 1 ? 's' : ''} outside {vlan!.subnet}</b>
            <div className="small">{outside.map((d) => `${d.name} (${d.ip})`).join(', ')}</div>
          </div>
        </div>
      )}

      <div className="section-title">Devices in this area</div>
      <div className="inventory">
        {members.map((d) => {
          const bad = outside.includes(d);
          return (
            <button key={d.id} className="inventory-row clickable" onClick={() => select({ type: 'device', id: d.id })}>
              <DeviceIcon kind={d.kind} size={24} radius={7} />
              <span>{d.name}</span>
              <b className={`mono small ${bad ? 'warn-text' : 'muted'}`}>{d.ip || '—'}</b>
            </button>
          );
        })}
        {!members.length && <div className="muted small">Drag devices into the area on the canvas to add them.</div>}
      </div>

      <Field label="Notes">
        <TextInput multiline value={a.notes ?? ''} placeholder="Purpose, ACLs, DHCP scope…" onCommit={(notes) => updateArea(a.id, { notes })} />
      </Field>

      <div className="row-actions">
        <button
          className="btn grow-btn"
          disabled={!members.length}
          onClick={() => {
            const b = boundsFor(members);
            if (b) updateArea(a.id, b);
          }}
          title="Shrink or grow the area to wrap its devices"
        >
          <Scan size={14} /> Fit to devices
        </button>
        <button className="btn danger" onClick={() => removeAreas([a.id])} title="Delete area (devices are kept)">
          <Trash2 size={14} />
        </button>
      </div>
    </div>
  );
}

const SWATCHES = ['#ef4444', '#f97316', '#eab308', '#84cc16', '#10b981', '#06b6d4', '#3b82f6', '#6366f1', '#a855f7', '#ec4899', '#94a3b8'];

function ColorRow({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  return (
    <div className="color-row">
      {SWATCHES.map((c) => (
        <button key={c} className={`swatch ${c === value ? 'on' : ''}`} style={{ background: c }} onClick={() => onChange(c)} title={c} />
      ))}
      <label className="swatch custom" style={{ background: value }} title="Custom color">
        <input type="color" value={value} onChange={(e) => onChange(e.target.value)} />
      </label>
    </div>
  );
}

/** Preview and apply the switch-port changes that put every member on the area's VLAN. */
function PortSync({ area, project }: { area: Area; project: Project }) {
  const { applyPortPatches, openPorts } = useStore.getState();
  const plan = planVlanSync(project, area);
  if (!plan) return null;
  const { vlan, changes, inSync, skipped } = plan;
  const total = changes.length + inSync.length;
  return (
    <div className="sync-card" style={{ ['--ac' as string]: vlan.color }}>
      <div className="sync-head">
        <Cable size={14} />
        <b>Switch ports</b>
        <span className="muted small">
          {inSync.length}/{total} on VLAN {vlan.id}
        </span>
      </div>
      {total === 0 && <div className="muted small">No device in this area is cabled to a switch yet.</div>}
      {total > 0 && changes.length === 0 && (
        <div className="sync-ok">
          <CircleCheck size={14} /> All {total} switch port{total > 1 ? 's' : ''} carry VLAN {vlan.id}
        </div>
      )}
      {changes.length > 0 && (
        <>
          <div className="sync-list">
            {changes.map((c) => (
              <button key={c.portId} className="sync-row" onClick={() => openPorts(c.switchId)} title="Open this switch in the Ports view">
                <span className="mono strong">
                  {c.switchName} {c.portName}
                </span>
                <span className="muted small">→ {c.memberName}</span>
                <span className="sync-diff">
                  <span className="mono">{c.from}</span>
                  <ArrowRight size={11} />
                  <span className="mono strong">{c.to}</span>
                </span>
              </button>
            ))}
          </div>
          <button
            className="btn primary wide"
            onClick={() => applyPortPatches(changes.map((c) => ({ deviceId: c.switchId, portId: c.portId, patch: c.patch })))}
          >
            <Cable size={14} /> Sync {changes.length} port{changes.length > 1 ? 's' : ''} to VLAN {vlan.id}
          </button>
        </>
      )}
      {skipped.length > 0 && (
        <details className="sync-skipped">
          <summary>
            {skipped.length} device{skipped.length > 1 ? 's' : ''} not synced
          </summary>
          {skipped.map((x, i) => (
            <div key={i} className="small">
              <b>{x.name}</b> <span className="muted">· {x.reason}</span>
            </div>
          ))}
        </details>
      )}
    </div>
  );
}
