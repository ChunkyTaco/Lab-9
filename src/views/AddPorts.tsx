import { Plus } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { makePorts } from '../catalog';
import { Field, Segmented, Select } from '../components/fields';
import { useStore } from '../store';
import type { Device, PortKind } from '../types';

const KIND_DEFAULTS: Record<PortKind, { label: string; prefix: string; start: number; speeds: string[]; speed: string }> = {
  rj45: { label: 'RJ45', prefix: 'Gi1/0/', start: 1, speeds: ['100M', '1G', '2.5G', '5G', '10G'], speed: '1G' },
  sfp: { label: 'SFP', prefix: 'Te1/1/', start: 1, speeds: ['1G', '10G', '25G', '50G'], speed: '10G' },
  qsfp: { label: 'QSFP', prefix: 'Hu1/2/', start: 1, speeds: ['40G', '100G', '200G', '400G'], speed: '100G' },
  mgmt: { label: 'Mgmt', prefix: 'mgmt', start: 0, speeds: ['100M', '1G'], speed: '1G' },
  console: { label: 'Console', prefix: 'con', start: 0, speeds: ['Serial'], speed: 'Serial' },
};

const QUICK_COUNTS = [1, 2, 4, 8, 12, 24, 48];

/** Next free name for a port kind, following the device's existing naming where there is one. */
function suggest(device: Device, kind: PortKind) {
  const same = device.ports.filter((p) => p.kind === kind);
  const last = same[same.length - 1];
  const prefix = last ? last.name.replace(/\d+$/, '') : KIND_DEFAULTS[kind].prefix;
  const nums = device.ports
    .filter((p) => p.name.replace(/\d+$/, '') === prefix)
    .map((p) => Number(p.name.slice(prefix.length)))
    .filter((n) => Number.isFinite(n));
  return {
    prefix,
    start: nums.length ? Math.max(...nums) + 1 : KIND_DEFAULTS[kind].start,
    speed: last?.speed && KIND_DEFAULTS[kind].speeds.includes(last.speed) ? last.speed : KIND_DEFAULTS[kind].speed,
  };
}

export function AddPorts({ device }: { device: Device }) {
  const { addPorts } = useStore.getState();
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<PortKind>('rj45');
  const [count, setCount] = useState(8);
  const [prefix, setPrefix] = useState('');
  const [start, setStart] = useState(1);
  const [speed, setSpeed] = useState('1G');
  const [poe, setPoe] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  const reset = (k: PortKind) => {
    const s = suggest(device, k);
    setKind(k);
    setPrefix(s.prefix);
    setStart(s.start);
    setSpeed(s.speed);
    setPoe(k === 'rj45' && device.ports.some((p) => p.kind === 'rj45' && p.poe));
    setCount(k === 'mgmt' || k === 'console' ? 1 : k === 'qsfp' ? 2 : k === 'sfp' ? 4 : 8);
  };

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener('mousedown', close);
    return () => window.removeEventListener('mousedown', close);
  }, [open]);

  const n = Math.max(1, Math.min(96, Math.floor(count) || 1));
  const names = Array.from({ length: n }, (_, i) => `${prefix}${start + i}`);
  const taken = new Set(device.ports.map((p) => p.name));
  const clashes = names.filter((x) => taken.has(x));

  const add = () => {
    const ports = makePorts(n, {
      prefix,
      start,
      kind,
      speed,
      poe: kind === 'rj45' ? poe : undefined,
      mode: kind === 'mgmt' || kind === 'console' ? 'routed' : 'access',
    });
    addPorts(device.id, ports);
    setOpen(false);
  };

  return (
    <div className="menu-anchor" ref={ref}>
      <button
        className={`btn ${open ? 'on' : ''}`}
        onClick={() => {
          if (!open) reset(kind);
          setOpen(!open);
        }}
      >
        <Plus size={14} /> Add ports
      </button>
      {open && (
        <div className="menu add-ports" onKeyDown={(e) => e.key === 'Enter' && !clashes.length && add()}>
          <Field label="Port type">
            <Segmented<PortKind>
              value={kind}
              onChange={reset}
              options={(Object.keys(KIND_DEFAULTS) as PortKind[]).map((k) => ({ value: k, label: KIND_DEFAULTS[k].label }))}
            />
          </Field>
          <Field label="How many">
            <div className="count-row">
              <input
                className="input mono"
                type="number"
                min={1}
                max={96}
                value={count}
                onChange={(e) => setCount(Number(e.target.value))}
                autoFocus
              />
              {QUICK_COUNTS.map((c) => (
                <button key={c} className={`count-chip ${n === c ? 'on' : ''}`} onClick={() => setCount(c)}>
                  {c}
                </button>
              ))}
            </div>
          </Field>
          <div className="field-row">
            <Field label="Name prefix">
              <input className="input mono" value={prefix} onChange={(e) => setPrefix(e.target.value)} />
            </Field>
            <Field label="Start at">
              <input className="input mono" type="number" min={0} value={start} onChange={(e) => setStart(Math.max(0, Number(e.target.value) || 0))} />
            </Field>
          </div>
          <div className="field-row">
            <Field label="Speed">
              <Select<string> value={speed} onChange={setSpeed} options={KIND_DEFAULTS[kind].speeds.map((s) => ({ value: s, label: s }))} />
            </Field>
            {kind === 'rj45' && (
              <Field label="PoE">
                <Segmented<'on' | 'off'>
                  value={poe ? 'on' : 'off'}
                  onChange={(v) => setPoe(v === 'on')}
                  options={[
                    { value: 'on', label: 'On' },
                    { value: 'off', label: 'Off' },
                  ]}
                />
              </Field>
            )}
          </div>
          <div className={`add-preview ${clashes.length ? 'bad' : ''}`}>
            {clashes.length
              ? `${clashes.slice(0, 3).join(', ')}${clashes.length > 3 ? '…' : ''} already exist${clashes.length === 1 ? 's' : ''}. Change the prefix or start number.`
              : n === 1
                ? `Adds ${names[0]}`
                : `Adds ${names[0]} – ${names[n - 1]}`}
          </div>
          <button className="btn primary wide" disabled={clashes.length > 0} onClick={add}>
            <Plus size={14} /> Add {n} {KIND_DEFAULTS[kind].label} port{n > 1 ? 's' : ''}
          </button>
        </div>
      )}
    </div>
  );
}
