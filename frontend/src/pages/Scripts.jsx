// src/pages/Scripts.jsx
import { useState, useEffect } from 'react';
import {
  Terminal, Download, Copy, CheckCircle, Zap, AlertCircle,
  FileKey, ShieldCheck, RefreshCw, FileText, ChevronDown
} from 'lucide-react';
import { devicesAPI, scriptsAPI } from '../api';

const BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:3001';

export default function Scripts() {
  const [devices,       setDevices]       = useState([]);
  const [selected,      setSelected]      = useState([]);
  const [generating,    setGenerating]    = useState(false);
  const [results,       setResults]       = useState([]);
  const [activeScript,  setActiveScript]  = useState(null);
  const [activeDev,     setActiveDev]     = useState(null);  // { id, name }
  const [activeCerts,   setActiveCerts]   = useState(null);  // certFiles retornados pela API
  const [vpnConfig,     setVpnConfig]     = useState(null);
  const [showToast,     setShowToast]     = useState('');
  const [certPanel,     setCertPanel]     = useState(false);

  useEffect(() => {
    devicesAPI.list().then(r => setDevices(r.data || []));
    scriptsAPI.vpnConfig().then(r => setVpnConfig(r.data));
  }, []);

  const toggleSelect = (id) =>
    setSelected(s => s.includes(id) ? s.filter(x => x !== id) : [...s, id]);

  const selectAll = () =>
    setSelected(devices.length === selected.length ? [] : devices.map(d => d.id));

  const generateBulk = async () => {
    const ids = selected.length > 0 ? selected : devices.map(d => d.id);
    if (!ids.length) return alert('Nenhum dispositivo selecionado');
    setGenerating(true);
    try {
      const res = await scriptsAPI.generateBulk(ids);
      setResults(res.data);
      if (res.data.length > 0) {
        setActiveScript(res.data[0].script);
        setActiveDev({ id: ids[0], name: res.data[0].name });
        setActiveCerts(res.data[0].certFiles || null);
      }
      const r = await devicesAPI.list();
      setDevices(r.data || []);
    } catch (e) {
      alert(`Erro: ${e.message}`);
    } finally {
      setGenerating(false);
    }
  };

  const viewScript = async (device) => {
    try {
      const res = await scriptsAPI.getLatest(device.id);
      setActiveScript(res.data.content);
      setActiveDev({ id: device.id, name: device.name });
      setActiveCerts(null); // certs vêm só na geração
    } catch {
      alert('Script não gerado para este dispositivo ainda.');
    }
  };

  const copy = () => {
    if (!activeScript) return;
    navigator.clipboard.writeText(activeScript);
    toast('Script copiado!');
  };

  const toast = (msg) => {
    setShowToast(msg);
    setTimeout(() => setShowToast(''), 2200);
  };

  const downloadScript = () => {
    if (!activeScript || !activeDev) return;
    blob2download(activeScript, `mikrotik_${activeDev.name.replace(/\s+/g, '_')}_openvpn.rsc`);
  };

  const blob2download = (content, filename) => {
    const url = URL.createObjectURL(new Blob([content], { type: 'text/plain' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: filename });
    a.click();
    URL.revokeObjectURL(url);
  };

  const downloadCert = (type) => {
    if (!activeDev) return;
    const url = `${BASE_URL}/api/scripts/certs/${activeDev.id}/${type}`;
    const a = document.createElement('a');
    a.href = url;
    a.click();
    toast(`Baixando certificado ${type}...`);
  };

  const downloadAllCerts = () => {
    ['ca', 'cert', 'key'].forEach((t, i) => {
      setTimeout(() => downloadCert(t), i * 300);
    });
  };

  const downloadAll = async () => {
    for (const device of devices.filter(d => d.script_generated)) {
      try {
        const res = await scriptsAPI.getLatest(device.id);
        blob2download(res.data.content, `mikrotik_${device.name.replace(/\s+/g, '_')}.rsc`);
        await new Promise(r => setTimeout(r, 200));
      } catch {}
    }
  };

  const hasCerts = !!activeDev;

  return (
    <div className="fade-in">

      {/* VPN Config Banner */}
      {vpnConfig && (
        <div className="card" style={{ marginBottom: 20, padding: '12px 20px' }}>
          <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap', alignItems: 'center' }}>
            <div style={{ fontSize: 10, color: 'var(--text-dim)', letterSpacing: '1.5px', textTransform: 'uppercase', flexShrink: 0 }}>
              VPN Configurada
            </div>
            <div style={{ display: 'flex', gap: 20, flexWrap: 'wrap', fontSize: 12, flex: 1 }}>
              {[
                ['Servidor', vpnConfig.vpnServerPublicIP],
                ['Porta', `${vpnConfig.vpnServerPort}/${vpnConfig.vpnServerProto?.toUpperCase()}`],
                ['IP VPN', vpnConfig.vpnServerVpnIP],
                ['Subnet', vpnConfig.vpnSubnet + '/24'],
              ].map(([k, v]) => (
                <div key={k} style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                  <span style={{ color: 'var(--text-dim)' }}>{k}:</span>
                  <span style={{
                    fontWeight: 600,
                    color: vpnConfig.vpnServerPublicIP === 'NÃO CONFIGURADO' && k === 'Servidor'
                      ? 'var(--red)' : 'var(--cyan)'
                  }}>{v}</span>
                </div>
              ))}
              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <span style={{ color: 'var(--text-dim)' }}>Cert .ovpn:</span>
                <span style={{ fontWeight: 600, color: vpnConfig.ovpnFileConfigured ? 'var(--green)' : 'var(--orange)' }}>
                  {vpnConfig.ovpnFileConfigured ? '✓ Configurado' : '⚠ Ausente'}
                </span>
              </div>
            </div>
          </div>
          {!vpnConfig.ovpnFileConfigured && (
            <div className="alert alert-warning" style={{ marginTop: 10, padding: '6px 12px' }}>
              <AlertCircle size={12}/>
              Coloque o arquivo <code style={{ color: 'var(--cyan)', marginLeft: 4 }}>client.ovpn</code> em{' '}
              <code style={{ color: 'var(--cyan)' }}>backend/data/client.ovpn</code> para habilitar download dos certificados.
            </div>
          )}
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.4fr', gap: 20 }}>

        {/* ─── Left: Dispositivos ─────────────────────────────── */}
        <div>
          <div className="card">
            <div className="card-header">
              <div className="card-title"><Terminal size={14}/> Dispositivos</div>
              <div style={{ display: 'flex', gap: 6 }}>
                <button className="btn btn-ghost btn-sm" onClick={selectAll}>
                  {selected.length === devices.length && devices.length > 0 ? 'Desmarcar' : 'Todos'}
                </button>
                <button className="btn btn-primary btn-sm" onClick={generateBulk} disabled={generating}>
                  {generating
                    ? <><div className="spinner" style={{ width: 12, height: 12 }}/> Gerando...</>
                    : <><Zap size={12}/> Gerar {selected.length > 0 ? `(${selected.length})` : 'Todos'}</>}
                </button>
              </div>
            </div>

            <div style={{ maxHeight: 460, overflowY: 'auto' }}>
              {devices.length === 0 ? (
                <div className="empty-state" style={{ padding: 40 }}>
                  <Terminal size={32} style={{ opacity: 0.3 }}/>
                  <p>Nenhum dispositivo cadastrado</p>
                </div>
              ) : devices.map(d => (
                <div
                  key={d.id}
                  style={{
                    display: 'flex', alignItems: 'center', gap: 10,
                    padding: '10px 16px', borderBottom: '1px solid var(--border)',
                    cursor: 'pointer', transition: 'var(--transition)',
                    background: activeDev?.id === d.id
                      ? 'rgba(0,212,255,0.06)'
                      : selected.includes(d.id) ? 'rgba(0,212,255,0.03)' : 'transparent',
                  }}
                  onClick={() => toggleSelect(d.id)}
                >
                  <input type="checkbox" checked={selected.includes(d.id)}
                    onChange={() => toggleSelect(d.id)}
                    onClick={e => e.stopPropagation()}
                    style={{ accentColor: 'var(--cyan)', width: 13, height: 13, cursor: 'pointer', flexShrink: 0 }}
                  />
                  <div className={`status-dot ${d.status}`} style={{ flexShrink: 0 }}/>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-bright)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{d.name}</div>
                    <div style={{ fontSize: 10, color: 'var(--text-dim)' }}>{d.unit} · {d.ip}</div>
                  </div>
                  <div style={{ display: 'flex', gap: 4, flexShrink: 0 }}>
                    {d.script_generated && <span className="flag-badge gen">GEN</span>}
                    {d.script_applied   && <span className="flag-badge app">APL</span>}
                  </div>
                  {d.script_generated && (
                    <button className="btn btn-ghost btn-sm btn-icon"
                      onClick={e => { e.stopPropagation(); viewScript(d); }}
                      title="Ver script">
                      <Terminal size={11}/>
                    </button>
                  )}
                </div>
              ))}
            </div>

            {devices.some(d => d.script_generated) && (
              <div style={{ padding: 12, borderTop: '1px solid var(--border)' }}>
                <button className="btn btn-ghost btn-sm" onClick={downloadAll} style={{ width: '100%', justifyContent: 'center' }}>
                  <Download size={12}/> Baixar Todos os Scripts (.rsc)
                </button>
              </div>
            )}
          </div>
        </div>

        {/* ─── Right: Script + Certs ──────────────────────────── */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>

          {/* Script viewer */}
          <div className="card" style={{ flex: 1 }}>
            <div className="card-header">
              <div className="card-title">
                <Terminal size={14}/>
                {activeDev ? `Script: ${activeDev.name}` : 'Script RouterOS'}
              </div>
              {activeScript && (
                <div style={{ display: 'flex', gap: 6 }}>
                  <button className="btn btn-ghost btn-sm" onClick={downloadScript}>
                    <Download size={12}/> .rsc
                  </button>
                  <button className="btn btn-primary btn-sm" onClick={copy}>
                    <Copy size={12}/> Copiar
                  </button>
                </div>
              )}
            </div>

            {activeScript ? (
              <>
                <div className="alert alert-info" style={{ margin: '10px 16px 0', padding: '7px 12px' }}>
                  <AlertCircle size={12} style={{ flexShrink: 0 }}/>
                  Cole no terminal do MikroTik (Winbox: New Terminal)
                </div>
                <div className="script-content" style={{ maxHeight: 380, fontSize: 10.5, lineHeight: 1.75 }}>
                  {activeScript}
                </div>
              </>
            ) : (
              <div className="empty-state">
                <Terminal size={36} style={{ opacity: 0.25 }}/>
                <p>Selecione um dispositivo e clique em<br/><strong>Gerar</strong> para visualizar o script</p>
              </div>
            )}
          </div>

          {/* Certificados */}
          {activeDev && (
            <div className="card">
              <div
                className="card-header"
                style={{ cursor: 'pointer' }}
                onClick={() => setCertPanel(v => !v)}
              >
                <div className="card-title">
                  <FileKey size={14} style={{ color: 'var(--green)' }}/>
                  Certificados para o MikroTik
                  {vpnConfig?.ovpnFileConfigured && (
                    <span style={{ marginLeft: 8, fontSize: 9, color: 'var(--green)', background: 'rgba(0,255,136,0.1)', padding: '2px 6px', borderRadius: 10 }}>
                      DISPONÍVEIS
                    </span>
                  )}
                </div>
                <ChevronDown size={14} style={{ transition: 'var(--transition)', transform: certPanel ? 'rotate(180deg)' : 'rotate(0deg)' }}/>
              </div>

              {certPanel && (
                <div style={{ padding: '0 16px 16px' }}>
                  <div className="alert alert-info" style={{ marginBottom: 12 }}>
                    <AlertCircle size={12} style={{ flexShrink: 0 }}/>
                    <span>
                      Envie os 3 arquivos para <strong>Winbox → Files</strong> do MikroTik <em>antes</em> de rodar o script.
                    </span>
                  </div>

                  {!vpnConfig?.ovpnFileConfigured ? (
                    <div className="alert alert-warning">
                      <AlertCircle size={12}/>
                      Coloque o <code>client.ovpn</code> em <code>backend/data/client.ovpn</code> para habilitar os downloads.
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      {[
                        { type: 'ca',   label: 'CA Certificate',     file: `vpn-ca-${activeDev.name.replace(/\s+/g,'_')}.crt`,     color: 'var(--cyan)' },
                        { type: 'cert', label: 'Client Certificate',  file: `vpn-client-${activeDev.name.replace(/\s+/g,'_')}.crt`, color: 'var(--green)' },
                        { type: 'key',  label: 'Private Key',         file: `vpn-client-${activeDev.name.replace(/\s+/g,'_')}.key`, color: 'var(--orange)' },
                      ].map(({ type, label, file, color }) => (
                        <div key={type} style={{
                          display: 'flex', alignItems: 'center', gap: 12,
                          padding: '8px 12px', borderRadius: 6,
                          background: 'var(--bg-deep)', border: '1px solid var(--border)',
                        }}>
                          <FileKey size={13} style={{ color, flexShrink: 0 }}/>
                          <div style={{ flex: 1 }}>
                            <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-bright)' }}>{label}</div>
                            <div style={{ fontSize: 10, color: 'var(--text-dim)' }}>{file}</div>
                          </div>
                          <button className="btn btn-ghost btn-sm" onClick={() => downloadCert(type)}>
                            <Download size={11}/> Baixar
                          </button>
                        </div>
                      ))}

                      <button className="btn btn-success btn-sm" onClick={downloadAllCerts}
                        style={{ marginTop: 4, justifyContent: 'center' }}>
                        <ShieldCheck size={12}/> Baixar os 3 Certificados
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {showToast && (
        <div className="copy-toast">
          <CheckCircle size={13}/> {showToast}
        </div>
      )}
    </div>
  );
}
