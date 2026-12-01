import { Search } from 'lucide-react';
import { useState } from 'react';
import { KINDS, KIND_ORDER } from '../catalog';
import type { DeviceKind } from '../types';
import { DeviceIcon } from './DeviceIcon';

export const KIND_MIME = 'application/x-networkdraft-kind';

export function Palette({ filter, hint }: { filter?: (k: DeviceKind) => boolean; hint: string }) {
  const [q, setQ] = useState('');
  const kinds = KIND_ORDER.filter((k) => (!filter || filter(k)) && KINDS[k].label.toLowerCase().includes(q.toLowerCase()));
  const groups = [...new Set(kinds.map((k) => KINDS[k].group))];
  return (
    <aside className="palette panel">
      <div className="panel-title">Device library</div>
      <label className="search">
        <Search size={14} />
        <input placeholder="Search devices…" value={q} onChange={(e) => setQ(e.target.value)} />
      </label>
      <div className="palette-scroll">
        {groups.map((g) => (
          <div key={g} className="palette-group">
            <div className="palette-group-title">{g}</div>
            <div className="palette-grid">
              {kinds
                .filter((k) => KINDS[k].group === g)
                .map((k) => (
                  <div
                    key={k}
                    className="palette-item"
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.setData(KIND_MIME, k);
                      e.dataTransfer.setData(`${KIND_MIME}-h${Math.max(1, KINDS[k].heightU)}`, '');
                      e.dataTransfer.effectAllowed = 'copy';
                    }}
                    title={`Drag to add a ${KINDS[k].label}`}
                  >
                    <DeviceIcon kind={k} size={34} radius={10} />
                    <span>{KINDS[k].label}</span>
                  </div>
                ))}
            </div>
          </div>
        ))}
      </div>
      <div className="palette-hint">{hint}</div>
    </aside>
  );
}
