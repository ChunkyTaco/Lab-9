import { Binary, Download, EthernetPort, FilePlus2, Moon, Pencil, Redo2, Server, Sparkles, Sun, Undo2, Upload, Workflow } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useStore } from '../store';
import { ExportMenu } from './ExportMenu';
import type { Project, ViewId } from '../types';

const VIEWS: { id: ViewId; label: string; icon: typeof Workflow }[] = [
  { id: 'topology', label: 'Topology', icon: Workflow },
  { id: 'racks', label: 'Racks', icon: Server },
  { id: 'ports', label: 'Ports', icon: EthernetPort },
  { id: 'addressing', label: 'Addressing', icon: Binary },
];

function isProject(x: unknown): x is Project {
  const p = x as Project;
  return !!p && Array.isArray(p.devices) && Array.isArray(p.links) && Array.isArray(p.racks) && Array.isArray(p.vlans);
}

export function TopBar() {
  const view = useStore((s) => s.view);
  const theme = useStore((s) => s.theme);
  const name = useStore((s) => s.project.name);
  const canUndo = useStore((s) => s.past.length > 0);
  const canRedo = useStore((s) => s.future.length > 0);
  const { setView, undo, redo, toggleTheme, loadProject, newProject, loadSample } = useStore.getState();
  const fileRef = useRef<HTMLInputElement>(null);

  const exportJson = () => {
    const blob = new Blob([JSON.stringify(useStore.getState().project, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${name.replace(/\s+/g, '-').toLowerCase() || 'network'}.networkdraft.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const importJson = async (file: File) => {
    try {
      const data = JSON.parse(await file.text());
      if (!isProject(data)) throw new Error('Not a NetworkDraft project file');
      loadProject(data);
    } catch (err) {
      alert(`Could not open file: ${(err as Error).message}`);
    }
  };

  return (
    <header className="topbar">
      <div className="brand">
        <div className="brand-mark">
          <Workflow size={18} color="#fff" />
        </div>
        <div>
          <div className="brand-name">NetworkDraft</div>
          <ProjectName name={name} />
        </div>
      </div>

      <nav className="tabs">
        {VIEWS.map((v, i) => (
          <button key={v.id} className={view === v.id ? 'on' : ''} onClick={() => setView(v.id)} title={`${v.label} (${i + 1})`}>
            <v.icon size={15} />
            {v.label}
          </button>
        ))}
      </nav>

      <div className="topbar-actions">
        <button className="icon-btn" onClick={undo} disabled={!canUndo} title="Undo (Ctrl+Z)">
          <Undo2 size={16} />
        </button>
        <button className="icon-btn" onClick={redo} disabled={!canRedo} title="Redo (Ctrl+Shift+Z)">
          <Redo2 size={16} />
        </button>
        <span className="toolbar-sep" />
        <button className="icon-btn" onClick={() => confirm('Start a new, empty project? (You can undo this.)') && newProject()} title="New project">
          <FilePlus2 size={16} />
        </button>
        <button className="icon-btn" onClick={() => confirm('Load the sample network? (You can undo this.)') && loadSample()} title="Load sample network">
          <Sparkles size={16} />
        </button>
        <button className="icon-btn" onClick={() => fileRef.current?.click()} title="Open project file">
          <Upload size={16} />
        </button>
        <button className="icon-btn" onClick={exportJson} title="Save project file">
          <Download size={16} />
        </button>
        <ExportMenu />
        <span className="toolbar-sep" />
        <button className="icon-btn" onClick={toggleTheme} title="Toggle theme">
          {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
        </button>
        <input
          ref={fileRef}
          type="file"
          accept=".json,application/json"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) importJson(f);
            e.target.value = '';
          }}
        />
      </div>
    </header>
  );
}

/** Project name under the logo: double-click to rename. Enter or clicking away saves, Escape cancels. */
function ProjectName({ name }: { name: string }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(name);

  useEffect(() => {
    document.title = name ? `${name} · NetworkDraft` : 'NetworkDraft';
  }, [name]);

  const commit = () => {
    const v = draft.trim();
    if (v && v !== name) useStore.getState().setProjectName(v);
    setEditing(false);
  };

  if (editing)
    return (
      <input
        className="brand-project-input"
        value={draft}
        autoFocus
        maxLength={80}
        onFocus={(e) => e.target.select()}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit();
          if (e.key === 'Escape') setEditing(false);
        }}
      />
    );
  return (
    <div
      className="brand-project"
      title="Double-click to rename"
      onDoubleClick={() => {
        setDraft(name);
        setEditing(true);
      }}
    >
      <span>{name}</span>
      <Pencil size={10} />
    </div>
  );
}
