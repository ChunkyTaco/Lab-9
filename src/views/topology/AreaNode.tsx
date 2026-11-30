import { NodeResizer, type Node, type NodeProps } from '@xyflow/react';
import { memo } from 'react';
import { AREA_KINDS } from '../../areas';
import { useStore } from '../../store';
import type { Area, Vlan } from '../../types';

export type AreaNodeType = Node<
  { area: Area; vlan?: Vlan; color: string; memberCount: number; mismatches: number; portDrift: number; dropHover: boolean },
  'area'
>;

function AreaNodeImpl({ data, selected }: NodeProps<AreaNodeType>) {
  const { area, vlan, color, memberCount, mismatches, portDrift, dropHover } = data;
  const Icon = AREA_KINDS[area.kind].icon;
  const { updateArea, checkpoint } = useStore.getState();
  return (
    <div
      className={`area-node kind-${area.kind} ${selected ? 'selected' : ''} ${dropHover ? 'drop-hover' : ''}`}
      style={{ ['--ac' as string]: color }}
    >
      <NodeResizer
        isVisible={selected}
        minWidth={240}
        minHeight={140}
        color={color}
        handleClassName="area-resize-handle"
        lineClassName="area-resize-line"
        onResizeStart={() => checkpoint()}
        onResizeEnd={(_, p) =>
          updateArea(area.id, {
            position: { x: Math.round(p.x), y: Math.round(p.y) },
            size: { width: Math.round(p.width), height: Math.round(p.height) },
          })
        }
      />
      <div className="area-header">
        <span className="area-badge">
          <Icon size={12} />
          {vlan ? `VLAN ${vlan.id}` : AREA_KINDS[area.kind].label}
        </span>
        <span className="area-name">{area.name}</span>
        {vlan?.subnet && <span className="area-subnet">{vlan.subnet}</span>}
        <span className="area-count" title="Devices inside this area">
          {memberCount}
        </span>
        {mismatches > 0 && (
          <span className="area-warn" title={`${mismatches} device(s) have an IP outside ${vlan?.subnet}`}>
            ! {mismatches}
          </span>
        )}
        {portDrift > 0 && (
          <span className="area-drift" title={`${portDrift} switch port(s) not on VLAN ${vlan?.id}. Select the area to sync them.`}>
            ⇄ {portDrift}
          </span>
        )}
      </div>
    </div>
  );
}

export const AreaNode = memo(AreaNodeImpl);
