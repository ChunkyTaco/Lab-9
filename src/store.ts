import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { isPortFull, portUsage, syncAutoDescriptions } from './cabling';
import { createDevice, uid } from './catalog';
import { emptyProject, sampleProject } from './sample';
import type { Area, Device, DeviceKind, Link, Port, Project, Rack, Selection, ViewId, Vlan } from './types';

const HISTORY_LIMIT = 100;
const STORAGE_KEY = 'networkdraft-v1';

// One-time move of work saved under the app's previous name
try {
  const legacy = localStorage.getItem('netcanvas-v1');
  if (legacy && !localStorage.getItem(STORAGE_KEY)) localStorage.setItem(STORAGE_KEY, legacy);
} catch {
  /* storage unavailable */
}

interface State {
  project: Project;
  past: Project[];
  future: Project[];
  view: ViewId;
  selection: Selection;
  theme: 'dark' | 'light';
  /** Device whose faceplate is shown in the Ports view */
  portsDeviceId: string | null;
  /** Show devices that are hidden from the topology, ghosted, so they can be un-hidden */
  showHidden: boolean;

  setView: (v: ViewId) => void;
  select: (s: Selection) => void;
  toggleTheme: () => void;
  setShowHidden: (v: boolean) => void;
  openPorts: (deviceId: string) => void;

  undo: () => void;
  redo: () => void;
  /** Push the current project onto the undo stack without changing it (used before drags). */
  checkpoint: () => void;

  setProjectName: (name: string) => void;
  loadProject: (p: Project) => void;
  newProject: () => void;
  /** Replace the project with an edited copy as one undo step (CSV import). */
  applyProject: (p: Project) => void;
  loadSample: () => void;

  addDevice: (kind: DeviceKind, position: { x: number; y: number }, extra?: Partial<Device>) => string;
  updateDevice: (id: string, patch: Partial<Device>) => void;
  moveDevices: (positions: Record<string, { x: number; y: number }>) => void;
  removeDevices: (ids: string[]) => void;
  duplicateDevice: (id: string) => string | null;

  addLink: (source: string, target: string, sourcePort?: string, targetPort?: string) => string | null;
  updateLink: (id: string, patch: Partial<Link>) => void;
  removeLinks: (ids: string[]) => void;

  updatePorts: (deviceId: string, portIds: string[], patch: Partial<Port>) => void;
  /** Apply per-port patches across devices as a single undo step. */
  applyPortPatches: (patches: { deviceId: string; portId: string; patch: Partial<Port> }[]) => void;
  addPorts: (deviceId: string, ports: Port[]) => void;
  removePorts: (deviceId: string, portIds: string[]) => void;

  addRack: () => string;
  updateRack: (id: string, patch: Partial<Rack>) => void;
  removeRack: (id: string) => void;
  placeInRack: (deviceId: string, rackId: string, u: number) => boolean;
  unrack: (deviceId: string) => void;

  upsertVlan: (v: Vlan, previousId?: number) => void;
  removeVlan: (id: number) => void;

  addArea: (area: Omit<Area, 'id'>) => string;
  addAreas: (areas: Omit<Area, 'id'>[]) => void;
  updateArea: (id: string, patch: Partial<Area>) => void;
  removeAreas: (ids: string[]) => void;
  /** Move areas and devices together without recording history (call checkpoint() first). */
  moveItems: (moves: {
    devices?: Record<string, { x: number; y: number }>;
    areas?: Record<string, Partial<Pick<Area, 'position' | 'size'>>>;
  }) => void;
}

/** Fill in fields added after a project file was saved. */
export function normalizeProject(p: Project): Project {
  return { ...p, areas: Array.isArray(p.areas) ? p.areas : [], vlans: p.vlans ?? [] };
}

/** Returns true if a device of height h fits at position u in rack, ignoring `ignoreId`. */
export function rackFits(project: Project, rackId: string, u: number, h: number, ignoreId?: string): boolean {
  const rack = project.racks.find((r) => r.id === rackId);
  if (!rack) return false;
  const hh = Math.max(1, h);
  if (u < 1 || u + hh - 1 > rack.heightU) return false;
  return !project.devices.some((d) => {
    if (d.id === ignoreId || d.rack?.rackId !== rackId) return false;
    const a = d.rack.u;
    const b = a + Math.max(1, d.heightU) - 1;
    return u <= b && u + hh - 1 >= a;
  });
}

export function usedPortIds(links: Link[]): Set<string> {
  const s = new Set<string>();
  for (const l of links) {
    if (l.sourcePort) s.add(l.sourcePort);
    if (l.targetPort) s.add(l.targetPort);
  }
  return s;
}

function pickFreePort(device: Device, usage: Map<string, number>): Port | undefined {
  const free = device.ports.filter((p) => !isPortFull(device, p.id, usage) && p.status !== 'disabled');
  return free.find((p) => p.kind !== 'mgmt' && p.kind !== 'console') ?? free[0];
}

function namesChanged(a: Project, b: Project) {
  if (a.devices === b.devices) return false;
  if (a.devices.length !== b.devices.length) return true;
  return a.devices.some((d, i) => {
    const e = b.devices[i];
    return d.id !== e.id || d.name !== e.name || d.ports !== e.ports;
  });
}

/** Ports used by `removed` links that no `remaining` link still uses. */
function freedPorts(removed: Link[], remaining: Link[]): Set<string> {
  const still = usedPortIds(remaining);
  return new Set([...usedPortIds(removed)].filter((id) => !still.has(id)));
}

export const useStore = create<State>()(
  persist(
    (set, get) => {
      /** Apply a change to the project, recording history unless record === false. */
      const mutate = (fn: (p: Project) => Project, record = true) => {
        const { project, past } = get();
        let next = fn(project);
        if (next === project) return;
        if (next.links !== project.links || namesChanged(project, next)) next = syncAutoDescriptions(next);
        set(
          record
            ? { project: next, past: [...past, project].slice(-HISTORY_LIMIT), future: [] }
            : { project: next },
        );
      };
      const mapDevice = (id: string, fn: (d: Device) => Device) => (p: Project) => ({
        ...p,
        devices: p.devices.map((d) => (d.id === id ? fn(d) : d)),
      });

      return {
        project: sampleProject(),
        past: [],
        future: [],
        view: 'topology',
        selection: null,
        theme: 'dark',
        portsDeviceId: null,
        showHidden: false,

        setView: (view) => set({ view }),
        select: (selection) => set({ selection }),
        toggleTheme: () => set({ theme: get().theme === 'dark' ? 'light' : 'dark' }),
        setShowHidden: (showHidden) => set({ showHidden }),
        openPorts: (deviceId) => set({ portsDeviceId: deviceId, view: 'ports', selection: { type: 'device', id: deviceId } }),

        undo: () => {
          const { past, project, future } = get();
          if (!past.length) return;
          set({ project: past[past.length - 1], past: past.slice(0, -1), future: [project, ...future] });
        },
        redo: () => {
          const { past, project, future } = get();
          if (!future.length) return;
          set({ project: future[0], future: future.slice(1), past: [...past, project] });
        },
        checkpoint: () => {
          const { past, project } = get();
          set({ past: [...past, project].slice(-HISTORY_LIMIT), future: [] });
        },

        setProjectName: (name) => mutate((p) => ({ ...p, name })),
        loadProject: (project) => {
          get().checkpoint();
          set({ project: normalizeProject(project), selection: null, portsDeviceId: null });
        },
        newProject: () => get().loadProject(emptyProject()),
        applyProject: (next) => mutate(() => normalizeProject(next)),
        loadSample: () => get().loadProject(sampleProject()),

        addDevice: (kind, position, extra) => {
          const d = { ...createDevice(kind, position, get().project.devices), ...extra };
          mutate((p) => ({ ...p, devices: [...p.devices, d] }));
          set({ selection: { type: 'device', id: d.id } });
          return d.id;
        },
        updateDevice: (id, patch) => mutate(mapDevice(id, (d) => ({ ...d, ...patch }))),
        moveDevices: (positions) =>
          mutate(
            (p) => ({
              ...p,
              devices: p.devices.map((d) => (positions[d.id] ? { ...d, position: positions[d.id] } : d)),
            }),
            false,
          ),
        removeDevices: (ids) => {
          const del = new Set(ids);
          mutate((p) => {
            const removedLinks = p.links.filter((l) => del.has(l.source) || del.has(l.target));
            const freed = freedPorts(removedLinks, p.links.filter((l) => !del.has(l.source) && !del.has(l.target)));
            return {
              ...p,
              devices: p.devices
                .filter((d) => !del.has(d.id))
                // Unplug anything that was fed from a deleted UPS / PDU
                .map((d) => (d.feeds?.some((f) => del.has(f.sourceId)) ? { ...d, feeds: d.feeds.filter((f) => !del.has(f.sourceId)) } : d))
                .map((d) =>
                  d.ports.some((pt) => freed.has(pt.id))
                    ? { ...d, ports: d.ports.map((pt) => (freed.has(pt.id) ? { ...pt, status: 'down' as const } : pt)) }
                    : d,
                ),
              links: p.links.filter((l) => !del.has(l.source) && !del.has(l.target)),
            };
          });
          const sel = get().selection;
          if (sel && del.has(sel.id)) set({ selection: null });
          if (get().portsDeviceId && del.has(get().portsDeviceId!)) set({ portsDeviceId: null });
        },
        duplicateDevice: (id) => {
          const src = get().project.devices.find((d) => d.id === id);
          if (!src) return null;
          const copy: Device = {
            ...structuredClone(src),
            id: uid('d'),
            name: `${src.name}-copy`,
            position: { x: src.position.x + 40, y: src.position.y + 40 },
            rack: undefined,
          };
          copy.ports = copy.ports.map((p) => ({ ...p, id: uid('p'), status: p.status === 'up' ? 'down' : p.status }));
          mutate((p) => ({ ...p, devices: [...p.devices, copy] }));
          set({ selection: { type: 'device', id: copy.id } });
          return copy.id;
        },

        addLink: (source, target, sourcePort, targetPort) => {
          if (source === target) return null;
          const { project } = get();
          const used = portUsage(project.links);
          const a = project.devices.find((d) => d.id === source);
          const b = project.devices.find((d) => d.id === target);
          if (!a || !b) return null;
          const sp = sourcePort ? a.ports.find((p) => p.id === sourcePort) : pickFreePort(a, used);
          const tp = targetPort ? b.ports.find((p) => p.id === targetPort) : pickFreePort(b, used);
          const fiber = [sp, tp].some((p) => p && (p.kind === 'sfp' || p.kind === 'qsfp'));
          const link: Link = {
            id: uid('l'),
            source,
            target,
            sourcePort: sp?.id,
            targetPort: tp?.id,
            type: a.kind === 'cloud' && b.kind === 'cloud' ? 'vpn' : fiber ? 'fiber' : 'ethernet',
            speed: sp?.speed ?? tp?.speed ?? '1G',
          };
          const live = new Set([sp?.id, tp?.id].filter(Boolean) as string[]);
          mutate((p) => ({
            ...p,
            links: [...p.links, link],
            devices: p.devices.map((d) =>
              d.id === source || d.id === target
                ? { ...d, ports: d.ports.map((pt) => (live.has(pt.id) ? { ...pt, status: 'up' as const } : pt)) }
                : d,
            ),
          }));
          set({ selection: { type: 'link', id: link.id } });
          return link.id;
        },
        updateLink: (id, patch) =>
          mutate((p) => {
            const old = p.links.find((l) => l.id === id);
            if (!old) return p;
            const next = { ...old, ...patch };
            // Keep port status in sync when a link is re-patched to different ports
            const still = usedPortIds(p.links.filter((l) => l.id !== id));
            const freed = new Set([old.sourcePort, old.targetPort].filter((x) => x && x !== next.sourcePort && x !== next.targetPort && !still.has(x)));
            const live = new Set([next.sourcePort, next.targetPort].filter(Boolean));
            return {
              ...p,
              links: p.links.map((l) => (l.id === id ? next : l)),
              devices: p.devices.map((d) =>
                d.id === next.source || d.id === next.target
                  ? {
                      ...d,
                      ports: d.ports.map((pt) =>
                        live.has(pt.id) ? { ...pt, status: 'up' as const } : freed.has(pt.id) ? { ...pt, status: 'down' as const } : pt,
                      ),
                    }
                  : d,
              ),
            };
          }),
        removeLinks: (ids) => {
          const del = new Set(ids);
          mutate((p) => {
            const freed = freedPorts(p.links.filter((l) => del.has(l.id)), p.links.filter((l) => !del.has(l.id)));
            return {
              ...p,
              links: p.links.filter((l) => !del.has(l.id)),
              devices: p.devices.map((d) =>
                d.ports.some((pt) => freed.has(pt.id))
                  ? { ...d, ports: d.ports.map((pt) => (freed.has(pt.id) ? { ...pt, status: 'down' as const } : pt)) }
                  : d,
              ),
            };
          });
          const sel = get().selection;
          if (sel?.type === 'link' && del.has(sel.id)) set({ selection: null });
        },

        updatePorts: (deviceId, portIds, patch) => {
          const ids = new Set(portIds);
          mutate(mapDevice(deviceId, (d) => ({ ...d, ports: d.ports.map((p) => (ids.has(p.id) ? { ...p, ...patch } : p)) })));
        },
        applyPortPatches: (patches) => {
          if (!patches.length) return;
          const byPort = new Map(patches.map((x) => [`${x.deviceId}/${x.portId}`, x.patch]));
          mutate((p) => ({
            ...p,
            devices: p.devices.map((d) =>
              patches.some((x) => x.deviceId === d.id)
                ? { ...d, ports: d.ports.map((pt) => (byPort.has(`${d.id}/${pt.id}`) ? { ...pt, ...byPort.get(`${d.id}/${pt.id}`) } : pt)) }
                : d,
            ),
          }));
        },
        addPorts: (deviceId, ports) => mutate(mapDevice(deviceId, (d) => ({ ...d, ports: [...d.ports, ...ports] }))),
        removePorts: (deviceId, portIds) => {
          const del = new Set(portIds);
          if (!del.size) return;
          // Cables stay on the canvas; they just lose their port assignment on this side
          mutate((p) => ({
            ...p,
            devices: p.devices.map((d) => (d.id === deviceId ? { ...d, ports: d.ports.filter((x) => !del.has(x.id)) } : d)),
            links: p.links.map((l) =>
              (l.sourcePort && del.has(l.sourcePort)) || (l.targetPort && del.has(l.targetPort))
                ? {
                    ...l,
                    sourcePort: l.sourcePort && del.has(l.sourcePort) ? undefined : l.sourcePort,
                    targetPort: l.targetPort && del.has(l.targetPort) ? undefined : l.targetPort,
                  }
                : l,
            ),
          }));
        },

        addRack: () => {
          const n = get().project.racks.length + 1;
          const rack: Rack = { id: uid('r'), name: `Rack ${String(n).padStart(2, '0')}`, heightU: 42, location: '' };
          mutate((p) => ({ ...p, racks: [...p.racks, rack] }));
          set({ selection: { type: 'rack', id: rack.id } });
          return rack.id;
        },
        updateRack: (id, patch) => mutate((p) => ({ ...p, racks: p.racks.map((r) => (r.id === id ? { ...r, ...patch } : r)) })),
        removeRack: (id) => {
          mutate((p) => ({
            ...p,
            racks: p.racks.filter((r) => r.id !== id),
            devices: p.devices.map((d) => (d.rack?.rackId === id ? { ...d, rack: undefined } : d)),
          }));
          if (get().selection?.id === id) set({ selection: null });
        },
        placeInRack: (deviceId, rackId, u) => {
          const { project } = get();
          const d = project.devices.find((x) => x.id === deviceId);
          if (!d || !rackFits(project, rackId, u, d.heightU, deviceId)) return false;
          mutate(mapDevice(deviceId, (x) => ({ ...x, heightU: Math.max(1, x.heightU), rack: { rackId, u } })));
          return true;
        },
        unrack: (deviceId) => mutate(mapDevice(deviceId, (d) => ({ ...d, rack: undefined }))),

        upsertVlan: (v, previousId) =>
          mutate((p) => {
            const key = previousId ?? v.id;
            const exists = p.vlans.some((x) => x.id === key);
            const vlans = exists ? p.vlans.map((x) => (x.id === key ? v : x)) : [...p.vlans, v];
            vlans.sort((a, b) => a.id - b.id);
            // Renumbering a VLAN updates every port that used the old id
            const renumber = previousId !== undefined && previousId !== v.id;
            const devices = renumber
              ? p.devices.map((d) => ({ ...d, ports: d.ports.map((pt) => (pt.vlan === previousId ? { ...pt, vlan: v.id } : pt)) }))
              : p.devices;
            const areas = renumber ? p.areas.map((a) => (a.vlanId === previousId ? { ...a, vlanId: v.id } : a)) : p.areas;
            return { ...p, vlans, devices, areas };
          }),
        removeVlan: (id) =>
          mutate((p) => ({
            ...p,
            vlans: p.vlans.filter((v) => v.id !== id),
            devices: p.devices.map((d) => ({ ...d, ports: d.ports.map((pt) => (pt.vlan === id ? { ...pt, vlan: 1 } : pt)) })),
            // Areas for a deleted VLAN stay on the canvas as plain zones, keeping their color
            areas: p.areas.map((a) =>
              a.vlanId === id ? { ...a, vlanId: undefined, kind: 'zone' as const, color: p.vlans.find((v) => v.id === id)?.color ?? a.color } : a,
            ),
          })),

        addArea: (area) => {
          const a: Area = { ...area, id: uid('a') };
          mutate((p) => ({ ...p, areas: [...p.areas, a] }));
          set({ selection: { type: 'area', id: a.id } });
          return a.id;
        },
        addAreas: (list) => {
          if (!list.length) return;
          mutate((p) => ({ ...p, areas: [...p.areas, ...list.map((a) => ({ ...a, id: uid('a') }))] }));
        },
        updateArea: (id, patch) => mutate((p) => ({ ...p, areas: p.areas.map((a) => (a.id === id ? { ...a, ...patch } : a)) })),
        removeAreas: (ids) => {
          const del = new Set(ids);
          mutate((p) => ({ ...p, areas: p.areas.filter((a) => !del.has(a.id)) }));
          const sel = get().selection;
          if (sel?.type === 'area' && del.has(sel.id)) set({ selection: null });
        },
        moveItems: ({ devices = {}, areas = {} }) =>
          mutate(
            (p) => ({
              ...p,
              devices: p.devices.map((d) => (devices[d.id] ? { ...d, position: devices[d.id] } : d)),
              areas: p.areas.map((a) => (areas[a.id] ? { ...a, ...areas[a.id] } : a)),
            }),
            false,
          ),
      };
    },
    {
      name: STORAGE_KEY,
      partialize: (s) => ({ project: s.project, theme: s.theme, view: s.view, showHidden: s.showHidden }),
      merge: (persisted, current) => {
        const p = persisted as Partial<State> | undefined;
        return { ...current, ...p, project: p?.project ? normalizeProject(p.project) : current.project };
      },
    },
  ),
);

export const useProject = () => useStore((s) => s.project);
