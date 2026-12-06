import { ChevronDown, FileCode2, FileJson, FileSpreadsheet, FileText, FileUp, ImageDown, Printer, Server, Share } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { download, slug } from '../exporters/download';
import type { ReportOptions } from '../exporters/report';
import { hasConfig } from '../exporters/ios';
import { useStore } from '../store';
import { ConfigModal } from './ConfigModal';
import { DataModal } from './DataModal';
import { Modal } from './Modal';

type Dialog = null | 'report' | 'config' | 'csv' | 'import';

/** Top-bar "Export" menu: report, vector drawings, configs, CSV and the project file. */
export function ExportMenu() {
  const project = useStore((s) => s.project);
  const [open, setOpen] = useState(false);
  const [dialog, setDialog] = useState<Dialog>(null);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener('mousedown', close);
    return () => window.removeEventListener('mousedown', close);
  }, [open]);

  const run = (fn: () => void) => () => {
    setOpen(false);
    fn();
  };
  const svg = async (what: 'topology' | 'racks', t: 'light' | 'dark') => {
    const m = await import('../exporters/svg');
    const text = what === 'topology' ? m.topologySvg(project, t) : m.racksSvg(project, t);
    download(`${slug(project.name)}-${what}.svg`, text, 'image/svg+xml');
  };
  const firstConfig = project.devices.find(hasConfig);

  return (
    <div className="menu-anchor" ref={ref}>
      <button className={`btn export-btn ${open ? 'on' : ''}`} onClick={() => setOpen(!open)} title="Export and import">
        <Share size={14} /> Export <ChevronDown size={13} />
      </button>
      {open && (
        <div className="menu right">
          <button className="menu-item" onClick={run(() => setDialog('report'))}>
            <Printer size={15} /> Printable report / PDF…
          </button>
          <div className="menu-sep" />
          <div className="menu-label">Drawings (SVG, editable in Visio / Illustrator)</div>
          <div className="menu-row">
            <button className="menu-item" onClick={run(() => svg('topology', 'light'))}>
              <ImageDown size={15} /> Topology
            </button>
            <button className="link-btn" onClick={run(() => svg('topology', 'dark'))} title="Dark background">
              dark
            </button>
          </div>
          <div className="menu-row">
            <button className="menu-item" onClick={run(() => svg('racks', 'light'))} disabled={!project.racks.length}>
              <Server size={15} /> Rack elevations
            </button>
            <button className="link-btn" onClick={run(() => svg('racks', 'dark'))} disabled={!project.racks.length} title="Dark background">
              dark
            </button>
          </div>
          <div className="menu-sep" />
          <div className="menu-label">Data</div>
          <button className="menu-item" onClick={run(() => setDialog('config'))} disabled={!firstConfig}>
            <FileCode2 size={15} /> Switch configs (Cisco IOS)…
          </button>
          <button className="menu-item" onClick={run(() => setDialog('csv'))}>
            <FileSpreadsheet size={15} /> Spreadsheets (CSV)…
          </button>
          <button className="menu-item" onClick={run(() => setDialog('import'))}>
            <FileUp size={15} /> Import CSV…
          </button>
          <button className="menu-item" onClick={run(() => download(`${slug(project.name)}.networkdraft.json`, JSON.stringify(project, null, 2), 'application/json'))}>
            <FileJson size={15} /> Project file (.json)
          </button>
        </div>
      )}
      {dialog === 'report' && <ReportDialog onClose={() => setDialog(null)} />}
      {dialog === 'config' && firstConfig && <ConfigModal deviceId={firstConfig.id} onClose={() => setDialog(null)} />}
      {(dialog === 'csv' || dialog === 'import') && <DataModal initialTab={dialog === 'csv' ? 'export' : 'import'} onClose={() => setDialog(null)} />}
    </div>
  );
}

const ALL: ReportOptions = { topology: true, racks: true, inventory: true, addressing: true, ports: true, cables: true, power: true };

function ReportDialog({ onClose }: { onClose: () => void }) {
  const project = useStore((s) => s.project);
  const [o, setO] = useState<ReportOptions>(ALL);
  const [sections, setSections] = useState<{ key: keyof ReportOptions; label: string }[]>([]);
  useEffect(() => {
    import('../exporters/report').then((m) => setSections(m.REPORT_SECTIONS));
  }, []);

  const build = async () => (await import('../exporters/report')).reportHtml(project, o);
  const openReport = async () => {
    // Open the window during the click so pop-up blockers allow it
    const w = window.open('', '_blank');
    const html = await build();
    if (!w) return download(`${slug(project.name)}-report.html`, html, 'text/html');
    w.document.open();
    w.document.write(html);
    w.document.close();
    onClose();
  };

  return (
    <Modal
      onClose={onClose}
      title={
        <>
          <FileText size={16} /> Printable report
        </>
      }
      footer={
        <>
          <button className="btn" onClick={async () => download(`${slug(project.name)}-report.html`, await build(), 'text/html')}>
            Download HTML
          </button>
          <span className="grow" />
          <button className="btn primary" onClick={openReport} disabled={!Object.values(o).some(Boolean)}>
            <Printer size={14} /> Open report
          </button>
        </>
      }
    >
      <p className="muted small" style={{ marginTop: 0 }}>
        Opens a print-ready document in a new tab. Choose <b>Save as PDF</b> in the print dialog to keep a PDF copy.
      </p>
      <div className="report-options">
        {sections.map((s) => (
          <label key={s.key} className="check-row">
            <input type="checkbox" checked={o[s.key]} onChange={(e) => setO({ ...o, [s.key]: e.target.checked })} />
            {s.label}
          </label>
        ))}
      </div>
    </Modal>
  );
}
