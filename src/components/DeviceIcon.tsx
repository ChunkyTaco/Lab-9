import { KINDS } from '../catalog';
import type { DeviceKind } from '../types';

export function DeviceIcon({ kind, size = 40, radius = 12 }: { kind: DeviceKind; size?: number; radius?: number }) {
  const meta = KINDS[kind];
  const Icon = meta.icon;
  return (
    <div
      className="device-icon"
      style={{
        width: size,
        height: size,
        borderRadius: radius,
        background: `linear-gradient(135deg, ${meta.colors[0]}, ${meta.colors[1]})`,
        boxShadow: `0 6px 18px -6px ${meta.colors[1]}`,
      }}
    >
      <Icon size={size * 0.52} strokeWidth={2} color="#fff" />
    </div>
  );
}
