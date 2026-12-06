import { renderToStaticMarkup } from 'react-dom/server';
import { AREA_KINDS, DEVICE_H, DEVICE_W, areaColor, areaVlan } from '../areas';
import { hopLabel, tracePath } from '../cabling';
import { KINDS, LINK_STYLES, STATUS_COLORS, isPassThrough, shownOnTopology } from '../catalog';
import { fmtW, rackPower } from '../power';
import type { Device, Link, Project, Rack } from '../types';

export type SvgTheme = 'light' | 'dark';

const PALETTE = {
  light: { bg: '#ffffff', card: '#ffffff', cardBorder: '#cbd5e1', text: '#0f172a', muted: '#64748b', grid: '#e2e8f0', rail: '#94a3b8', slot: '#f1f5f9', frame: '#334155' },
  dark: { bg: '#0b1020', card: '#141b2d', cardBorder: '#2a3550', text: '#e2e8f0', muted: '#94a3b8', grid: '#1e293b', rail: '#475569', slot: '#0f172a', frame: '#1e293b' },
};

const FONT = "Inter, 'Segoe UI', Helvetica, Arial, sans-serif";
const MONO = "'JetBrains Mono', Menlo, Consolas, monospace";

interface Edge {
  id: string;
  a: Device;
  b: Device;
  link: Link;
  via?: string[];
}

/** The same picture the canvas shows: visible devices, direct cables, and runs collapsed through hidden patch points. */
export function topologyGraph(p: Project) {
  const visible = p.devices.filter((d) => shownOnTopology(d, p.links));
  const ids = new Set(visible.map((d) => d.id));
  const devs = new Map(p.devices.map((d) => [d.id, d]));
  const edges: Edge[] = p.links.filter((l) => ids.has(l.source) && ids.has(l.target)).map((l) => ({ id: l.id, a: devs.get(l.source)!, b: devs.get(l.target)!, link: l }));
  const seen = new Set<string>();
  for (const l of p.links)
    for (const [from, port, to] of [
      [l.source, l.sourcePort, l.target],
      [l.target, l.targetPort, l.source],
    ] as const) {
      const next = devs.get(to);
      if (!port || !ids.has(from) || ids.has(to) || !next || !isPassThrough(next)) continue;
      const path = tracePath(p, from, port);
      const far = path[path.length - 1];
      const mid = path.slice(1, -1);
      if (path.length < 3 || !ids.has(far.device.id) || far.device.id === from || mid.some((h) => ids.has(h.device.id))) continue;
      const key = path.slice(1).map((h) => h.via!.id).sort().join('|');
      if (seen.has(key)) continue;
      seen.add(key);
      edges.push({ id: key, a: path[0].device, b: far.device, link: l, via: mid.map(hopLabel) });
    }
  return { visible, edges };
}

function attach(a: Device, b: Device) {
  const ax = a.position.x + DEVICE_W / 2;
  const ay = a.position.y + DEVICE_H / 2;
  const dx = b.position.x + DEVICE_W / 2 - ax;
  const dy = b.position.y + DEVICE_H / 2 - ay;
  if (Math.abs(dx) / DEVICE_W > (Math.abs(dy) / DEVICE_H) * 1.15) return { x: ax + Math.sign(dx) * (DEVICE_W / 2), y: ay, h: true };
  return { x: ax, y: ay + Math.sign(dy || 1) * (DEVICE_H / 2), h: false };
}

function edgePath(a: Device, b: Device) {
  const s = attach(a, b);
  const t = attach(b, a);
  const k = Math.max(40, Math.hypot(t.x - s.x, t.y - s.y) * 0.35);
  const c1 = s.h ? { x: s.x + Math.sign(t.x - s.x) * k, y: s.y } : { x: s.x, y: s.y + Math.sign(t.y - s.y) * k };
  const c2 = t.h ? { x: t.x + Math.sign(s.x - t.x) * k, y: t.y } : { x: t.x, y: t.y + Math.sign(s.y - t.y) * k };
  // Midpoint of the cubic for the label
  const mx = 0.125 * s.x + 0.375 * c1.x + 0.375 * c2.x + 0.125 * t.x;
  const my = 0.125 * s.y + 0.375 * c1.y + 0.375 * c2.y + 0.125 * t.y;
  return { d: `M${s.x},${s.y} C${c1.x},${c1.y} ${c2.x},${c2.y} ${t.x},${t.y}`, mx, my };
}

function Icon({ d, x, y, size }: { d: Device; x: number; y: number; size: number }) {
  const meta = KINDS[d.kind];
  const I = meta.icon;
  const gid = `g-${d.kind}`;
  return (
    <g transform={`translate(${x},${y})`}>
      <rect width={size} height={size} rx={size * 0.28} fill={`url(#${gid})`} />
      <g transform={`translate(${size * 0.24},${size * 0.24})`}>
        <I size={size * 0.52} color="#fff" strokeWidth={2} />
      </g>
    </g>
  );
}

function Gradients() {
  return (
    <defs>
      {Object.entries(KINDS).map(([k, m]) => (
        <linearGradient key={k} id={`g-${k}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={m.colors[0]} />
          <stop offset="1" stopColor={m.colors[1]} />
        </linearGradient>
      ))}
    </defs>
  );
}

const truncate = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

export function TopologySvg({ project: p, theme = 'light' }: { project: Project; theme?: SvgTheme }) {
  const c = PALETTE[theme];
  const { visible, edges } = topologyGraph(p);
  const boxes = [
    ...visible.map((d) => ({ x: d.position.x, y: d.position.y, w: DEVICE_W, h: DEVICE_H })),
    ...p.areas.map((a) => ({ x: a.position.x, y: a.position.y, w: a.size.width, h: a.size.height })),
  ];
  const pad = 40;
  const minX = Math.min(0, ...boxes.map((b) => b.x)) - pad;
  const minY = Math.min(0, ...boxes.map((b) => b.y)) - pad - 30;
  const maxX = Math.max(DEVICE_W, ...boxes.map((b) => b.x + b.w)) + pad;
  const maxY = Math.max(DEVICE_H, ...boxes.map((b) => b.y + b.h)) + pad;
  const W = maxX - minX;
  const H = maxY - minY;
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width={W} height={H} viewBox={`${minX} ${minY} ${W} ${H}`} fontFamily={FONT}>
      <Gradients />
      <rect x={minX} y={minY} width={W} height={H} fill={c.bg} />
      <text x={minX + pad} y={minY + pad} fontSize={18} fontWeight={700} fill={c.text}>
        {p.name}
      </text>
      {[...p.areas]
        .sort((a, b) => b.size.width * b.size.height - a.size.width * a.size.height)
        .map((a) => {
          const col = areaColor(p, a);
          const v = areaVlan(p, a);
          const label = `${v ? `VLAN ${v.id} · ` : `${AREA_KINDS[a.kind].label} · `}${a.name}${v?.subnet ? `  ${v.subnet}` : ''}`;
          return (
            <g key={a.id}>
              <rect x={a.position.x} y={a.position.y} width={a.size.width} height={a.size.height} rx={16} fill={col} fillOpacity={0.07} stroke={col} strokeOpacity={0.55} strokeDasharray={a.kind === 'zone' ? '8 5' : undefined} strokeWidth={1.5} />
              <rect x={a.position.x + 10} y={a.position.y + 10} width={label.length * 6.4 + 18} height={22} rx={11} fill={col} fillOpacity={0.2} />
              <text x={a.position.x + 19} y={a.position.y + 25} fontSize={11.5} fontWeight={600} fill={c.text}>
                {label}
              </text>
            </g>
          );
        })}
      {edges.map((e) => {
        const { d, mx, my } = edgePath(e.a, e.b);
        const st = LINK_STYLES[e.link.type];
        const down = e.a.status === 'offline' || e.b.status === 'offline';
        const w = /100G|40G|25G/.test(e.link.speed) ? 4 : /10G/.test(e.link.speed) ? 3 : 2;
        const label = `${e.link.label ? `${e.link.label} · ` : ''}${e.link.speed}${e.via ? `  via ${e.via[0]}${e.via.length > 1 ? ` +${e.via.length - 1}` : ''}` : ''}`;
        return (
          <g key={e.id}>
            <path d={d} fill="none" stroke={down ? '#ef4444' : st.color} strokeWidth={w} strokeDasharray={down ? '6 6' : st.dash} strokeLinecap="round" />
            <rect x={mx - label.length * 3.1 - 8} y={my - 9} width={label.length * 6.2 + 16} height={18} rx={9} fill={c.card} stroke={st.color} strokeOpacity={0.6} />
            <text x={mx} y={my + 3.5} fontSize={10} textAnchor="middle" fill={c.muted} fontFamily={MONO}>
              {label}
            </text>
          </g>
        );
      })}
      {visible.map((d) => (
        <g key={d.id} transform={`translate(${d.position.x},${d.position.y})`}>
          <rect width={DEVICE_W} height={DEVICE_H} rx={14} fill={c.card} stroke={c.cardBorder} />
          <rect width={4} height={DEVICE_H - 24} x={0} y={12} rx={2} fill={KINDS[d.kind].colors[0]} />
          <Icon d={d} x={12} y={12} size={42} />
          <circle cx={50} cy={50} r={5} fill={STATUS_COLORS[d.status]} stroke={c.card} strokeWidth={2} />
          <text x={66} y={28} fontSize={13} fontWeight={700} fill={c.text}>
            {truncate(d.name, 17)}
          </text>
          <text x={66} y={44} fontSize={10.5} fill={c.muted} fontFamily={MONO}>
            {truncate(d.ip || KINDS[d.kind].label, 20)}
          </text>
          {d.ports.length > 0 && (
            <text x={66} y={57} fontSize={9.5} fill={c.muted}>
              {d.ports.filter((x) => x.status === 'up').length}/{d.ports.length} ports
            </text>
          )}
        </g>
      ))}
    </svg>
  );
}

const U = 18;
const RACK_W = 300;

export function RacksSvg({ project: p, theme = 'light', racks }: { project: Project; theme?: SvgTheme; racks?: Rack[] }) {
  const c = PALETTE[theme];
  const list = racks ?? p.racks;
  const gap = 50;
  const head = 64;
  const maxU = Math.max(1, ...list.map((r) => r.heightU));
  const W = Math.max(1, list.length) * (RACK_W + gap) + gap;
  const H = head + maxU * U + 80;
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width={W} height={H} viewBox={`0 0 ${W} ${H}`} fontFamily={FONT}>
      <Gradients />
      <rect width={W} height={H} fill={c.bg} />
      {list.map((r, i) => {
        const x = gap + i * (RACK_W + gap);
        const devs = p.devices.filter((d) => d.rack?.rackId === r.id);
        const used = devs.reduce((s, d) => s + Math.max(1, d.heightU), 0);
        const pw = rackPower(p, r);
        const top = head + 20;
        return (
          <g key={r.id} transform={`translate(${x},0)`}>
            <text x={0} y={26} fontSize={15} fontWeight={700} fill={c.text}>
              {r.name}
            </text>
            <text x={0} y={44} fontSize={10.5} fill={c.muted}>
              {[r.location, `${used}/${r.heightU}U`, pw.draw ? `${fmtW(pw.draw)}${pw.budget ? ` / ${fmtW(pw.budget)}` : ''}` : ''].filter(Boolean).join(' · ')}
            </text>
            <rect x={0} y={top - 10} width={RACK_W} height={r.heightU * U + 20} rx={8} fill={c.frame} />
            <rect x={24} y={top} width={RACK_W - 48} height={r.heightU * U} fill={c.slot} />
            {Array.from({ length: r.heightU }, (_, k) => {
              const u = r.heightU - k;
              return (
                <g key={k}>
                  <text x={12} y={top + k * U + 12.5} fontSize={8.5} textAnchor="middle" fill="#cbd5e1" fontFamily={MONO}>
                    {u}
                  </text>
                  <line x1={24} x2={RACK_W - 24} y1={top + k * U} y2={top + k * U} stroke={c.grid} strokeWidth={0.6} />
                </g>
              );
            })}
            {devs.map((d) => {
              const h = Math.max(1, d.heightU);
              const y = top + (r.heightU - (d.rack!.u + h - 1)) * U;
              const meta = KINDS[d.kind];
              return (
                <g key={d.id} transform={`translate(26,${y + 1})`}>
                  <rect width={RACK_W - 52} height={h * U - 2} rx={3} fill={`url(#g-${d.kind})`} />
                  <rect width={RACK_W - 52} height={h * U - 2} rx={3} fill="#0f172a" fillOpacity={0.35} />
                  <circle cx={9} cy={(h * U - 2) / 2} r={3} fill={STATUS_COLORS[d.status]} />
                  <text x={18} y={(h * U - 2) / 2 + 4} fontSize={10.5} fontWeight={600} fill="#fff">
                    {truncate(d.name, 22)}
                  </text>
                  <text x={RACK_W - 58} y={(h * U - 2) / 2 + 3.5} fontSize={8.5} fill="#e2e8f0" textAnchor="end">
                    {truncate(h > 1 || d.model.length < 18 ? d.model : meta.label, 20)}
                  </text>
                </g>
              );
            })}
          </g>
        );
      })}
      {!list.length && (
        <text x={gap} y={60} fill={c.muted} fontSize={13}>
          No racks in this project.
        </text>
      )}
    </svg>
  );
}

export const topologySvg = (p: Project, theme: SvgTheme = 'light') => '<?xml version="1.0" encoding="UTF-8"?>\n' + renderToStaticMarkup(<TopologySvg project={p} theme={theme} />);
export const racksSvg = (p: Project, theme: SvgTheme = 'light') => '<?xml version="1.0" encoding="UTF-8"?>\n' + renderToStaticMarkup(<RacksSvg project={p} theme={theme} />);
export const inlineSvg = (el: React.ReactElement) => renderToStaticMarkup(el);
