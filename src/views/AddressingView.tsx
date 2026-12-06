import { Copy, Network, TriangleAlert } from 'lucide-react';
import { useMemo, useState } from 'react';
import { parseCidr } from '../areas';
import { KINDS } from '../catalog';
import { DeviceIcon } from '../components/DeviceIcon';
import { Field, Select, TextInput } from '../components/fields';
import { cellKind, intToIp, ipIssues, parseRange, planSubnet, type CellKind, type SubnetPlan } from '../ipam';
import { useStore } from '../store';
import type { Device, Project, Vlan } from '../types';

/** Largest subnet drawn as a grid of cells (a /22 is 1024 cells). */
const GRID_MAX_BITS = 22;

const CELL_LABELS: Record<CellKind, string> = {
  network: 'Network',
  broadcast: 'Broadcast',
  gateway: 'Gateway',
  device: 'Assigned',
  duplicate: 'Duplicate',
  dhcp: 'DHCP pool',
  free: 'Free',
};

export function AddressingView() {
  const project = useStore((s) => s.project);
  const planned = project.vlans.filter((v) => parseCidr(v.subnet));
  const [vlanId, setVlanId] = useState<number | null>(null);
  const [cell, setCell] = useState<number | null>(null);
  const vlan = planned.find((v) => v.id === vlanId) ?? planned[0];
  const plan = useMemo(() => (vlan ? planSubnet(project, vlan) : null), [project, vlan]);
  const issues = useMemo(() => ipIssues(project), [project]);

  return (
    <div className="ip-layout">
      <aside className="panel device-list">
        <div className="panel-title">Subnets</div>
        <div className="device-list-scroll">
          {planned.map((v) => {
            const p = planSubnet(project, v)!;
            const pct = (p.used / Math.max(1, p.hosts)) * 100;
            return (
              <button
                key={v.id}
                className={`device-list-item ${vlan?.id === v.id ? 'on' : ''}`}
                onClick={() => {
                  setVlanId(v.id);
                  setCell(null);
                }}
              >
                <span className="vlan-badge" style={{ ['--vc' as string]: v.color }}>
                  {v.id}
                </span>
                <div className="grow">
                  <div className="strong">{v.name}</div>
                  <div className="mono muted small">{v.subnet}</div>
                  <div className="util-bar thin">
                    <span style={{ width: `${Math.max(pct, p.used ? 2 : 0)}%`, background: v.color }} />
                  </div>
                </div>
                <small className="muted mono">
                  {p.used}/{p.hosts}
                </small>
              </button>
            );
          })}
          {!planned.length && <div className="muted small">Give a VLAN a subnet (Ports view → VLANs) to plan its addresses.</div>}
        </div>
        {project.vlans.length > planned.length && (
          <div className="muted small ip-unplanned">
            No subnet: {project.vlans.filter((v) => !parseCidr(v.subnet)).map((v) => v.id).join(', ')}
          </div>
        )}
      </aside>

      <main className="ports-main ip-main">
        {issues.length > 0 && (
          <div className="warn-box ip-issues">
            <TriangleAlert size={15} />
            <div>
              <b>
                {issues.length} addressing issue{issues.length > 1 ? 's' : ''}
              </b>
              <ul>
                {issues.slice(0, 8).map((i, k) => (
                  <li key={k} className={`small issue-${i.kind}`}>
                    {i.text}
                  </li>
                ))}
                {issues.length > 8 && <li className="small muted">…and {issues.length - 8} more</li>}
              </ul>
            </div>
          </div>
        )}
        {!vlan || !plan ? (
          <div className="empty-state">No VLAN has a subnet yet.</div>
        ) : (
          <SubnetDetail vlan={vlan} plan={plan} cell={cell} setCell={setCell} />
        )}
      </main>

      <aside className="panel inspector">
        {plan && cell !== null ? <CellPanel project={project} plan={plan} n={cell} onClose={() => setCell(null)} /> : vlan && <SubnetSettings vlan={vlan} plan={plan} />}
      </aside>
    </div>
  );
}

function SubnetDetail({ vlan, plan, cell, setCell }: { vlan: Vlan; plan: SubnetPlan; cell: number | null; setCell: (n: number | null) => void }) {
  const { select } = useStore.getState();
  const { range } = plan;
  const assigned = [...plan.byIp.entries()].sort((a, b) => a[0] - b[0]);
  const gridable = range.bits >= GRID_MAX_BITS;
  const cells: number[] = [];
  if (gridable) for (let n = range.network; n <= range.broadcast; n++) cells.push(n);
  const kinds: CellKind[] = ['gateway', 'device', 'duplicate', 'dhcp', 'free', 'network'];

  return (
    <>
      <div className="ports-header">
        <span className="vlan-badge lg" style={{ ['--vc' as string]: vlan.color }}>
          {vlan.id}
        </span>
        <div className="grow">
          <h2>
            {vlan.name} <span className="mono muted">{vlan.subnet}</span>
          </h2>
          <div className="muted small mono">
            {intToIp(range.first)} – {intToIp(range.last)} · gateway {vlan.gateway || '—'} · DHCP {vlan.dhcp || '—'}
          </div>
        </div>
        <div className="mini-stats">
          <span>
            <b>{plan.hosts}</b> hosts
          </span>
          <span>
            <b>{plan.used}</b> used
          </span>
          <span>
            <b>{plan.dhcpSize}</b> DHCP
          </span>
          <span>
            <b>{plan.free}</b> free
          </span>
        </div>
      </div>
      <div className="ports-toolbar">
        <div className="next-free">
          Next free
          <b className="mono">{plan.nextFree ?? 'none'}</b>
          {plan.nextFree && (
            <button className="icon-btn" title="Copy" onClick={() => navigator.clipboard?.writeText(plan.nextFree!)}>
              <Copy size={13} />
            </button>
          )}
        </div>
        <div className="grow" />
        <div className="legend">
          {kinds.map((k) => (
            <span key={k} className="legend-item">
              <i className={`ip-swatch ${k}`} style={{ ['--vc' as string]: vlan.color }} />
              {CELL_LABELS[k]}
            </span>
          ))}
        </div>
      </div>

      {gridable ? (
        <div className={`ip-grid ${range.bits >= 25 ? 'big' : ''}`}>
          {cells.map((n) => {
            const k = cellKind(plan, n);
            const devs = plan.byIp.get(n);
            return (
              <button
                key={n}
                className={`ip-cell ${k} ${cell === n ? 'on' : ''}`}
                style={{ ['--vc' as string]: vlan.color }}
                title={`${intToIp(n)} · ${devs ? devs.map((d) => d.name).join(', ') : CELL_LABELS[k]}`}
                onClick={() => setCell(cell === n ? null : n)}
              >
                {n % 256}
              </button>
            );
          })}
        </div>
      ) : (
        <div className="muted small">This subnet is too large to draw. Assigned addresses are listed below.</div>
      )}

      <div className="port-table-wrap">
        <table className="port-table">
          <thead>
            <tr>
              <th>Address</th>
              <th>Device</th>
              <th>Type</th>
              <th>Role</th>
            </tr>
          </thead>
          <tbody>
            {plan.gateway !== null && !plan.byIp.has(plan.gateway) && (
              <tr>
                <td className="mono strong">{intToIp(plan.gateway)}</td>
                <td className="muted">— not on the diagram —</td>
                <td />
                <td>Gateway</td>
              </tr>
            )}
            {assigned.flatMap(([n, ds]) =>
              ds.map((d) => {
                const k = cellKind(plan, n);
                return (
                  <tr key={`${n}-${d.id}`} className={cell === n ? 'on' : ''} onClick={() => setCell(n)}>
                    <td className="mono strong">{intToIp(n)}</td>
                    <td>
                      <button
                        className="peer-link"
                        onClick={(e) => {
                          e.stopPropagation();
                          select({ type: 'device', id: d.id });
                          setCell(n);
                        }}
                      >
                        <DeviceIcon kind={d.kind} size={18} radius={5} />
                        {d.name}
                      </button>
                    </td>
                    <td className="muted">{KINDS[d.kind].label}</td>
                    <td>
                      {k === 'duplicate' ? (
                        <span className="status-pill" style={{ ['--c' as string]: '#ef4444' }}>
                          duplicate
                        </span>
                      ) : k === 'gateway' ? (
                        'Gateway'
                      ) : plan.dhcp && n >= plan.dhcp.start && n <= plan.dhcp.end ? (
                        <span className="warn-text">Static in DHCP pool</span>
                      ) : (
                        'Static'
                      )}
                    </td>
                  </tr>
                );
              }),
            )}
            {!assigned.length && (
              <tr>
                <td colSpan={4} className="muted">
                  Nothing assigned yet. Next free address is {plan.nextFree ?? '—'}.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}

function SubnetSettings({ vlan, plan }: { vlan: Vlan; plan: SubnetPlan | null }) {
  const { upsertVlan } = useStore.getState();
  return (
    <div className="inspector-body">
      <div className="panel-title">
        <span>
          <Network size={14} /> VLAN {vlan.id} addressing
        </span>
      </div>
      <Field label="Subnet">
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
      <Field label="DHCP pool" hint={plan?.dhcp ? `${plan.dhcp.end - plan.dhcp.start + 1} addresses handed out by DHCP` : 'Start–end, e.g. 10.0.20.100-10.0.20.199'}>
        <TextInput
          mono
          value={vlan.dhcp ?? ''}
          placeholder="10.0.20.100-199"
          onCommit={(dhcp) => {
            const r = parseRange(dhcp);
            if (dhcp && !r) return alert('Enter a range like 10.0.20.100-10.0.20.199');
            upsertVlan({ ...vlan, dhcp: r ? `${intToIp(r.start)}-${intToIp(r.end)}` : undefined });
          }}
        />
      </Field>
      <p className="muted small">Click an address in the grid to see who has it, or to give a free one to a device.</p>
    </div>
  );
}

function CellPanel({ project, plan, n, onClose }: { project: Project; plan: SubnetPlan; n: number; onClose: () => void }) {
  const { updateDevice, select } = useStore.getState();
  const ip = intToIp(n);
  const k = cellKind(plan, n);
  const devs = plan.byIp.get(n) ?? [];
  const [assign, setAssign] = useState('');
  const canAssign = k === 'free' || k === 'dhcp';
  // Devices without an address, or outside every planned subnet, come first
  const candidates = [...project.devices]
    .filter((d) => d.kind !== 'cloud' && !isPassive(d))
    .sort((a, b) => Number(!!a.ip) - Number(!!b.ip) || a.name.localeCompare(b.name));

  return (
    <div className="inspector-body">
      <div className="panel-title">
        <span className="mono">{ip}</span>
        <button className="link-btn" onClick={onClose}>
          Close
        </button>
      </div>
      <div className={`ip-cell-kind ${k}`}>{CELL_LABELS[k]}</div>
      {devs.map((d) => (
        <div key={d.id} className="inventory-row">
          <DeviceIcon kind={d.kind} size={24} radius={7} />
          <span className="grow">{d.name}</span>
          <button className="link-btn" onClick={() => select({ type: 'device', id: d.id })}>
            Select
          </button>
          <button className="link-btn" onClick={() => updateDevice(d.id, { ip: plan.nextFree && plan.nextFree !== ip ? plan.nextFree : '' })} title="Move to the next free address">
            Re-address
          </button>
        </div>
      ))}
      {devs.length > 1 && <div className="warn-text small">Duplicate address: re-address all but one device.</div>}
      {k === 'dhcp' && <div className="muted small">Inside the DHCP pool. A static address here can clash with a lease.</div>}
      {canAssign && (
        <>
          <Field label="Give this address to">
            <Select<string>
              value={assign}
              onChange={setAssign}
              options={[{ value: '', label: 'Choose a device…' }, ...candidates.map((d) => ({ value: d.id, label: `${d.name}${d.ip ? ` (now ${d.ip})` : ''}` }))]}
            />
          </Field>
          <button className="btn primary wide" disabled={!assign} onClick={() => updateDevice(assign, { ip })}>
            Assign {ip}
          </button>
        </>
      )}
    </div>
  );
}

const isPassive = (d: Device) => d.kind === 'patch' || d.kind === 'jack' || d.kind === 'pdu';
