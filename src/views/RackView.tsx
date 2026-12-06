import { Eye, EyeOff, PlugZap, Plus } from 'lucide-react';
import { fmtW, loadLevel, rackPower, sourceLoad } from '../power';
import { useState, type DragEvent } from 'react';
import { KINDS, STATUS_COLORS, freeCanvasSpot, shownOnTopology } from '../catalog';
import { KIND_MIME, Palette } from '../components/Palette';
import { DeviceIcon } from '../components/DeviceIcon';
import { rackFits, useStore } from '../store';
import type { Device, DeviceKind, Rack } from '../types';

const U_PX = 22;
const DEVICE_MIME = 'application/x-networkdraft-device';

/** Decorative faceplate details per device kind. */
function Faceplate({ device }: { device: Device }) {
  const h = Math.max(1, device.heightU);
  switch (device.kind) {
    case 'switch':
    case 'router':
    case 'firewall':
    case 'lb':
    case 'patch': {
      const copper = device.ports.filter((p) => p.kind === 'rj45').slice(0, 48);
      const sfp = device.ports.filter((p) => p.kind === 'sfp' || p.kind === 'qsfp').slice(0, 8);
      return (
        <div className="fp-ports">
          <div className="fp-port-grid" style={{ gridTemplateRows: `repeat(${copper.length > 12 ? 2 : 1}, 1fr)` }}>
            {copper.map((p) => (
              <span key={p.id} className={`fp-port ${p.status}`} />
            ))}
          </div>
          {sfp.length > 0 && (
            <div className="fp-port-grid sfp" style={{ gridTemplateRows: `repeat(${sfp.length > 4 ? 2 : 1}, 1fr)` }}>
              {sfp.map((p) => (
                <span key={p.id} className={`fp-port sfp ${p.status}`} />
              ))}
            </div>
          )}
        </div>
      );
    }
    case 'server':
    case 'storage': {
      const bays = device.kind === 'storage' ? 12 : h >= 2 ? 8 : 4;
      return (
        <div className="fp-bays" style={{ gridTemplateColumns: `repeat(${device.kind === 'storage' ? 6 : bays}, 1fr)`, gridTemplateRows: `repeat(${device.kind === 'storage' ? 2 : 1}, 1fr)` }}>
          {Array.from({ length: bays }, (_, i) => (
            <span key={i} className="fp-bay">
              <i />
            </span>
          ))}
        </div>
      );
    }
    case 'ups':
      return (
        <div className="fp-ups">
          <span className="fp-lcd">{device.status === 'offline' ? 'ON BATT' : '100% · 42%'}</span>
          <span className="fp-bars">
            {Array.from({ length: 5 }, (_, i) => (
              <i key={i} className={i < 4 ? 'on' : ''} />
            ))}
          </span>
        </div>
      );
    case 'pdu':
      return <PduFace device={device} />;
    default:
      return null;
  }
}

/** PDU outlets, lit where something is plugged in. */
function PduFace({ device }: { device: Device }) {
  const project = useStore((s) => s.project);
  const l = sourceLoad(project, device);
  const lvl = loadLevel(l.load, l.capacity);
  return (
    <div className="fp-pdu">
      <span className={`fp-lcd lvl-${lvl}`}>{fmtW(l.load)}</span>
      <span className="fp-outlets">
        {Array.from({ length: Math.min(l.outlets, 24) }, (_, i) => {
          const u = l.byOutlet.get(i + 1);
          return <i key={i} className={u ? 'on' : ''} title={`#${i + 1} ${u ? u.map((x) => x.device.name).join(', ') : 'free'}`} />;
        })}
      </span>
    </div>
  );
}

function RackUnitDevice({ device, rack }: { device: Device; rack: Rack }) {
  const selection = useStore((s) => s.selection);
  const links = useStore((s) => s.project.links);
  const { select, openPorts, updateDevice } = useStore.getState();
  const onTopology = shownOnTopology(device, links);
  const h = Math.max(1, device.heightU);
  const top = (rack.heightU - (device.rack!.u + h - 1)) * U_PX;
  const meta = KINDS[device.kind];
  const selected = selection?.type === 'device' && selection.id === device.id;
  return (
    <div
      className={`rack-device kind-${device.kind} ${selected ? 'selected' : ''}`}
      style={{ top, height: h * U_PX - 2, ['--accent' as string]: meta.colors[0], ['--accent2' as string]: meta.colors[1] }}
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData(DEVICE_MIME, device.id);
        e.dataTransfer.setData(`${DEVICE_MIME}-h${h}`, '');
        e.dataTransfer.setData(`${DEVICE_MIME}-id-${device.id}`, '');
        e.dataTransfer.effectAllowed = 'move';
      }}
      onClick={(e) => {
        e.stopPropagation();
        select({ type: 'device', id: device.id });
      }}
      onDoubleClick={() => device.ports.length > 4 && openPorts(device.id)}
      title={`${device.name} · ${device.model} · U${device.rack!.u}${h > 1 ? `–${device.rack!.u + h - 1}` : ''}`}
    >
      <span className="rack-ear" />
      <span className="rack-device-led" style={{ background: STATUS_COLORS[device.status] }} />
      <span className="rack-device-label">
        <b>{device.name}</b>
        {h > 1 && <small>{device.model}</small>}
      </span>
      <Faceplate device={device} />
      <button
        className={`rack-topo-toggle ${onTopology ? '' : 'off'}`}
        onClick={(e) => {
          e.stopPropagation();
          updateDevice(device.id, { hideOnTopology: onTopology });
        }}
        title={onTopology ? 'Shown on the topology. Click to hide it there.' : 'Hidden from the topology. Click to show it.'}
      >
        {onTopology ? <Eye size={11} /> : <EyeOff size={11} />}
      </button>
      <span className="rack-ear" />
    </div>
  );
}

function RackColumn({ rack }: { rack: Rack }) {
  const project = useStore((s) => s.project);
  const selection = useStore((s) => s.selection);
  const { placeInRack, select, addDevice } = useStore.getState();
  const [hover, setHover] = useState<{ u: number; h: number; ok: boolean } | null>(null);
  const devices = project.devices.filter((d) => d.rack?.rackId === rack.id);
  const used = devices.reduce((s, d) => s + Math.max(1, d.heightU), 0);
  const power = rackPower(project, rack);

  const dragHeight = (e: DragEvent): number => {
    const t = e.dataTransfer.types.find((x) => x.startsWith(`${DEVICE_MIME}-h`));
    if (t) return parseInt(t.slice(`${DEVICE_MIME}-h`.length), 10) || 1;
    const k = e.dataTransfer.types.find((x) => x.startsWith(`${KIND_MIME}-h`));
    return k ? parseInt(k.slice(`${KIND_MIME}-h`.length), 10) || 1 : 1;
  };
  const uFromEvent = (e: DragEvent, h: number) => {
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const fromTop = Math.floor((e.clientY - rect.top) / U_PX);
    // The cursor marks the top of the device
    return Math.min(rack.heightU - h + 1, Math.max(1, rack.heightU - fromTop - h + 1));
  };

  const onDragOver = (e: DragEvent) => {
    const types = e.dataTransfer.types;
    if (!types.includes(DEVICE_MIME) && !types.includes(KIND_MIME)) return;
    e.preventDefault();
    const h = dragHeight(e);
    const u = uFromEvent(e, h);
    // getData() is unavailable during dragover, so the dragged id is also encoded in a type name
    const idType = types.find((x) => x.startsWith(`${DEVICE_MIME}-id-`));
    const ignore = idType?.slice(`${DEVICE_MIME}-id-`.length);
    setHover({ u, h, ok: rackFits(project, rack.id, u, h, ignore) });
  };
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setHover(null);
    const id = e.dataTransfer.getData(DEVICE_MIME);
    const kind = e.dataTransfer.getData(KIND_MIME) as DeviceKind;
    if (id) {
      const d = project.devices.find((x) => x.id === id);
      if (!d) return;
      const u = uFromEvent(e, Math.max(1, d.heightU));
      if (!placeInRack(id, rack.id, u)) flash(e.currentTarget as HTMLElement);
    } else if (kind && KINDS[kind]?.rackable) {
      const h = Math.max(1, KINDS[kind].heightU);
      const u = uFromEvent(e, h);
      if (!rackFits(project, rack.id, u, h)) return flash(e.currentTarget as HTMLElement);
      // Created already mounted (one undo step), beside the existing topology rather than on top of it
      addDevice(kind, freeCanvasSpot(project.devices), { heightU: h, rack: { rackId: rack.id, u } });
    }
  };

  return (
    <div className="rack-col">
      <button
        className={`rack-header ${selection?.type === 'rack' && selection.id === rack.id ? 'selected' : ''}`}
        onClick={() => select({ type: 'rack', id: rack.id })}
      >
        <div className="rack-name">{rack.name}</div>
        <div className="muted small">{rack.location || `${rack.heightU}U rack`}</div>
        <div className="util-bar thin">
          <span style={{ width: `${(used / rack.heightU) * 100}%` }} />
        </div>
        <div className="rack-util-text">
          {used}/{rack.heightU}U used
          {power.draw > 0 && (
            <span className={`rack-power lvl-${loadLevel(power.draw, power.budget ?? 0)}`} title={power.budget ? `Power budget ${fmtW(power.budget)}` : 'Estimated draw'}>
              <PlugZap size={11} /> {fmtW(power.draw)}
              {power.budget ? ` / ${fmtW(power.budget)}` : ''}
            </span>
          )}
        </div>
      </button>
      <div className="rack-frame">
        <div className="rack-numbers">
          {Array.from({ length: rack.heightU }, (_, i) => (
            <span key={i} style={{ height: U_PX }}>
              {rack.heightU - i}
            </span>
          ))}
        </div>
        <div
          className="rack-slots"
          style={{ height: rack.heightU * U_PX }}
          onDragOver={onDragOver}
          onDragLeave={() => setHover(null)}
          onDrop={onDrop}
          onClick={() => select({ type: 'rack', id: rack.id })}
        >
          {Array.from({ length: rack.heightU }, (_, i) => (
            <span key={i} className="rack-slot" style={{ top: i * U_PX, height: U_PX }} />
          ))}
          {hover && (
            <div
              className={`rack-drop-ghost ${hover.ok ? '' : 'bad'}`}
              style={{ top: (rack.heightU - (hover.u + hover.h - 1)) * U_PX, height: hover.h * U_PX - 2 }}
            >
              U{hover.u}
            </div>
          )}
          {devices.map((d) => (
            <RackUnitDevice key={d.id} device={d} rack={rack} />
          ))}
        </div>
        <div className="rack-numbers right">
          {Array.from({ length: rack.heightU }, (_, i) => (
            <span key={i} style={{ height: U_PX }}>
              {rack.heightU - i}
            </span>
          ))}
        </div>
      </div>
      <div className="rack-feet">
        <span />
        <span />
      </div>
    </div>
  );
}

function flash(el: HTMLElement) {
  el.classList.remove('reject');
  void el.offsetWidth;
  el.classList.add('reject');
}

function Unracked() {
  const project = useStore((s) => s.project);
  const selection = useStore((s) => s.selection);
  const { select, unrack } = useStore.getState();
  const items = project.devices.filter((d) => KINDS[d.kind].rackable && !d.rack);
  return (
    <div
      className="unracked"
      onDragOver={(e) => e.dataTransfer.types.includes(DEVICE_MIME) && e.preventDefault()}
      onDrop={(e) => {
        const id = e.dataTransfer.getData(DEVICE_MIME);
        if (id) unrack(id);
      }}
    >
      <div className="section-title">Unracked equipment ({items.length})</div>
      <div className="unracked-list">
        {items.length === 0 && <div className="muted small">Everything rackable is mounted. Drop here to unmount.</div>}
        {items.map((d) => (
          <div
            key={d.id}
            className={`unracked-item ${selection?.id === d.id ? 'selected' : ''}`}
            draggable
            onDragStart={(e) => {
              e.dataTransfer.setData(DEVICE_MIME, d.id);
              e.dataTransfer.setData(`${DEVICE_MIME}-h${Math.max(1, d.heightU)}`, '');
              e.dataTransfer.setData(`${DEVICE_MIME}-id-${d.id}`, '');
            }}
            onClick={() => select({ type: 'device', id: d.id })}
          >
            <DeviceIcon kind={d.kind} size={26} radius={8} />
            <span>{d.name}</span>
            <small>{Math.max(1, d.heightU)}U</small>
          </div>
        ))}
      </div>
    </div>
  );
}

export function RackView() {
  const racks = useStore((s) => s.project.racks);
  const { addRack } = useStore.getState();
  return (
    <>
      <Palette filter={(k) => KINDS[k].rackable} hint="Drag equipment into a rack slot. Drag mounted gear to move it." />
      <div className="rack-view">
        <Unracked />
        <div className="rack-row">
          {racks.map((r) => (
            <RackColumn key={r.id} rack={r} />
          ))}
          <button className="rack-add" onClick={() => addRack()}>
            <Plus size={22} />
            Add rack
          </button>
        </div>
      </div>
    </>
  );
}
