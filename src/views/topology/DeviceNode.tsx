import { Handle, Position, useConnection, type Node, type NodeProps } from '@xyflow/react';
import { TriangleAlert } from 'lucide-react';
import { memo } from 'react';
import { KINDS, STATUS_COLORS } from '../../catalog';
import type { Device } from '../../types';
import { DeviceIcon } from '../../components/DeviceIcon';

export type DeviceNodeType = Node<{ device: Device; linkCount: number; ghost?: boolean; dupIp?: boolean }, 'device'>;

const SIDES = [Position.Top, Position.Right, Position.Bottom, Position.Left];

function DeviceNodeImpl({ id, data, selected }: NodeProps<DeviceNodeType>) {
  const { device, linkCount, ghost, dupIp } = data;
  // While a link is being dragged, the whole card becomes a drop target.
  const connecting = useConnection((c) => c.inProgress && c.fromNode.id !== id);
  const meta = KINDS[device.kind];
  const usedPorts = device.ports.filter((p) => p.status === 'up').length;
  return (
    <div className={`device-node ${selected ? 'selected' : ''} ${connecting ? 'drop-target' : ''} ${ghost ? 'ghost' : ''} status-${device.status}`} style={{ ['--accent' as string]: meta.colors[0] }}>
      {SIDES.map((side) => (
        <Handle key={side} id={side} type="source" position={side} className="device-handle" />
      ))}
      {connecting && <Handle id="body" type="target" position={Position.Top} className="body-handle" />}
      <div className="device-node-icon">
        <DeviceIcon kind={device.kind} size={42} />
        <span className="status-dot" style={{ background: STATUS_COLORS[device.status] }} title={device.status} />
      </div>
      <div className="device-node-body">
        <div className="device-node-name">{device.name}</div>
        <div className={`device-node-ip ${dupIp ? 'dup' : ''}`} title={dupIp ? `Duplicate IP: another device also uses ${device.ip}` : undefined}>
          {device.ip || meta.label}
          {dupIp && <TriangleAlert size={11} />}
        </div>
        {device.ports.length > 0 && (
          <div className="device-node-meta">
            <span>{usedPorts}/{device.ports.length} ports</span>
            {linkCount > 0 && <span>· {linkCount} link{linkCount > 1 ? 's' : ''}</span>}
          </div>
        )}
      </div>
    </div>
  );
}

export const DeviceNode = memo(DeviceNodeImpl);
