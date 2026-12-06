import { Plug, PlugZap, Plus, X } from 'lucide-react';
import { DEFAULT_WATTS, isPassThrough, isPowerSource } from '../catalog';
import { capacityOf, deviceDraw, fmtW, freeOutlet, loadLevel, outletCount, powerSources, rackPower, sourceLoad, type SourceLoad } from '../power';
import { useStore } from '../store';
import type { Device, PowerFeed, Project, Rack } from '../types';
import { Field, Select, TextInput } from './fields';

const PSU_LABELS = ['PSU A', 'PSU B', 'PSU C', 'PSU D'];

/** Power draw, PSU feeds and (for UPS/PDU) outlets and load. */
export function PowerPanel({ device: d, project }: { device: Device; project: Project }) {
  const { updateDevice } = useStore.getState();
  if (d.kind === 'cloud' || isPassThrough(d)) return null;
  const feeds = d.feeds ?? [];
  const sources = powerSources(project).filter((s) => s.id !== d.id);
  const setFeeds = (next: PowerFeed[]) => updateDevice(d.id, { feeds: next.length ? next : undefined });
  const draw = deviceDraw(project, d);

  const addFeed = () => {
    // Prefer a source the device isn't already on (A+B feeds), in its own rack
    const used = new Set(feeds.map((f) => f.sourceId));
    const ranked = [...sources].sort(
      (a, b) =>
        Number(used.has(a.id)) - Number(used.has(b.id)) ||
        Number(b.rack?.rackId === d.rack?.rackId && !!d.rack) - Number(a.rack?.rackId === d.rack?.rackId && !!d.rack),
    );
    for (const s of ranked) {
      const o = freeOutlet(project, s);
      if (o) return setFeeds([...feeds, { sourceId: s.id, outlet: o }]);
    }
    alert(sources.length ? 'Every UPS / PDU outlet is in use. Add outlets or another PDU.' : 'Add a UPS or PDU first.');
  };

  return (
    <div className="power-card">
      <div className="sync-head">
        <PlugZap size={14} />
        <b>Power</b>
        <span className="muted small">{fmtW(draw)}</span>
      </div>
      <Field label="Draw (watts)" hint={d.powerW === undefined ? `Typical for this type: ${DEFAULT_WATTS[d.kind]} W` : undefined}>
        <TextInput
          mono
          value={d.powerW === undefined ? '' : String(d.powerW)}
          placeholder={String(DEFAULT_WATTS[d.kind])}
          onCommit={(v) => {
            const n = Number(v);
            updateDevice(d.id, { powerW: v.trim() === '' || !Number.isFinite(n) || n < 0 ? undefined : Math.round(n) });
          }}
        />
      </Field>
      {(feeds.length > 0 || sources.length > 0) && (
        <div className="feed-list">
          {feeds.map((f, i) => {
            const src = project.devices.find((x) => x.id === f.sourceId);
            const taken = src ? sourceLoad(project, src).byOutlet : new Map();
            return (
              <div key={i} className="feed-row">
                <span className="feed-psu">{PSU_LABELS[i] ?? `PSU ${i + 1}`}</span>
                <Select<string>
                  value={f.sourceId}
                  onChange={(sourceId) => {
                    const s = project.devices.find((x) => x.id === sourceId);
                    setFeeds(feeds.map((x, k) => (k === i ? { sourceId, outlet: (s && freeOutlet(project, s)) || 1 } : x)));
                  }}
                  options={sources.map((s) => ({ value: s.id, label: s.name }))}
                />
                <Select<number>
                  value={f.outlet}
                  onChange={(outlet) => setFeeds(feeds.map((x, k) => (k === i ? { ...x, outlet } : x)))}
                  options={Array.from({ length: src ? outletCount(src) : 0 }, (_, k) => k + 1).map((n) => {
                    const other = (taken.get(n) ?? []).find((u: { device: Device }) => u.device.id !== d.id);
                    return { value: n, label: `#${n}${other ? ` · ${other.device.name}` : ''}`, disabled: !!other };
                  })}
                />
                <button className="icon-btn" title="Remove feed" onClick={() => setFeeds(feeds.filter((_, k) => k !== i))}>
                  <X size={13} />
                </button>
              </div>
            );
          })}
          {feeds.length < 4 && sources.length > 0 && (
            <button className="link-btn" onClick={addFeed}>
              <Plus size={12} /> {feeds.length ? 'Add redundant feed' : 'Plug into a UPS / PDU'}
            </button>
          )}
          {feeds.length === 0 && draw > 0 && !isPowerSource(d) && <div className="muted small">Not plugged in anywhere yet.</div>}
          {feeds.length > 1 && <div className="muted small">Load splits across {feeds.length} feeds; each must carry it all if the other fails.</div>}
        </div>
      )}
      {isPowerSource(d) && <SourceDetail source={d} project={project} />}
    </div>
  );
}

function SourceDetail({ source, project }: { source: Device; project: Project }) {
  const { updateDevice, select } = useStore.getState();
  const s: SourceLoad = sourceLoad(project, source);
  const cap = capacityOf(source);
  return (
    <>
      <div className="field-row">
        <Field label="Outlets">
          <TextInput
            mono
            value={String(outletCount(source))}
            onCommit={(v) => {
              const n = Math.round(Number(v));
              if (n >= 1 && n <= 96) updateDevice(source.id, { outlets: n });
            }}
          />
        </Field>
        <Field label="Capacity (W)">
          <TextInput
            mono
            value={String(cap)}
            onCommit={(v) => {
              const n = Math.round(Number(v));
              if (n > 0) updateDevice(source.id, { capacityW: n });
            }}
          />
        </Field>
      </div>
      <LoadBar load={s.load} failover={s.failover} capacity={cap} />
      <div className="outlet-grid">
        {Array.from({ length: s.outlets }, (_, i) => {
          const uses = s.byOutlet.get(i + 1) ?? [];
          return (
            <button
              key={i}
              className={`outlet ${uses.length ? 'on' : ''} ${uses.length > 1 ? 'clash' : ''}`}
              title={uses.length ? uses.map((u) => `${u.device.name} · ${fmtW(u.watts)}`).join('\n') : `Outlet ${i + 1} free`}
              onClick={() => uses[0] && select({ type: 'device', id: uses[0].device.id })}
            >
              <Plug size={11} />
              <span className="outlet-n">{i + 1}</span>
              <span className="outlet-dev">{uses.map((u) => u.device.name).join(', ') || 'free'}</span>
              {uses.length > 0 && <span className="outlet-w">{fmtW(uses.reduce((a, u) => a + u.watts, 0))}</span>}
            </button>
          );
        })}
      </div>
      {s.invalid.length > 0 && (
        <div className="warn-text small">
          {s.invalid.map((u) => `${u.device.name} is on outlet ${u.outlet}, which doesn't exist`).join('; ')}
        </div>
      )}
    </>
  );
}

export function LoadBar({ load, failover, capacity, label = 'Load' }: { load: number; failover?: number; capacity?: number; label?: string }) {
  const lvl = loadLevel(load, capacity ?? 0);
  const failLvl = failover !== undefined ? loadLevel(failover, capacity ?? 0) : 'ok';
  const pct = (w: number) => (capacity ? Math.min(100, (w / capacity) * 100) : 0);
  return (
    <div className="load-wrap">
      <div className="load-text small">
        <span>
          {label} <b>{fmtW(load)}</b>
          {capacity ? <span className="muted"> of {fmtW(capacity)} · {Math.round((load / capacity) * 100)}%</span> : null}
        </span>
        {failover !== undefined && failover > load + 0.5 && (
          <span className={`muted ${failLvl !== 'ok' ? `lvl-${failLvl}` : ''}`} title="If every redundant feed's partner fails">
            failover {fmtW(failover)}
          </span>
        )}
      </div>
      {capacity ? (
        <div className={`load-bar lvl-${lvl}`}>
          {failover !== undefined && <span className="fail" style={{ width: `${pct(failover)}%` }} />}
          <span className="now" style={{ width: `${pct(load)}%` }} />
          <i style={{ left: '80%' }} />
        </div>
      ) : null}
    </div>
  );
}

/** Rack power budget editor and summary. */
export function RackPowerPanel({ rack, project }: { rack: Rack; project: Project }) {
  const { updateRack, select } = useStore.getState();
  const p = rackPower(project, rack);
  return (
    <div className="power-card">
      <div className="sync-head">
        <PlugZap size={14} />
        <b>Power</b>
        <span className="muted small">{fmtW(p.draw)}</span>
      </div>
      <Field label="Power budget (W)" hint="What the room / circuit can supply to this rack">
        <TextInput
          mono
          value={rack.powerBudgetW ? String(rack.powerBudgetW) : ''}
          placeholder="e.g. 5000"
          onCommit={(v) => {
            const n = Math.round(Number(v));
            updateRack(rack.id, { powerBudgetW: v.trim() && n > 0 ? n : undefined });
          }}
        />
      </Field>
      <LoadBar load={p.draw} capacity={p.budget} label="Draw" />
      {p.sources.map((s) => {
        const l = sourceLoad(project, s);
        return (
          <button key={s.id} className="source-row" onClick={() => select({ type: 'device', id: s.id })}>
            <span className="strong">{s.name}</span>
            <LoadBar load={l.load} failover={l.failover} capacity={l.capacity} label={`${l.byOutlet.size}/${l.outlets} outlets ·`} />
          </button>
        );
      })}
      {p.unfed.length > 0 && (
        <div className="warn-text small">
          Not plugged in: {p.unfed.map((d) => d.name).join(', ')}
        </div>
      )}
    </div>
  );
}
