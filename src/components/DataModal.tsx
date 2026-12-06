import { CircleCheck, Download, FileSpreadsheet, FileUp, TriangleAlert } from 'lucide-react';
import { useRef, useState } from 'react';
import { CSV_EXPORTS, CSV_TEMPLATES, planImport, type ImportKind, type ImportPlan } from '../exporters/csv';
import { download, slug } from '../exporters/download';
import { useStore } from '../store';
import { Segmented } from './fields';
import { Modal } from './Modal';

type Tab = 'export' | 'import';

const KIND_LABEL: Record<ImportKind, string> = { devices: 'devices', ports: 'ports', links: 'cables' };

/** CSV export of devices / ports / cables / IP plan, and CSV import with a preview. */
export function DataModal({ initialTab = 'export', onClose }: { initialTab?: Tab; onClose: () => void }) {
  const project = useStore((s) => s.project);
  const [tab, setTab] = useState<Tab>(initialTab);
  const [text, setText] = useState('');
  const [fileName, setFileName] = useState('');
  const [done, setDone] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const result = text.trim() ? planImport(project, text) : null;
  const plan = result && !('error' in result) ? (result as ImportPlan) : null;

  const apply = () => {
    if (!plan) return;
    useStore.getState().applyProject(plan.project);
    setDone(`Imported ${plan.rows} ${KIND_LABEL[plan.kind]} row${plan.rows === 1 ? '' : 's'}. Ctrl+Z undoes the whole import.`);
    setText('');
    setFileName('');
  };

  return (
    <Modal
      wide
      onClose={onClose}
      title={
        <>
          <FileSpreadsheet size={16} /> Spreadsheet data
          <Segmented<Tab>
            value={tab}
            onChange={(t) => {
              setTab(t);
              setDone(null);
            }}
            options={[
              { value: 'export', label: 'Export CSV' },
              { value: 'import', label: 'Import CSV' },
            ]}
          />
        </>
      }
      footer={
        tab === 'import' ? (
          <>
            <span className="muted small grow">Devices, ports and cables are matched by name. Existing items are updated, new ones are added.</span>
            <button className="btn primary" disabled={!plan || plan.created.length + plan.updated.length === 0} onClick={apply}>
              <FileUp size={14} /> Import {plan ? `${plan.created.length + plan.updated.length} changes` : ''}
            </button>
          </>
        ) : (
          <>
            <span className="muted small grow">Opens in Excel, Numbers or Google Sheets.</span>
            <button className="btn primary" onClick={() => CSV_EXPORTS.forEach((e, i) => setTimeout(() => download(`${slug(project.name)}-${e.id}.csv`, e.build(project), 'text/csv'), i * 250))}>
              <Download size={14} /> Download all 4
            </button>
          </>
        )
      }
    >
      {tab === 'export' ? (
        <div className="data-grid">
          {CSV_EXPORTS.map((e) => {
            const csv = e.build(project);
            const rows = csv.trim().split('\r\n').length - 1;
            return (
              <button key={e.id} className="data-card" onClick={() => download(`${slug(project.name)}-${e.id}.csv`, csv, 'text/csv')}>
                <FileSpreadsheet size={22} />
                <div className="grow">
                  <div className="strong">{e.label}</div>
                  <div className="muted small">{e.hint}</div>
                </div>
                <span className="muted small mono">{rows} rows</span>
                <Download size={15} />
              </button>
            );
          })}
        </div>
      ) : (
        <div className="import-wrap">
          {done && (
            <div className="sync-ok">
              <CircleCheck size={14} /> {done}
            </div>
          )}
          <div className="import-source">
            <button className="btn" onClick={() => fileRef.current?.click()}>
              <FileUp size={14} /> Choose CSV file…
            </button>
            <span className="muted small">{fileName || 'or paste rows below (straight from a spreadsheet works too)'}</span>
            <div className="grow" />
            <span className="muted small">Templates:</span>
            {(Object.keys(CSV_TEMPLATES) as ImportKind[]).map((k) => (
              <button key={k} className="link-btn" onClick={() => download(`template-${k}.csv`, CSV_TEMPLATES[k], 'text/csv')}>
                {k}
              </button>
            ))}
            <input
              ref={fileRef}
              type="file"
              accept=".csv,.tsv,.txt,text/csv"
              hidden
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (f) {
                  setText(await f.text());
                  setFileName(f.name);
                  setDone(null);
                }
                e.target.value = '';
              }}
            />
          </div>
          <textarea
            className="import-text mono"
            value={text}
            spellCheck={false}
            placeholder={'name,type,model,ip,rack,u\ncore-sw-02,switch,Core Switch 48X,10.0.99.3,Rack A01,36'}
            onChange={(e) => {
              setText(e.target.value);
              setDone(null);
            }}
          />
          {result && 'error' in result && (
            <div className="warn-box">
              <TriangleAlert size={14} />
              <div className="small">{result.error}</div>
            </div>
          )}
          {plan && <ImportPreview plan={plan} />}
        </div>
      )}
    </Modal>
  );
}

function ImportPreview({ plan }: { plan: ImportPlan }) {
  const list = (items: string[]) => (
    <>
      {items.slice(0, 40).join(', ')}
      {items.length > 40 ? ` …and ${items.length - 40} more` : ''}
    </>
  );
  return (
    <div className="import-preview">
      <div className="strong">
        Found {plan.rows} {KIND_LABEL[plan.kind]} row{plan.rows === 1 ? '' : 's'}
      </div>
      {plan.created.length > 0 && (
        <div className="small">
          <b className="ok-text">+{plan.created.length} new:</b> {list(plan.created)}
        </div>
      )}
      {plan.updated.length > 0 && (
        <div className="small">
          <b>{plan.updated.length} updated:</b> {list(plan.updated)}
        </div>
      )}
      {plan.skipped.length > 0 && (
        <details className="small" open={plan.skipped.length < 6}>
          <summary className="warn-text">{plan.skipped.length} note{plan.skipped.length === 1 ? '' : 's'} / skipped</summary>
          <ul>
            {plan.skipped.slice(0, 50).map((s, i) => (
              <li key={i}>{s}</li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
