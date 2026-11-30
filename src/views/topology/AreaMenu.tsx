import { useReactFlow } from '@xyflow/react';
import { ChevronDown, Group, Layers, Sparkles, SquareDashed } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { AREA_KINDS, boundsFor, ipInSubnet } from '../../areas';
import { useStore } from '../../store';
import type { Area, AreaKind, Device } from '../../types';

const ZONE_COLORS = ['#f43f5e', '#f97316', '#eab308', '#22c55e', '#14b8a6', '#0ea5e9', '#6366f1', '#a855f7'];

/** Toolbar dropdown for creating areas: blank, from the selection, or from VLAN subnets. */
export function AreaMenu() {
  const project = useStore((s) => s.project);
  const { addArea, addAreas } = useStore.getState();
  const rf = useReactFlow();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener('mousedown', close);
    return () => window.removeEventListener('mousedown', close);
  }, [open]);

  const selectedDevices = (): Device[] => {
    const ids = new Set(rf.getNodes().filter((n) => n.selected && n.type === 'device').map((n) => n.id));
    return project.devices.filter((d) => ids.has(d.id));
  };

  const centerRect = (w = 480, h = 280) => {
    const el = document.querySelector('.topology')!.getBoundingClientRect();
    const c = rf.screenToFlowPosition({ x: el.left + el.width / 2, y: el.top + el.height / 2 });
    return { position: { x: Math.round(c.x - w / 2), y: Math.round(c.y - h / 2) }, size: { width: w, height: h } };
  };

  const subnetMembers = (vlanId: number) => {
    const v = project.vlans.find((x) => x.id === vlanId);
    return v?.subnet ? project.devices.filter((d) => d.ip && ipInSubnet(d.ip, v.subnet)) : [];
  };

  const create = (kind: AreaKind, opts: Partial<Area> = {}, members: Device[] = []) => {
    const n = project.areas.filter((a) => a.kind === kind).length + 1;
    addArea({
      name: `${AREA_KINDS[kind].label} ${n}`,
      kind,
      color: kind === 'site' ? AREA_KINDS.site.color : ZONE_COLORS[project.areas.length % ZONE_COLORS.length],
      ...(boundsFor(members) ?? centerRect()),
      ...opts,
    });
    setOpen(false);
  };

  const groupAllVlans = () => {
    const list: Omit<Area, 'id'>[] = [];
    for (const v of project.vlans) {
      if (v.id === 1 || project.areas.some((a) => a.vlanId === v.id)) continue;
      const b = boundsFor(subnetMembers(v.id));
      if (b) list.push({ name: v.name, kind: 'vlan', vlanId: v.id, color: v.color, ...b });
    }
    if (!list.length) alert('No ungrouped VLANs have devices in their subnet. Set a subnet on the VLAN (Ports view) first.');
    addAreas(list);
    setOpen(false);
  };

  const sel = open ? selectedDevices() : [];

  return (
    <div className="menu-anchor" ref={ref}>
      <button className={`chip ${open ? 'on' : ''}`} onClick={() => setOpen(!open)} title="Add an area (VLAN, zone or site)">
        <SquareDashed size={14} /> Area <ChevronDown size={12} />
      </button>
      {open && (
        <div className="menu">
          {sel.length > 0 && (
            <button className="menu-item" onClick={() => create('zone', {}, sel)}>
              <Group size={14} /> Group {sel.length} selected device{sel.length > 1 ? 's' : ''}
              <kbd>Ctrl G</kbd>
            </button>
          )}
          <button className="menu-item" onClick={() => create('zone')}>
            <AREA_KINDS.zone.icon size={14} /> Blank zone
          </button>
          <button className="menu-item" onClick={() => create('site')}>
            <AREA_KINDS.site.icon size={14} /> Site / building
          </button>
          <div className="menu-sep" />
          <div className="menu-label">VLAN areas</div>
          {project.vlans
            .filter((v) => v.id !== 1)
            .map((v) => {
              const exists = project.areas.some((a) => a.vlanId === v.id);
              const members = subnetMembers(v.id);
              return (
                <button
                  key={v.id}
                  className="menu-item"
                  onClick={() => create('vlan', { name: v.name, vlanId: v.id, color: v.color }, members)}
                  title={members.length ? `Wraps ${members.length} device(s) in ${v.subnet}` : 'Creates an empty area in the middle of the view'}
                >
                  <i className="menu-swatch" style={{ background: v.color }} />
                  <span className="grow">
                    {v.id} · {v.name}
                  </span>
                  <small className="muted">{exists ? 'exists' : members.length ? `${members.length} dev` : 'empty'}</small>
                </button>
              );
            })}
          <div className="menu-sep" />
          <button className="menu-item" onClick={groupAllVlans}>
            <Sparkles size={14} /> Auto-group devices by VLAN subnet
          </button>
          <div className="menu-hint">
            <Layers size={12} /> Devices belong to an area when they sit inside it. Drag an area by its header to move everything in it.
          </div>
        </div>
      )}
    </div>
  );
}
