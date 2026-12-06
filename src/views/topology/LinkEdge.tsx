import {
  BaseEdge,
  EdgeLabelRenderer,
  Position,
  getBezierPath,
  useInternalNode,
  type Edge,
  type EdgeProps,
  type InternalNode,
} from '@xyflow/react';
import { memo } from 'react';
import { LINK_STYLES } from '../../catalog';
import type { Link } from '../../types';

export type LinkEdgeType = Edge<
  { link: Link; sourcePortName?: string; targetPortName?: string; down: boolean; showPorts: boolean; animate: boolean; via?: string[]; linkIds?: string[] },
  'link'
>;

/** Pick the side of `a` that faces `b`, and return the attachment point on that side. */
function attach(a: InternalNode, b: InternalNode): { x: number; y: number; pos: Position } {
  const aw = a.measured.width ?? 0;
  const ah = a.measured.height ?? 0;
  const bw = b.measured.width ?? 0;
  const bh = b.measured.height ?? 0;
  const ax = a.internals.positionAbsolute.x + aw / 2;
  const ay = a.internals.positionAbsolute.y + ah / 2;
  const bx = b.internals.positionAbsolute.x + bw / 2;
  const by = b.internals.positionAbsolute.y + bh / 2;
  const dx = bx - ax;
  const dy = by - ay;
  // Normalise by box size so wide nodes prefer top/bottom attachment
  if (Math.abs(dx) / (aw || 1) > Math.abs(dy) / (ah || 1) * 1.15) {
    return dx > 0 ? { x: ax + aw / 2, y: ay, pos: Position.Right } : { x: ax - aw / 2, y: ay, pos: Position.Left };
  }
  return dy > 0 ? { x: ax, y: ay + ah / 2, pos: Position.Bottom } : { x: ax, y: ay - ah / 2, pos: Position.Top };
}

function LinkEdgeImpl({ id, source, target, data, selected }: EdgeProps<LinkEdgeType>) {
  const s = useInternalNode(source);
  const t = useInternalNode(target);
  if (!s || !t || !data) return null;

  const a = attach(s, t);
  const b = attach(t, s);
  const [path, lx, ly] = getBezierPath({
    sourceX: a.x,
    sourceY: a.y,
    sourcePosition: a.pos,
    targetX: b.x,
    targetY: b.y,
    targetPosition: b.pos,
  });
  const { link, down } = data;
  const style = LINK_STYLES[link.type];
  const color = down ? '#ef4444' : style.color;
  const width = /100G|40G|25G/.test(link.speed) ? 4 : /10G/.test(link.speed) ? 3 : 2;

  const portLabel = (x: number, y: number, pos: Position, text?: string) => {
    if (!text) return null;
    const off = 18;
    const ox = pos === Position.Left ? -off : pos === Position.Right ? off : 0;
    const oy = pos === Position.Top ? -off : pos === Position.Bottom ? off : 0;
    return (
      <div className="port-chip nodrag nopan" style={{ transform: `translate(-50%,-50%) translate(${x + ox}px,${y + oy}px)` }}>
        {text}
      </div>
    );
  };

  return (
    <>
      <BaseEdge
        id={id}
        path={path}
        interactionWidth={18}
        style={{
          stroke: color,
          strokeWidth: selected ? width + 1.5 : width,
          strokeDasharray: down ? '6 6' : style.dash,
          opacity: down ? 0.75 : 0.9,
          filter: selected ? `drop-shadow(0 0 6px ${color})` : undefined,
        }}
      />
      {data.animate && !down && link.type !== 'wireless' && (
        <path d={path} className="edge-flow" style={{ stroke: color }} fill="none" />
      )}
      <EdgeLabelRenderer>
        <div
          className={`edge-label nodrag nopan ${selected ? 'selected' : ''}`}
          style={{ transform: `translate(-50%,-50%) translate(${lx}px,${ly}px)`, ['--c' as string]: color }}
        >
          <span className="edge-dot" />
          {link.label ? `${link.label} · ${link.speed}` : link.speed}
          {data.via && (
            <span className="edge-via" title={`Runs through ${data.via.join(' → ')}`}>
              via {data.via[0]}
              {data.via.length > 1 ? ` +${data.via.length - 1}` : ''}
            </span>
          )}
        </div>
        {(data.showPorts || selected) && (
          <>
            {portLabel(a.x, a.y, a.pos, data.sourcePortName)}
            {portLabel(b.x, b.y, b.pos, data.targetPortName)}
          </>
        )}
      </EdgeLabelRenderer>
    </>
  );
}

export const LinkEdge = memo(LinkEdgeImpl);
