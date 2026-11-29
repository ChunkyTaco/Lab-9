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
import { Activity, Boxes, ImageDown, Maximize, Tag, Wand2 } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, type DragEvent } from 'react';
import { KINDS } from '../../catalog';
import { useStore } from '../../store';
import type { Device, DeviceKind, Project } from '../../types';
import { DeviceNode, type DeviceNodeType } from './DeviceNode';
import { LinkEdge, type LinkEdgeType } from './LinkEdge';

const nodeTypes = { device: DeviceNode };
const edgeTypes = { link: LinkEdge };
const INFRA: DeviceKind[] = ['patch', 'ups'];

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
    ap: 6, pc: 7, phone: 7, camera: 7, patch: 8, ups: 8,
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
  const showInfra = useStore((s) => s.showInfra);
  const setShowInfra = useStore((s) => s.setShowInfra);
  const selection = useStore((s) => s.selection);
  const select = useStore((s) => s.select);
  const theme = useStore((s) => s.theme);
  const { moveDevices, removeDevices, removeLinks, addLink, addDevice, checkpoint, openPorts } = useStore.getState();
  const rf = useReactFlow();
  const [showPorts, setShowPorts] = useState(false);
  const [animate, setAnimate] = useState(true);

  const visible = useMemo(
    () => project.devices.filter((d) => showInfra || !INFRA.includes(d.kind) || project.links.some((l) => l.source === d.id || l.target === d.id)),
    [project.devices, project.links, showInfra],
  );

  const linkCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const l of project.links) {
      m.set(l.source, (m.get(l.source) ?? 0) + 1);
      m.set(l.target, (m.get(l.target) ?? 0) + 1);
    }
    return m;
  }, [project.links]);

  // Local node state keeps React Flow's measurements; the store stays the source of truth for data.
  const [nodes, setNodes] = useState<DeviceNodeType[]>([]);
  useEffect(() => {
    setNodes((prev) => {
      const prevMap = new Map(prev.map((n) => [n.id, n]));
      return visible.map((d) => {
        const old = prevMap.get(d.id);
        return {
          ...(old ?? {}),
          id: d.id,
          type: 'device' as const,
          position: old?.dragging ? old.position : d.position,
          data: { device: d, linkCount: linkCounts.get(d.id) ?? 0 },
          selected: selection?.type === 'device' && selection.id === d.id ? true : old?.selected ?? false,
        };
      });
    });
  }, [visible, linkCounts, selection]);

  const edges = useMemo<LinkEdgeType[]>(() => {
    const devs = new Map(project.devices.map((d) => [d.id, d]));
    const visibleIds = new Set(visible.map((d) => d.id));
    return project.links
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
          data: {
            link: l,
            sourcePortName: sp?.name,
            targetPortName: tp?.name,
            down: s.status === 'offline' || t.status === 'offline' || sp?.status === 'disabled' || tp?.status === 'disabled',
            showPorts,
            animate,
          },
        };
      });
  }, [project.links, project.devices, visible, selection, showPorts, animate]);

  const onNodesChange = useCallback((changes: NodeChange<DeviceNodeType>[]) => {
    setNodes((ns) => applyNodeChanges(changes.filter((c) => c.type !== 'remove'), ns));
  }, []);

  const onEdgesChange = useCallback((_: EdgeChange<LinkEdgeType>[]) => {}, []);

  const onConnect: OnConnect = useCallback((c) => addLink(c.source, c.target), [addLink]);

  const onDragOver = (e: DragEvent) => {
    if (e.dataTransfer.types.includes('application/x-netcanvas-kind')) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
    }
  };
  const onDrop = (e: DragEvent) => {
    const kind = e.dataTransfer.getData('application/x-netcanvas-kind') as DeviceKind;
    if (!kind || !KINDS[kind]) return;
    e.preventDefault();
    const pos = rf.screenToFlowPosition({ x: e.clientX, y: e.clientY });
    addDevice(kind, { x: Math.round(pos.x - 95), y: Math.round(pos.y - 32) });
  };

  const runLayout = () => {
    checkpoint();
    moveDevices(autoLayout(project, visible));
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
        onNodeDragStart={() => checkpoint()}
        onNodeDragStop={(_, __, dragged) =>
          moveDevices(Object.fromEntries(dragged.map((n) => [n.id, { x: Math.round(n.position.x), y: Math.round(n.position.y) }])))
        }
        onNodeClick={(_, n) => select({ type: 'device', id: n.id })}
        onNodeDoubleClick={(_, n) => {
          const d = project.devices.find((x) => x.id === n.id);
          if (d && d.ports.length > 4) openPorts(d.id);
        }}
        onEdgeClick={(_, e) => select({ type: 'link', id: e.id })}
        onPaneClick={() => select(null)}
        onDelete={({ nodes: ns, edges: es }) => {
          if (es.length) removeLinks(es.map((e) => e.id));
          if (ns.length) removeDevices(ns.map((n) => n.id));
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
          nodeColor={(n) => KINDS[(n as DeviceNodeType).data.device.kind].colors[0]}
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
          <button className={`chip ${showInfra ? 'on' : ''}`} onClick={() => setShowInfra(!showInfra)} title="Show patch panels and UPS units">
            <Boxes size={14} /> Infra
          </button>
          <span className="toolbar-sep" />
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
