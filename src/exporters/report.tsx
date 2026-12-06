import { renderToStaticMarkup } from 'react-dom/server';
import type { ReactNode } from 'react';
import { farEnd, hopLabel, tracePath } from '../cabling';
import { KINDS, deviceWatts, isPassThrough } from '../catalog';
import { intToIp, ipIssues, planSubnet } from '../ipam';
import { fmtW, powerSources, rackPower, sourceLoad } from '../power';
import type { Project } from '../types';
import { RacksSvg, TopologySvg } from './svg';

export interface ReportOptions {
  topology: boolean;
  racks: boolean;
  inventory: boolean;
  addressing: boolean;
  ports: boolean;
  cables: boolean;
  power: boolean;
}

export const REPORT_SECTIONS: { key: keyof ReportOptions; label: string }[] = [
  { key: 'topology', label: 'Topology diagram' },
  { key: 'racks', label: 'Rack elevations' },
  { key: 'inventory', label: 'Device inventory' },
  { key: 'addressing', label: 'VLANs & IP plan' },
  { key: 'ports', label: 'Switch port maps' },
  { key: 'cables', label: 'Cable schedule' },
  { key: 'power', label: 'Power' },
];

function Section({ title, children, breakBefore }: { title: string; children: ReactNode; breakBefore?: boolean }) {
  return (
    <section className={breakBefore ? 'break' : undefined}>
      <h2>{title}</h2>
      {children}
    </section>
  );
}

function Report({ p, o }: { p: Project; o: ReportOptions }) {
  const today = new Date().toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
  const issues = ipIssues(p);
  const switches = p.devices.filter((d) => (d.kind === 'switch' || d.kind === 'router' || d.kind === 'firewall') && d.ports.length > 0);
  const portsUp = p.devices.reduce((s, d) => s + d.ports.filter((x) => x.status === 'up').length, 0);
  const totalW = p.devices.reduce((s, d) => s + deviceWatts(d), 0);
  const racks = new Map(p.racks.map((r) => [r.id, r]));
  // Each cable run once, listed from its first non-patch end
  const runs: string[][] = [];
  const seen = new Set<string>();
  for (const d of p.devices) {
    if (isPassThrough(d)) continue;
    for (const pt of d.ports) {
      const path = tracePath(p, d.id, pt.id);
      if (path.length < 2) continue;
      const key = path.slice(1).map((h) => h.via?.id).sort().join('|');
      if (seen.has(key)) continue;
      seen.add(key);
      runs.push(path.map(hopLabel));
    }
  }
  return (
    <>
      <header className="cover">
        <div className="brand">NetworkDraft</div>
        <h1>{p.name}</h1>
        <div className="muted">Network documentation · {today}</div>
        <div className="stats">
          <div>
            <b>{p.devices.length}</b>devices
          </div>
          <div>
            <b>{p.links.length}</b>cables
          </div>
          <div>
            <b>{p.racks.length}</b>racks
          </div>
          <div>
            <b>{p.vlans.length}</b>VLANs
          </div>
          <div>
            <b>{portsUp}</b>ports up
          </div>
          <div>
            <b>{fmtW(totalW)}</b>est. draw
          </div>
        </div>
        {issues.length > 0 && (
          <div className="issues">
            <b>{issues.length} addressing issue{issues.length > 1 ? 's' : ''}</b>
            <ul>
              {issues.map((i, k) => (
                <li key={k}>{i.text}</li>
              ))}
            </ul>
          </div>
        )}
      </header>

      {o.topology && (
        <Section title="Topology" breakBefore>
          <div className="figure">
            <TopologySvg project={p} />
          </div>
        </Section>
      )}

      {o.racks && p.racks.length > 0 && (
        <Section title="Rack elevations" breakBefore>
          <div className="figure">
            <RacksSvg project={p} />
          </div>
        </Section>
      )}

      {o.inventory && (
        <Section title="Device inventory" breakBefore>
          <table>
            <thead>
              <tr>
                <th>Name</th>
                <th>Type</th>
                <th>Model</th>
                <th>IP</th>
                <th>Rack</th>
                <th>Power</th>
                <th>Status</th>
                <th>Notes</th>
              </tr>
            </thead>
            <tbody>
              {[...p.devices]
                .sort((a, b) => a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name))
                .map((d) => (
                  <tr key={d.id}>
                    <td className="strong">{d.name}</td>
                    <td>{KINDS[d.kind].label}</td>
                    <td>{d.model}</td>
                    <td className="mono">{d.ip}</td>
                    <td>{d.rack ? `${racks.get(d.rack.rackId)?.name ?? ''} U${d.rack.u}` : ''}</td>
                    <td className="num">{deviceWatts(d) ? fmtW(deviceWatts(d)) : ''}</td>
                    <td>{d.status}</td>
                    <td className="small">{d.notes}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </Section>
      )}

      {o.addressing && (
        <Section title="VLANs & IP plan" breakBefore>
          <table>
            <thead>
              <tr>
                <th>VLAN</th>
                <th>Name</th>
                <th>Subnet</th>
                <th>Gateway</th>
                <th>DHCP pool</th>
                <th className="num">Used</th>
                <th className="num">Free</th>
              </tr>
            </thead>
            <tbody>
              {p.vlans.map((v) => {
                const plan = planSubnet(p, v);
                return (
                  <tr key={v.id}>
                    <td>
                      <span className="swatch" style={{ background: v.color }} />
                      {v.id}
                    </td>
                    <td>{v.name}</td>
                    <td className="mono">{v.subnet}</td>
                    <td className="mono">{v.gateway}</td>
                    <td className="mono">{v.dhcp}</td>
                    <td className="num">{plan ? `${plan.used}/${plan.hosts}` : ''}</td>
                    <td className="num">{plan?.free ?? ''}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {p.vlans.map((v) => {
            const plan = planSubnet(p, v);
            if (!plan || !plan.byIp.size) return null;
            return (
              <div key={v.id} className="keep">
                <h3>
                  VLAN {v.id} · {v.name} <span className="mono muted">{v.subnet}</span>
                </h3>
                <table className="compact">
                  <tbody>
                    {[...plan.byIp.entries()]
                      .sort((a, b) => a[0] - b[0])
                      .flatMap(([n, ds]) =>
                        ds.map((d) => (
                          <tr key={`${n}-${d.id}`} className={ds.length > 1 ? 'bad' : undefined}>
                            <td className="mono">{intToIp(n)}</td>
                            <td>{d.name}</td>
                            <td>{KINDS[d.kind].label}</td>
                            <td>{n === plan.gateway ? 'gateway' : ds.length > 1 ? 'DUPLICATE' : ''}</td>
                          </tr>
                        )),
                      )}
                  </tbody>
                </table>
              </div>
            );
          })}
        </Section>
      )}

      {o.ports &&
        switches.map((sw, i) => (
          <Section key={sw.id} title={`Ports · ${sw.name}`} breakBefore={i === 0}>
            <div className="muted small">
              {sw.model} · {sw.ip} · {sw.ports.filter((x) => x.status === 'up').length}/{sw.ports.length} up
            </div>
            <table className="compact">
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
                {sw.ports.map((pt) => {
                  const far = farEnd(p, sw.id, pt.id);
                  const v = p.vlans.find((x) => x.id === pt.vlan);
                  return (
                    <tr key={pt.id} className={pt.status === 'disabled' ? 'dim' : undefined}>
                      <td className="mono strong">{pt.name}</td>
                      <td>{pt.status}</td>
                      <td>{pt.mode}</td>
                      <td>
                        {pt.mode === 'routed' ? '—' : (
                          <>
                            <span className="swatch" style={{ background: v?.color ?? '#94a3b8' }} />
                            {pt.vlan}
                            {pt.mode === 'trunk' ? ` +${pt.allowed || 'all'}` : ''}
                          </>
                        )}
                      </td>
                      <td>
                        {pt.speed}
                        {pt.poe ? ' PoE' : ''}
                      </td>
                      <td>{far ? hopLabel(far) : ''}</td>
                      <td className="small">{pt.description}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </Section>
        ))}

      {o.cables && (
        <Section title="Cable schedule" breakBefore>
          <table className="compact">
            <thead>
              <tr>
                <th>#</th>
                <th>From</th>
                <th>Through</th>
                <th>To</th>
              </tr>
            </thead>
            <tbody>
              {runs.map((r, i) => (
                <tr key={i}>
                  <td className="num">{i + 1}</td>
                  <td className="strong">{r[0]}</td>
                  <td className="small">{r.slice(1, -1).join(' → ')}</td>
                  <td className="strong">{r[r.length - 1]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Section>
      )}

      {o.power && (
        <Section title="Power" breakBefore>
          <table>
            <thead>
              <tr>
                <th>Rack</th>
                <th className="num">Draw</th>
                <th className="num">Budget</th>
                <th className="num">Use</th>
                <th>Not plugged in</th>
              </tr>
            </thead>
            <tbody>
              {p.racks.map((r) => {
                const pw = rackPower(p, r);
                return (
                  <tr key={r.id} className={pw.budget && pw.draw > pw.budget ? 'bad' : undefined}>
                    <td className="strong">{r.name}</td>
                    <td className="num">{fmtW(pw.draw)}</td>
                    <td className="num">{pw.budget ? fmtW(pw.budget) : '—'}</td>
                    <td className="num">{pw.budget ? `${Math.round((pw.draw / pw.budget) * 100)}%` : ''}</td>
                    <td className="small">{pw.unfed.map((d) => d.name).join(', ')}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {powerSources(p).map((s) => {
            const l = sourceLoad(p, s);
            return (
              <div key={s.id} className="keep">
                <h3>
                  {s.name} <span className="muted">· {KINDS[s.kind].label} · {fmtW(l.load)} of {fmtW(l.capacity)} ({l.capacity ? Math.round((l.load / l.capacity) * 100) : 0}%) · failover {fmtW(l.failover)}</span>
                </h3>
                <div className="outlets">
                  {Array.from({ length: l.outlets }, (_, k) => {
                    const u = l.byOutlet.get(k + 1);
                    return (
                      <span key={k} className={u ? 'on' : undefined}>
                        <b>{k + 1}</b> {u ? u.map((x) => x.device.name).join(', ') : 'free'}
                      </span>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </Section>
      )}
    </>
  );
}

const CSS = `
*{box-sizing:border-box}
body{margin:0;padding:32px 40px;font:12px/1.45 Inter,'Segoe UI',Helvetica,Arial,sans-serif;color:#0f172a;background:#fff}
h1{font-size:30px;margin:6px 0 4px}
h2{font-size:18px;margin:0 0 12px;padding-bottom:6px;border-bottom:2px solid #e2e8f0}
h3{font-size:13px;margin:16px 0 6px}
.brand{font-weight:700;color:#6366f1;letter-spacing:.04em;text-transform:uppercase;font-size:11px}
.muted{color:#64748b}.small{font-size:10.5px}.strong{font-weight:600}.mono{font-family:'JetBrains Mono',Menlo,Consolas,monospace;font-size:11px}
.cover{padding-bottom:20px}
.stats{display:grid;grid-template-columns:repeat(6,1fr);gap:10px;margin-top:22px}
.stats div{border:1px solid #e2e8f0;border-radius:10px;padding:10px 12px;color:#64748b;font-size:11px}
.stats b{display:block;font-size:20px;color:#0f172a}
.issues{margin-top:16px;padding:10px 14px;border:1px solid #fca5a5;background:#fef2f2;border-radius:10px;color:#991b1b}
.issues ul{margin:4px 0 0;padding-left:18px}
section{margin-top:28px}
.figure{border:1px solid #e2e8f0;border-radius:10px;padding:8px;overflow:hidden}
.figure svg{display:block;width:100%;height:auto;max-height:calc(100vh - 140px)}
table{width:100%;border-collapse:collapse;margin:6px 0}
th{text-align:left;font-size:10px;text-transform:uppercase;letter-spacing:.05em;color:#64748b;border-bottom:1.5px solid #cbd5e1;padding:5px 6px}
td{border-bottom:1px solid #eef2f7;padding:4px 6px;vertical-align:top}
table.compact td{padding:2.5px 6px;font-size:11px}
.num{text-align:right}
tr.bad td{background:#fef2f2;color:#991b1b}
tr.dim td{color:#94a3b8}
.swatch{display:inline-block;width:9px;height:9px;border-radius:2px;margin-right:5px;vertical-align:-1px}
.outlets{display:grid;grid-template-columns:repeat(4,1fr);gap:4px}
.outlets span{border:1px solid #e2e8f0;border-radius:6px;padding:3px 6px;font-size:10.5px;color:#94a3b8}
.outlets span.on{color:#0f172a;border-color:#fdba74;background:#fff7ed}
.toolbar{position:sticky;top:0;display:flex;gap:8px;justify-content:flex-end;margin:-32px -40px 16px;padding:10px 40px;background:#f8fafc;border-bottom:1px solid #e2e8f0}
.toolbar button{font:inherit;font-weight:600;padding:7px 14px;border-radius:8px;border:1px solid #cbd5e1;background:#fff;cursor:pointer}
.toolbar button.primary{background:#6366f1;border-color:#6366f1;color:#fff}
@page{size:A4 landscape;margin:12mm}
@media print{body{padding:0}.toolbar{display:none}.break{break-before:page}.keep,tr{break-inside:avoid}.figure svg{max-height:170mm}}
`;

/** Full printable report as a standalone HTML document. */
export function reportHtml(p: Project, o: ReportOptions): string {
  const body = renderToStaticMarkup(<Report p={p} o={o} />);
  const title = `${p.name} · Network documentation`.replace(/[<>&]/g, '');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><style>${CSS}</style></head><body><div class="toolbar"><span style="margin-right:auto;color:#64748b">Use “Save as PDF” in the print dialog to keep a copy.</span><button onclick="window.close()">Close</button><button class="primary" onclick="window.print()">Print / Save PDF</button></div>${body}</body></html>`;
}
