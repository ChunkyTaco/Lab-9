import {
  Background,
  BackgroundVariant,
  ConnectionMode,
  Controls,
  MiniMap,
  Panel,
  ReactFlow,
  ReactFlowProvider,
  applyNodeChanges,
  getNodesBounds,
  getViewportForBounds,
  useReactFlow,
  type EdgeChange,
  type NodeChange,
  type OnConnect,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { toPng } from 'html-to-image';
import { Activity, Eye, EyeOff, ImageDown, Maximize, Tag, Wand2 } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { DEVICE_H, DEVICE_W, areaColor, areaVlan, boundsFor, deviceInArea, ipInSubnet, nestedAreas, planVlanSync } from '../../areas';
import { AreaMenu } from './AreaMenu';
import { AreaNode, type AreaNodeType } from './AreaNode';
import { INFRA_KINDS, KINDS, isPassThrough, shownOnTopology } from '../../catalog';
import { hopLabel, tracePath } from '../../cabling';
import { duplicateIps } from '../../ipam';
import { KIND_MIME } from '../../components/Palette';
import { useStore } from '../../store';
import type { Device, DeviceKind, Port, Project } from '../../types';
import { DeviceNode, type DeviceNodeType } from './DeviceNode';
import { LinkEdge, type LinkEdgeType } from './LinkEdge';

const nodeTypes = { device: DeviceNode, area: AreaNode };
type FlowNode = DeviceNodeType | AreaNodeType;
const edgeTypes = { link: LinkEdge };

/**
 * Tidy-tree layout: BFS outward from the network edge (clouds, then routers),
 * each device centred above the devices it feeds.
 */
function autoLayout(project: Project, visible: Device[]): Record<string, { x: number; y: number }> {
  const ids = new Set(visible.map((d) => d.id));
  const adj = new Map<string, string[]>();
  const vpnPeers: [string, string][] = [];
  for (const l of project.links) {
    if (!ids.has(l.source) || !ids.has(l.target)) continue;
    if (l.type === 'vpn') {
      vpnPeers.push([l.source, l.target]);
      continue;
    }
    adj.set(l.source, [...(adj.get(l.source) ?? []), l.target]);
    adj.set(l.target, [...(adj.get(l.target) ?? []), l.source]);
  }
  const rank: Record<DeviceKind, number> = {
    cloud: 0, router: 1, firewall: 2, switch: 3, lb: 4, server: 5, storage: 5,
    ap: 6, pc: 7, phone: 7, camera: 7, patch: 8, jack: 8, ups: 8, pdu: 8,
  };
  const byId = new Map(visible.map((d) => [d.id, d]));
  const degree = (id: string) => adj.get(id)?.length ?? 0;
  const order = [...visible].sort(
    (a, b) => rank[a.kind] - rank[b.kind] || degree(b.id) - degree(a.id) || a.name.localeCompare(b.name),
  );
  const children = new Map<string, string[]>();
  const seen = new Set<string>();
  const roots: string[] = [];
  // Devices reachable only over a VPN hang beside their tunnel peer instead of becoming roots
  const vpnOnly = new Set(visible.filter((d) => !degree(d.id) && vpnPeers.some((p) => p.includes(d.id))).map((d) => d.id));
  for (const root of order) {
    if (seen.has(root.id) || vpnOnly.has(root.id)) continue;
    roots.push(root.id);
    seen.add(root.id);
    const queue = [root.id];
    while (queue.length) {
      const cur = queue.shift()!;
      const kids = (adj.get(cur) ?? [])
        .filter((n) => !seen.has(n))
        .sort((a, b) => rank[byId.get(a)!.kind] - rank[byId.get(b)!.kind] || byId.get(a)!.name.localeCompare(byId.get(b)!.name));
      kids.forEach((k) => seen.add(k));
      children.set(cur, kids);
      queue.push(...kids);
    }
  }
  for (const id of vpnOnly) {
    const peer = vpnPeers.find((p) => p.includes(id))!.find((x) => x !== id)!;
    if (vpnOnly.has(peer) || !children.has(peer)) {
      roots.push(id);
      children.set(id, []);
    } else children.get(peer)!.push(id);
  }
  const W = 230;
  const H = 160;
  const width = new Map<string, number>();
  const measure = (id: string): number => {
    const kids = children.get(id) ?? [];
    const w = Math.max(W, kids.reduce((s, k) => s + measure(k), 0));
    width.set(id, w);
    return w;
  };
  const out: Record<string, { x: number; y: number }> = {};
  const place = (id: string, left: number, depth: number) => {
    const w = width.get(id)!;
    out[id] = { x: Math.round(left + w / 2 - W / 2), y: depth * H };
    let x = left;
    for (const k of children.get(id) ?? []) {
      place(k, x, depth + 1);
      x += width.get(k)!;
    }
  };
  let left = 0;
  for (const r of roots) {
    measure(r);
    place(r, left, 0);
    left += width.get(r)! + W / 2;
  }
  return out;
}

function Flow() {
  const project = useStore((s) => s.project);
  const showHidden = useStore((s) => s.showHidden);
  const setShowHidden = useStore((s) => s.setShowHidden);
  const selection = useStore((s) => s.selection);
  const select = useStore((s) => s.select);
  const theme = useStore((s) => s.theme);
  const { moveItems, removeDevices, removeLinks, removeAreas, addLink, addDevice, checkpoint, openPorts } = useStore.getState();
  const rf = useReactFlow();
  const [showPorts, setShowPorts] = useState(false);
  const [animate, setAnimate] = useState(true);

  const visible = useMemo(
    () => project.devices.filter((d) => showHidden || shownOnTopology(d, project.links)),
    [project.devices, project.links, showHidden],
  );
  const dupIps = useMemo(() => new Set(duplicateIps(project).keys()), [project]);
  const hiddenCount = useMemo(
    () => project.devices.filter((d) => !shownOnTopology(d, project.links)).length,
    [project.devices, project.links],
  );

  const linkCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const l of project.links) {
      m.set(l.source, (m.get(l.source) ?? 0) + 1);
      m.set(l.target, (m.get(l.target) ?? 0) + 1);
    }
    return m;
  }, [project.links]);

  // Area under the device currently being dragged, highlighted as a drop target
  const [hoverArea, setHoverArea] = useState<string | null>(null);

  // Local node state keeps React Flow's measurements; the store stays the source of truth for data.
  const [nodes, setNodes] = useState<FlowNode[]>([]);
  useEffect(() => {
    setNodes((prev) => {
      const prevMap = new Map(prev.map((n) => [n.id, n]));
      const isSel = (type: string, id: string, old?: FlowNode) =>
        selection?.type === type && selection.id === id ? true : selection?.type === type ? old?.selected ?? false : false;
      // Larger areas sit lower so nested areas stay clickable
      const areas = [...project.areas].sort((x, y) => y.size.width * y.size.height - x.size.width * x.size.height);
      const areaNodes: AreaNodeType[] = areas.map((a, i) => {
        const old = prevMap.get(a.id) as AreaNodeType | undefined;
        const vlan = areaVlan(project, a);
        const members = project.devices.filter((d) => deviceInArea(d, a));
        const resizing = old?.resizing;
        return {
          ...(old ?? {}),
          id: a.id,
          type: 'area' as const,
          position: old?.dragging || resizing ? old!.position : a.position,
          width: resizing ? old!.width : a.size.width,
          height: resizing ? old!.height : a.size.height,
          zIndex: -1000 + i,
          dragHandle: '.area-header',
          data: {
            area: a,
            vlan,
            color: areaColor(project, a),
            memberCount: members.length,
            mismatches: vlan?.subnet ? members.filter((d) => d.ip && ipInSubnet(d.ip, vlan.subnet) === false).length : 0,
            portDrift: vlan ? planVlanSync(project, a)?.changes.length ?? 0 : 0,
            dropHover: hoverArea === a.id,
          },
          selected: isSel('area', a.id, old),
        };
      });
      const deviceNodes: DeviceNodeType[] = visible.map((d) => {
        const old = prevMap.get(d.id) as DeviceNodeType | undefined;
        return {
          ...(old ?? {}),
          id: d.id,
          type: 'device' as const,
          position: old?.dragging ? old.position : d.position,
          data: { device: d, linkCount: linkCounts.get(d.id) ?? 0, ghost: !shownOnTopology(d, project.links), dupIp: dupIps.has(d.ip?.trim()) },
          selected: isSel('device', d.id, old),
        };
      });
      return [...areaNodes, ...deviceNodes];
    });
  }, [visible, linkCounts, selection, project, hoverArea, dupIps]);

  // Ctrl/Cmd+G groups the selected devices into a new zone
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 'g') return;
      if ((e.target as HTMLElement).closest('input, textarea, select')) return;
      const ids = new Set(rf.getNodes().filter((n) => n.selected && n.type === 'device').map((n) => n.id));
      const b = boundsFor(project.devices.filter((d) => ids.has(d.id)));
      if (!b) return;
      e.preventDefault();
      useStore.getState().addArea({ name: `Zone ${project.areas.length + 1}`, kind: 'zone', color: '#6366f1', ...b });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [rf, project]);

  // --- Dragging an area carries the devices (and nested areas) inside it ----
  const dragGroup = useRef<{
    origin: Record<string, { x: number; y: number }>;
    devices: Record<string, { x: number; y: number }>;
    areas: Record<string, { x: number; y: number }>;
  } | null>(null);

  const onNodeDragStart = (_: unknown, __: FlowNode, dragged: FlowNode[]) => {
    checkpoint();
    const draggedIds = new Set(dragged.map((n) => n.id));
    const group = { origin: {} as Record<string, { x: number; y: number }>, devices: {} as Record<string, { x: number; y: number }>, areas: {} as Record<string, { x: number; y: number }> };
    for (const n of dragged) {
      if (n.type !== 'area') continue;
      const area = project.areas.find((a) => a.id === n.id)!;
      group.origin[n.id] = { ...n.position };
      for (const d of visible) if (!draggedIds.has(d.id) && deviceInArea(d, area)) group.devices[d.id] = { ...d.position };
      for (const a of nestedAreas(project.areas, area)) if (!draggedIds.has(a.id)) group.areas[a.id] = { ...a.position };
    }
    dragGroup.current = Object.keys(group.origin).length ? group : null;
  };

  const onNodeDrag = (_: unknown, node: FlowNode, dragged: FlowNode[]) => {
    const g = dragGroup.current;
    if (g) {
      // Use the first dragged area as the reference for the offset
      const ref = dragged.find((n) => g.origin[n.id]) ?? node;
      const dx = ref.position.x - g.origin[ref.id].x;
      const dy = ref.position.y - g.origin[ref.id].y;
      setNodes((ns) =>
        ns.map((n) => {
          const start = g.devices[n.id] ?? g.areas[n.id];
          return start ? { ...n, position: { x: start.x + dx, y: start.y + dy } } : n;
        }),
      );
      return;
    }
    if (node.type === 'device') {
      const cx = node.position.x + DEVICE_W / 2;
      const cy = node.position.y + DEVICE_H / 2;
      const inside = project.areas
        .filter((a) => cx >= a.position.x && cx <= a.position.x + a.size.width && cy >= a.position.y && cy <= a.position.y + a.size.height)
        .sort((x, y) => x.size.width * x.size.height - y.size.width * y.size.height)[0];
      const id = inside?.id ?? null;
      if (id !== hoverArea) setHoverArea(id);
    }
  };

  const onNodeDragStop = (_: unknown, __: FlowNode, dragged: FlowNode[]) => {
    const round = (p: { x: number; y: number }) => ({ x: Math.round(p.x), y: Math.round(p.y) });
    const devices: Record<string, { x: number; y: number }> = {};
    const areas: Record<string, { position: { x: number; y: number } }> = {};
    for (const n of dragged) {
      if (n.type === 'area') areas[n.id] = { position: round(n.position) };
      else devices[n.id] = round(n.position);
    }
    const g = dragGroup.current;
    if (g) {
      const ref = dragged.find((n) => g.origin[n.id])!;
      const dx = Math.round(ref.position.x - g.origin[ref.id].x);
      const dy = Math.round(ref.position.y - g.origin[ref.id].y);
      for (const [id, p] of Object.entries(g.devices)) devices[id] = { x: p.x + dx, y: p.y + dy };
      for (const [id, p] of Object.entries(g.areas)) areas[id] = { position: { x: p.x + dx, y: p.y + dy } };
    }
    dragGroup.current = null;
    setHoverArea(null);
    moveItems({ devices, areas });
  };

  const edges = useMemo<LinkEdgeType[]>(() => {
    const devs = new Map(project.devices.map((d) => [d.id, d]));
    const visibleIds = new Set(visible.map((d) => d.id));
    const down = (a: Device, b: Device, sp?: Port, tp?: Port) =>
      a.status === 'offline' || b.status === 'offline' || sp?.status === 'disabled' || tp?.status === 'disabled';
    const direct: LinkEdgeType[] = project.links
      .filter((l) => visibleIds.has(l.source) && visibleIds.has(l.target))
      .map((l) => {
        const s = devs.get(l.source)!;
        const t = devs.get(l.target)!;
        const sp = s.ports.find((p) => p.id === l.sourcePort);
        const tp = t.ports.find((p) => p.id === l.targetPort);
        return {
          id: l.id,
          source: l.source,
          target: l.target,
          type: 'link' as const,
          selected: selection?.type === 'link' && selection.id === l.id,
          data: { link: l, sourcePortName: sp?.name, targetPortName: tp?.name, down: down(s, t, sp, tp), showPorts, animate },
        };
      });
    // Cables that run through hidden patch panels / wall jacks become one edge between the real ends
    const via: LinkEdgeType[] = [];
    const seen = new Set<string>();
    for (const l of project.links) {
      for (const [from, port, to] of [
        [l.source, l.sourcePort, l.target],
        [l.target, l.targetPort, l.source],
      ] as const) {
        const next = devs.get(to);
        if (!port || !visibleIds.has(from) || visibleIds.has(to) || !next || !isPassThrough(next)) continue;
        const path = tracePath(project, from, port);
        const far = path[path.length - 1];
        const mid = path.slice(1, -1);
        if (path.length < 3 || !visibleIds.has(far.device.id) || far.device.id === from || mid.some((h) => visibleIds.has(h.device.id))) continue;
        const linkIds = path.slice(1).map((h) => h.via!.id);
        const key = [...linkIds].sort().join('|');
        if (seen.has(key)) continue;
        seen.add(key);
        const s = path[0];
        const id = `via:${linkIds.join(':')}`;
        via.push({
          id,
          source: s.device.id,
          target: far.device.id,
          type: 'link' as const,
          selected: selection?.type === 'link' && linkIds.includes(selection.id),
          data: {
            link: { ...l, id, label: l.label },
            sourcePortName: s.port?.name,
            targetPortName: far.port?.name,
            down: down(s.device, far.device, s.port, far.port),
            showPorts,
            animate,
            via: mid.map(hopLabel),
            linkIds,
          },
        });
      }
    }
    return [...direct, ...via];
  }, [project.links, project.devices, visible, selection, showPorts, animate]);

  const onNodesChange = useCallback((changes: NodeChange<FlowNode>[]) => {
    setNodes((ns) => applyNodeChanges(changes.filter((c) => c.type !== 'remove'), ns));
  }, []);

  const onEdgesChange = useCallback((_: EdgeChange<LinkEdgeType>[]) => {}, []);

  const onConnect: OnConnect = useCallback((c) => addLink(c.source, c.target), [addLink]);

  const onDragOver = (e: DragEvent) => {
    if (e.dataTransfer.types.includes(KIND_MIME)) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
    }
  };
  const onDrop = (e: DragEvent) => {
    const kind = e.dataTransfer.getData(KIND_MIME) as DeviceKind;
    if (!kind || !KINDS[kind]) return;
    e.preventDefault();
    const pos = rf.screenToFlowPosition({ x: e.clientX, y: e.clientY });
    // Dropping gear onto the canvas means you want it shown, even a UPS or patch panel
    addDevice(kind, { x: Math.round(pos.x - 95), y: Math.round(pos.y - 32) }, INFRA_KINDS.includes(kind) ? { hideOnTopology: false } : undefined);
  };

  const runLayout = () => {
    checkpoint();
    const positions = autoLayout(project, visible);
    // Each area is re-fitted around the devices it held before the layout
    const areas: Record<string, { position: { x: number; y: number }; size: { width: number; height: number } }> = {};
    for (const a of project.areas) {
      const members = visible.filter((d) => deviceInArea(d, a)).map((d) => ({ ...d, position: positions[d.id] ?? d.position }));
      const b = boundsFor(members);
      if (b) areas[a.id] = b;
    }
    moveItems({ devices: positions, areas });
    requestAnimationFrame(() => rf.fitView({ padding: 0.15, duration: 500 }));
  };

  const exportPng = async () => {
    const el = document.querySelector<HTMLElement>('.topology .react-flow__viewport');
    if (!el || !nodes.length) return;
    const bounds = getNodesBounds(nodes);
    const width = Math.min(4000, Math.max(800, bounds.width + 200));
    const height = Math.min(4000, Math.max(600, bounds.height + 200));
    const vp = getViewportForBounds(bounds, width, height, 0.2, 2, 0.08);
    const bg = getComputedStyle(document.documentElement).getPropertyValue('--canvas').trim();
    const url = await toPng(el, {
      backgroundColor: bg || '#0b1020',
      width,
      height,
      pixelRatio: 2,
      style: { width: `${width}px`, height: `${height}px`, transform: `translate(${vp.x}px, ${vp.y}px) scale(${vp.zoom})` },
    });
    const a = document.createElement('a');
    a.download = `${project.name.replace(/\s+/g, '-').toLowerCase()}-topology.png`;
    a.href = url;
    a.click();
  };

  return (
    <div className="topology" onDragOver={onDragOver} onDrop={onDrop}>
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={onConnect}
        connectionMode={ConnectionMode.Loose}
        onNodeDragStart={onNodeDragStart}
        onNodeDrag={onNodeDrag}
        onNodeDragStop={onNodeDragStop}
        onNodeClick={(_, n) => select({ type: n.type === 'area' ? 'area' : 'device', id: n.id })}
        onNodeDoubleClick={(_, n) => {
          const d = project.devices.find((x) => x.id === n.id);
          if (d && d.ports.length > 4) openPorts(d.id);
        }}
        onEdgeClick={(_, e) => select({ type: 'link', id: (e as LinkEdgeType).data?.linkIds?.[0] ?? e.id })}
        onPaneClick={() => select(null)}
        onDelete={({ nodes: ns, edges: es }) => {
          if (es.length) removeLinks(es.flatMap((e) => (e as LinkEdgeType).data?.linkIds ?? [e.id]));
          const areaIds = ns.filter((n) => n.type === 'area').map((n) => n.id);
          const deviceIds = ns.filter((n) => n.type !== 'area').map((n) => n.id);
          if (areaIds.length) removeAreas(areaIds);
          if (deviceIds.length) removeDevices(deviceIds);
        }}
        deleteKeyCode={['Delete', 'Backspace']}
        snapToGrid
        snapGrid={[10, 10]}
        fitView
        fitViewOptions={{ padding: 0.15 }}
        minZoom={0.15}
        maxZoom={2.5}
        colorMode={theme}
        proOptions={{ hideAttribution: true }}
        connectionLineStyle={{ stroke: '#818cf8', strokeWidth: 2, strokeDasharray: '6 4' }}
      >
        <Background variant={BackgroundVariant.Dots} gap={22} size={1.4} color="var(--grid)" />
        <MiniMap
          pannable
          zoomable
          className="minimap"
          style={{ width: 180, height: 120 }}
          nodeColor={(n) =>
            n.type === 'area' ? `${(n as AreaNodeType).data.color}30` : KINDS[(n as DeviceNodeType).data.device.kind].colors[0]
          }
          nodeBorderRadius={8}
          maskColor="var(--minimap-mask)"
        />
        <Controls showInteractive={false} className="flow-controls" />
        <Panel position="top-center" className="toolbar-float">
          <button className={`chip ${showPorts ? 'on' : ''}`} onClick={() => setShowPorts(!showPorts)} title="Show port names on links">
            <Tag size={14} /> Ports
          </button>
          <button className={`chip ${animate ? 'on' : ''}`} onClick={() => setAnimate(!animate)} title="Animate traffic flow">
            <Activity size={14} /> Traffic
          </button>
          <button
            className={`chip ${showHidden ? 'on' : ''}`}
            onClick={() => setShowHidden(!showHidden)}
            disabled={!hiddenCount && !showHidden}
            title={hiddenCount ? `Show the ${hiddenCount} device(s) hidden from the topology, faded, so you can un-hide them` : 'No hidden devices'}
          >
            {showHidden ? <Eye size={14} /> : <EyeOff size={14} />} Hidden{hiddenCount ? ` (${hiddenCount})` : ''}
          </button>
          <span className="toolbar-sep" />
          <AreaMenu />
          <button className="chip" onClick={runLayout} title="Arrange devices automatically">
            <Wand2 size={14} /> Auto-layout
          </button>
          <button className="chip" onClick={() => rf.fitView({ padding: 0.15, duration: 400 })} title="Fit to screen">
            <Maximize size={14} />
          </button>
          <button className="chip" onClick={exportPng} title="Export as PNG">
            <ImageDown size={14} />
          </button>
        </Panel>
        {project.devices.length === 0 && (
          <Panel position="top-left" className="empty-hint">
            <div>
              <strong>Start building</strong>
              <p>Drag devices from the library onto the canvas, then drag from a device's edge to another to connect them.</p>
            </div>
          </Panel>
        )}
      </ReactFlow>
    </div>
  );
}

export function TopologyView() {
  return (
    <ReactFlowProvider>
      <Flow />
    </ReactFlowProvider>
  );
}
