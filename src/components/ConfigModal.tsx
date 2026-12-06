import { Check, Copy, Download, FileCode2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { configFileName, hasConfig, iosConfig } from '../exporters/ios';
import { download, slug } from '../exporters/download';
import { useStore } from '../store';
import { DeviceIcon } from './DeviceIcon';
import { Modal } from './Modal';

/** Cisco IOS-style config preview for one device, with copy / download, plus a download for every switch. */
export function ConfigModal({ deviceId, onClose }: { deviceId: string; onClose: () => void }) {
  const project = useStore((s) => s.project);
  const devices = project.devices.filter(hasConfig);
  const [id, setId] = useState(deviceId);
  const [copied, setCopied] = useState(false);
  const device = devices.find((d) => d.id === id) ?? devices[0];
  const text = useMemo(() => (device ? iosConfig(project, device) : ''), [project, device]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      alert('Copy failed: your browser blocked clipboard access. Use Download instead.');
    }
  };
  const all = () =>
    download(
      `${slug(project.name)}-configs.txt`,
      devices.map((d) => `!${'='.repeat(70)}\n! ${configFileName(d)}\n!${'='.repeat(70)}\n${iosConfig(project, d)}`).join('\n'),
    );

  return (
    <Modal
      wide
      onClose={onClose}
      title={
        <>
          <FileCode2 size={16} /> Switch config <span className="muted small">Cisco IOS style</span>
        </>
      }
      footer={
        <>
          <span className="muted small grow">{text.split('\n').length} lines · check passwords, AAA and routing before you apply it</span>
          <button className="btn" onClick={all} title="One file with every switch, router and firewall">
            <Download size={14} /> All devices ({devices.length})
          </button>
          <button className="btn" onClick={() => device && download(configFileName(device), text)}>
            <Download size={14} /> {device ? configFileName(device) : 'Download'}
          </button>
          <button className="btn primary" onClick={copy}>
            {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? 'Copied' : 'Copy'}
          </button>
        </>
      }
    >
      <div className="config-layout">
        <div className="config-devices">
          {devices.map((d) => (
            <button key={d.id} className={`device-list-item ${d.id === device?.id ? 'on' : ''}`} onClick={() => setId(d.id)}>
              <DeviceIcon kind={d.kind} size={26} radius={8} />
              <div className="grow">
                <div className="strong">{d.name}</div>
                <div className="muted small">{d.ports.length} ports</div>
              </div>
            </button>
          ))}
        </div>
        <pre className="config-text">{text}</pre>
      </div>
    </Modal>
  );
}
