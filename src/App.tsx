import { useEffect } from 'react';
import { Inspector } from './components/Inspector';
import { Palette } from './components/Palette';
import { TopBar } from './components/TopBar';
import { useStore } from './store';
import { AddressingView } from './views/AddressingView';
import { PortsView } from './views/PortsView';
import { RackView } from './views/RackView';
import { TopologyView } from './views/topology/TopologyView';

export function App() {
  const view = useStore((s) => s.view);
  const theme = useStore((s) => s.theme);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest('input, textarea, select')) return;
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) useStore.getState().redo();
        else useStore.getState().undo();
      } else if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        useStore.getState().redo();
      } else if (mod && e.key.toLowerCase() === 'd') {
        const sel = useStore.getState().selection;
        if (sel?.type === 'device') {
          e.preventDefault();
          useStore.getState().duplicateDevice(sel.id);
        }
      } else if (!mod && ['1', '2', '3', '4'].includes(e.key)) {
        useStore.getState().setView((['topology', 'racks', 'ports', 'addressing'] as const)[Number(e.key) - 1]);
      } else if (e.key === 'Escape') {
        useStore.getState().select(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="app">
      <TopBar />
      <div className="workspace">
        {view === 'topology' && (
          <div className="view-with-palette">
            <Palette hint="Drag onto the canvas. Connect devices by dragging between their edges. Double-click a switch to open its ports." />
            <TopologyView />
            <Inspector />
          </div>
        )}
        {view === 'racks' && (
          <div className="view-with-palette racks">
            <RackView />
            <Inspector />
          </div>
        )}
        {view === 'ports' && <PortsView />}
        {view === 'addressing' && <AddressingView />}
      </div>
    </div>
  );
}
