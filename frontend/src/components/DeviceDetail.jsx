// src/components/DeviceDetail.jsx
import { useState, useEffect } from 'react';
import {
  ArrowLeft, Cpu, MemoryStick, Clock, Activity, Terminal,
  Copy, Download, CheckCircle, RefreshCw, Trash2, AlertCircle,
  Globe, Monitor, ExternalLink, Thermometer, Wifi, Info
} from 'lucide-react';
import { devicesAPI, scriptsAPI, monitoringAPI } from '../api';
import NetworkMap from './NetworkMap';
import FirewallPanel from './FirewallPanel';
import ContentFilter from './ContentFilter';
import WifiPanel from './WifiPanel';
import { AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';

const CustomTooltip = ({ active, payload, label }) => {
  if (!active || !payload?.length) return null;
  return (
    <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 8, padding: '8px 12px', fontSize: 12, boxShadow: '0 4px 12px rgba(0,0,0,0.08)' }}>
      <p style={{ color: '#94a3b8', marginBottom: 4 }}>{label}</p>
      {payload.map((p, i) => (
        <p key={i} style={{ color: p.color, fontWeight: 600 }}>
          {p.name}: {p.value?.toFixed?.(1) ?? p.value}{p.unit || ''}
        </p>
      ))}
    </div>
  );
};

export default function DeviceDetail({ device: initialDevice, liveMetrics, onBack, onDelete }) {
  const [device, setDevice]       = useState(initialDevice);
  const [metrics, setMetrics]     = useState([]);
  const [events, setEvents]       = useState([]);
  const [script, setScript]       = useState('');
  const [generating, setGenerating] = useState(false);
  const [generatedFor, setGeneratedFor] = useState(null);
  const [polling, setPolling]     = useState(false);
  const [activeTab, setActiveTab] = useState('overview');
  const [showCopyToast, setShowCopyToast] = useState(false);
  const [sshModal, setSshModal]   = useState(false);
  const [provisionModal, setProvisionModal] = useState(false);
  const [provisionForm, setProvisionForm]   = useState({ owner_user: 'admin', owner_pass: '', app_user: 'mkt-app', app_pass: '' });
  const [provisionLoading, setProvisionLoading] = useState(false);
  const [provisionError, setProvisionError]     = useState('');
  const [provisionSuccess, setProvisionSuccess] = useState('');

  useEffect(() => {
    loadHistory();
    loadLatestInfo();
    loadExistingScript();
  }, [device.id]);

  useEffect(() => {
    if (liveMetrics) {
      setMetrics(prev => [...prev.slice(-59), {
        time: new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
        cpu: liveMetrics.cpu,
        ram: liveMetrics.ram_pct,
      }]);
      setDevice(d => ({ ...d, status: 'online', metric: liveMetrics }));
    }
  }, [liveMetrics]);

  const loadHistory = async () => {
    try {
      const res = await monitoringAPI.metrics(device.id, '1h');
      setMetrics(res.data.map(m => ({
        time: new Date(m.timestamp).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
        cpu: m.cpu, ram: m.ram_pct,
      })));
    } catch {}
  };

  const loadLatestInfo = async () => {
    try {
      const res = await monitoringAPI.latest(device.id);
      if (res.data.metric) setDevice(d => ({ ...d, metric: res.data.metric }));
      setEvents(res.data.events || []);
    } catch {}
  };

  const reloadDevice = async () => {
    try {
      const res = await devicesAPI.get(device.id);
      setDevice(d => ({ ...d, ...res.data }));
    } catch {}
  };

  const loadExistingScript = async () => {
    try {
      const res = await scriptsAPI.getLatest(device.id);
      setScript(res.data.content);
      setGeneratedFor(device.name);
    } catch {}
  };

  const generateScript = async () => {
    setGenerating(true);
    try {
      const res = await scriptsAPI.generate(device.id);
      setScript(res.data.script);
      setGeneratedFor(device.name);
      setDevice(d => ({ ...d, script_generated: 1 }));
      await reloadDevice();
      setActiveTab('script');
    } catch (e) { alert(`Erro: ${e.message}`); }
    finally { setGenerating(false); }
  };

  const copyScript = () => {
    navigator.clipboard.writeText(script);
    setShowCopyToast(true);
    setTimeout(() => setShowCopyToast(false), 2500);
  };

  const downloadScript = () => {
    const blob = new Blob([script], { type: 'text/plain' });
    const url  = URL.createObjectURL(blob);
    const a    = document.createElement('a');
    a.href     = url;
    a.download = `mikrotik_${device.name.replace(/\s+/g,'_')}_openvpn.rsc`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const markApplied = async () => {
    await scriptsAPI.markApplied(device.id);
    setDevice(d => ({ ...d, script_applied: 1 }));
  };

  const poll = async () => {
    setPolling(true);
    try {
      await devicesAPI.poll(device.id);
      await reloadDevice();
      await loadHistory();
      await loadLatestInfo();
    } catch (e) { alert(`Erro: ${e.message}`); }
    finally { setPolling(false); }
  };

  const handleProvisionAccess = async () => {
    setProvisionError('');
    setProvisionSuccess('');
    if (!provisionForm.owner_pass) { setProvisionError('Informe a senha atual do MikroTik'); return; }
    if (!provisionForm.app_user)   { setProvisionError('Informe o usuário do app'); return; }
    if (!provisionForm.app_pass)   { setProvisionError('Informe a senha do app'); return; }
    setProvisionLoading(true);
    try {
      const res = await devicesAPI.provisionAccess(device.id, provisionForm);
      setProvisionSuccess(`✅ ${res.message || 'Acesso provisionado!'} Agora o dispositivo será gerenciado com o usuário "${provisionForm.app_user}".`);
      setTimeout(() => { setProvisionModal(false); setProvisionSuccess(''); poll(); }, 3000);
    } catch (e) {
      setProvisionError(`Erro: ${e.message}`);
    } finally {
      setProvisionLoading(false);
    }
  };

  // O proxy do backend e o HTTPS direto esbarram em RouterOS 6.x com TLS legado.
  // Para a interface do proprio MikroTik, usar HTTP direto via VPN e o caminho
  // mais compativel.
  const openWebUI = () => {
    const ip = device.vpn_ip || device.ip;
    if (!ip) return;
    window.open(`http://${ip}`, '_blank', 'noopener,noreferrer');
  };

  // Informações SSH para copiar
  const sshCommand = `ssh ${device.ssh_user || 'admin'}@${device.vpn_ip || device.ip} -p ${device.ssh_port || 22}`;

  const m   = device.metric;
  const cpu = m?.cpu    || 0;
  const ram = m?.ram_pct || 0;
  const isOnline = device.status === 'online';

  const TABS = [
    { id: 'overview',  label: 'Visão Geral' },
    { id: 'acesso',    label: 'Acesso' },
    { id: 'content',   label: '🛡 Filtros de Conteúdo' },
    { id: 'firewall',  label: '🔥 Firewall' },
    { id: 'wifi',      label: '📶 WiFi' },
    { id: 'metrics',   label: 'Métricas' },
    { id: 'network',   label: 'Rede' },
    { id: 'mapped-equipment', label: 'Equipamentos Mapeados' },
    { id: 'script',    label: `Script${device.script_generated ? ' ✓' : ''}` },
    { id: 'events',    label: 'Eventos' },
  ];

  return (
    <div className="fade-in">
      {/* Back + Actions */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 20 }}>
        <button className="btn btn-ghost btn-sm" onClick={onBack}>
          <ArrowLeft size={14} /> Voltar
        </button>
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="btn btn-ghost btn-sm" onClick={poll} disabled={polling}>
            {polling ? <div className="spinner" style={{ width: 12, height: 12 }} /> : <RefreshCw size={12} />}
            Forçar Poll
          </button>
          {!isOnline && (
            <button className="btn btn-primary btn-sm" onClick={() => { setProvisionForm({ owner_user: 'admin', owner_pass: '', app_user: 'mkt-app', app_pass: '' }); setProvisionError(''); setProvisionSuccess(''); setProvisionModal(true); }}>
              🔑 Provisionar Acesso
            </button>
          )}
          <button className="btn btn-danger btn-sm" onClick={onDelete}>
            <Trash2 size={12} /> Remover
          </button>
        </div>
      </div>

      {/* Device Header Card */}
      <div className="card" style={{ marginBottom: 20, padding: 20 }}>
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 20 }}>
          {/* Ícone status */}
          <div style={{
            width: 52, height: 52, borderRadius: 12, flexShrink: 0,
            background: isOnline ? '#f0fdf4' : '#fef2f2',
            border: `1px solid ${isOnline ? '#bbf7d0' : '#fecaca'}`,
            display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 22,
          }}>
            {isOnline ? '🟢' : '🔴'}
          </div>

          <div style={{ flex: 1 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 6, flexWrap: 'wrap' }}>
              <h2 style={{ fontSize: 20, fontWeight: 700, color: 'var(--text-primary)', letterSpacing: '-0.3px' }}>
                {device.name}
              </h2>
              <div className={`status-badge ${device.status}`}>
                <div className={`status-dot ${device.status}`}></div>
                {isOnline ? 'Online' : 'Offline'}
              </div>
              {device.script_generated && <span className="flag-badge gen">Script Gerado</span>}
              {device.script_applied   && <span className="flag-badge app">Aplicado</span>}
            </div>

            {/* Info pills */}
            <div style={{ display: 'flex', gap: 16, fontSize: 12.5, color: 'var(--text-secondary)', flexWrap: 'wrap', alignItems: 'center' }}>
              {device.unit     && <span>📍 {device.unit}{device.location ? ` · ${device.location}` : ''}</span>}
              {device.model    && <span>🖥 {device.model}</span>}
              <span style={{ fontFamily: 'var(--font-mono)', color: 'var(--blue)' }}>🌐 {device.ip}{device.vpn_ip ? ` · VPN: ${device.vpn_ip}` : ''}</span>
              {device.version  && <span>📦 {device.version}</span>}
              {m?.uptime       && <span className="uptime-tag">↑ {m.uptime}</span>}
            </div>
          </div>

          {/* Quick access buttons */}
          <div style={{ display: 'flex', gap: 8, flexShrink: 0, flexWrap: 'wrap' }}>
            <button
              className={`access-btn web ${!isOnline ? 'disabled' : ''}`}
              onClick={openWebUI}
              title={isOnline ? `Abrir interface web: http://${device.vpn_ip || device.ip}` : 'Dispositivo offline'}
            >
              <Globe size={13} /> Interface Web
            </button>
            <button
              className={`access-btn ssh ${!isOnline ? 'disabled' : ''}`}
              onClick={() => setSshModal(true)}
              title="Ver comando SSH"
            >
              <Terminal size={13} /> SSH
            </button>
            <button className="btn btn-primary btn-sm" onClick={generateScript} disabled={generating}>
              {generating
                ? <><div className="spinner" style={{ width: 12, height: 12 }} /> Gerando...</>
                : <><Terminal size={12} /> Gerar Script</>}
            </button>
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div style={{ display: 'flex', gap: 2, marginBottom: 16, borderBottom: '2px solid var(--border)', paddingBottom: 0 }}>
        {TABS.map(t => (
          <button key={t.id} onClick={() => setActiveTab(t.id)} style={{
            padding: '8px 16px', background: 'none', border: 'none',
            borderBottom: `2px solid ${activeTab === t.id ? 'var(--blue)' : 'transparent'}`,
            color: activeTab === t.id ? 'var(--blue)' : 'var(--text-muted)',
            cursor: 'pointer', fontSize: 13, fontWeight: activeTab === t.id ? 600 : 400,
            marginBottom: -2, transition: 'var(--transition)',
          }}>
            {t.label}
          </button>
        ))}
      </div>

      {/* ====== OVERVIEW ====== */}
      {activeTab === 'overview' && (
        <div className="fade-in">
          <div className="stat-grid">
            <div className="stat-card cyan">
              <div className="stat-label">CPU</div>
              <div className="stat-value cyan">{isOnline ? `${cpu.toFixed(0)}%` : '—'}</div>
              {isOnline && <div className="metric-bar"><div className="metric-bar-fill cpu" style={{ width: `${cpu}%` }}></div></div>}
            </div>
            <div className="stat-card green">
              <div className="stat-label">RAM</div>
              <div className="stat-value green">{isOnline ? `${ram.toFixed(0)}%` : '—'}</div>
              {isOnline && <div className="metric-bar"><div className="metric-bar-fill ram" style={{ width: `${ram}%` }}></div></div>}
            </div>
            <div className="stat-card orange">
              <div className="stat-label">RAM Usada</div>
              <div className="stat-value orange" style={{ fontSize: 24 }}>
                {isOnline && m ? `${(m.ram_used/1024/1024).toFixed(0)} MB` : '—'}
              </div>
              {isOnline && m && <div className="stat-desc">de {(m.ram_total/1024/1024).toFixed(0)} MB</div>}
            </div>
            {m?.temperature != null && (
              <div className="stat-card red">
                <div className="stat-label">Temperatura</div>
                <div className="stat-value red">{m.temperature}°C</div>
              </div>
            )}
          </div>

          {/* Informações do dispositivo */}
          <div className="card">
            <div className="card-header">
              <div className="card-title"><Info size={14} /> Informações do Dispositivo</div>
            </div>
            <div className="card-body">
              {[
                ['Fabricante / Modelo',  device.model || 'Desconhecido'],
                ['Versão RouterOS',      device.version || 'Desconhecida'],
                ['IP de Gerenciamento',  device.ip],
                ['IP VPN (OpenVPN)',     device.vpn_ip || 'Não configurado'],
                ['Porta SSH',            device.ssh_port || 22],
                ['Usuário SSH',          device.ssh_user || 'admin'],
                ['Usuário OpenVPN',      device.ovpn_user || 'Não definido'],
                ['Unidade / Local',      `${device.unit || '—'}${device.location ? ' · ' + device.location : ''}`],
                ['Uptime',               m?.uptime || '—'],
                ['Notas',                device.notes || '—'],
                ['Criado em',            new Date(device.created_at).toLocaleString('pt-BR')],
              ].map(([label, value]) => (
                <div className="info-row" key={label}>
                  <span className="info-row-label">{label}</span>
                  <span className={`info-row-value${['IP de Gerenciamento','IP VPN (OpenVPN)','Porta SSH'].includes(label) ? ' mono' : ''}`}>
                    {value}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ====== ACESSO ====== */}
      {activeTab === 'acesso' && (
        <div className="fade-in">
          {!isOnline && (
            <div className="alert alert-warning" style={{ marginBottom: 20 }}>
              <AlertCircle size={14} style={{ flexShrink: 0 }} />
              <div>Dispositivo <strong>offline</strong>. O acesso só funciona quando o MikroTik está conectado via VPN.</div>
            </div>
          )}

          {/* Acesso Web */}
          <div className="card" style={{ marginBottom: 16 }}>
            <div className="card-header">
              <div className="card-title"><Globe size={14} /> Interface Web (Winbox Web / HTTP)</div>
            </div>
            <div className="card-body">
              <p style={{ fontSize: 13, color: 'var(--text-secondary)', marginBottom: 16, lineHeight: 1.6 }}>
                Acessa a interface web nativa do MikroTik via IP VPN. Requer que o serviço <strong>www</strong> esteja ativo no roteador e que você esteja conectado à VPN.
              </p>
              <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                <button className={`access-btn web ${!isOnline ? 'disabled' : ''}`} onClick={openWebUI}>
                  <Globe size={14} /> Abrir Interface Web
                  <ExternalLink size={11} />
                </button>
                <span style={{ fontSize: 12, color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>
                  http://{device.vpn_ip || device.ip}
                </span>
              </div>

              <div style={{ marginTop: 20, padding: 14, background: 'var(--bg-hover)', borderRadius: 8 }}>
                <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 8 }}>
                  Habilitar interface web no MikroTik (caso esteja desativada):
                </div>
                <div style={{ fontFamily: 'var(--font-mono)', fontSize: 12, color: '#1e293b', background: '#fff', border: '1px solid var(--border)', borderRadius: 6, padding: '10px 14px' }}>
                  /ip service set www port=80 address="" disabled=no
                </div>
              </div>
            </div>
          </div>

          {/* Acesso SSH */}
          <div className="card" style={{ marginBottom: 16 }}>
            <div className="card-header">
              <div className="card-title"><Terminal size={14} /> Acesso SSH</div>
            </div>
            <div className="card-body">
              <p style={{ fontSize: 13, color: 'var(--text-secondary)', marginBottom: 16, lineHeight: 1.6 }}>
                Conecte via SSH usando o IP VPN do dispositivo. Requer que você esteja conectado à VPN OpenVPN.
              </p>

              <div style={{ marginBottom: 16 }}>
                <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-muted)', marginBottom: 6, textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                  Comando SSH
                </div>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <div style={{ flex: 1, fontFamily: 'var(--font-mono)', fontSize: 13, background: '#f8fafc', border: '1px solid var(--border)', borderRadius: 6, padding: '10px 14px', color: 'var(--text-primary)' }}>
                    {sshCommand}
                  </div>
                  <button className="btn btn-ghost btn-sm" onClick={() => { navigator.clipboard.writeText(sshCommand); setShowCopyToast(true); setTimeout(() => setShowCopyToast(false), 2000); }}>
                    <Copy size={13} /> Copiar
                  </button>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12 }}>
                {[
                  ['Host (IP VPN)', device.vpn_ip || device.ip || '—'],
                  ['Porta',         device.ssh_port || 22],
                  ['Usuário',       device.ssh_user || 'admin'],
                ].map(([label, val]) => (
                  <div key={label} style={{ padding: '12px 14px', background: 'var(--bg-hover)', borderRadius: 8 }}>
                    <div style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 600, marginBottom: 4, textTransform: 'uppercase', letterSpacing: '0.5px' }}>{label}</div>
                    <div style={{ fontFamily: 'var(--font-mono)', fontSize: 13.5, fontWeight: 600, color: 'var(--text-primary)' }}>{val}</div>
                  </div>
                ))}
              </div>

              <div style={{ marginTop: 16, padding: 14, background: 'var(--orange-light)', borderRadius: 8, border: '1px solid #fed7aa' }}>
                <div style={{ fontSize: 12, color: '#c2410c', display: 'flex', alignItems: 'flex-start', gap: 8 }}>
                  <AlertCircle size={14} style={{ flexShrink: 0, marginTop: 1 }} />
                  <span>A senha SSH não é armazenada neste sistema por segurança. Você precisará inserir manualmente ao conectar.</span>
                </div>
              </div>
            </div>
          </div>

          {/* Acesso Winbox */}
          <div className="card">
            <div className="card-header">
              <div className="card-title"><Monitor size={14} /> Winbox</div>
            </div>
            <div className="card-body">
              <p style={{ fontSize: 13, color: 'var(--text-secondary)', marginBottom: 12, lineHeight: 1.6 }}>
                Para usar o Winbox desktop, conecte diretamente pelo IP VPN. Certifique-se de estar conectado à VPN antes.
              </p>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                {[
                  ['Endereço', device.vpn_ip || device.ip || '—'],
                  ['Porta Winbox', device.winbox_port || 8291],
                ].map(([label, val]) => (
                  <div key={label} style={{ padding: '12px 14px', background: 'var(--bg-hover)', borderRadius: 8 }}>
                    <div style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 600, marginBottom: 4, textTransform: 'uppercase', letterSpacing: '0.5px' }}>{label}</div>
                    <div style={{ fontFamily: 'var(--font-mono)', fontSize: 13.5, fontWeight: 600, color: 'var(--text-primary)' }}>{val}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ====== CONTENT FILTER ====== */}
      {activeTab === 'content' && (
        <div className="fade-in">
          <ContentFilter device={device} />
        </div>
      )}

      {/* ====== FIREWALL ====== */}
      {activeTab === 'firewall' && (
        <div className="fade-in">
          <FirewallPanel device={device} />
        </div>
      )}

      {/* ====== WIFI ====== */}
      {activeTab === 'wifi' && (
        <div className="fade-in">
          <WifiPanel device={device} />
        </div>
      )}

      {/* ====== METRICS ====== */}
      {activeTab === 'metrics' && (
        <div className="fade-in">
          <div className="charts-grid">
            <div className="chart-card">
              <div className="chart-title">
                <div className="chart-label" style={{ background: 'var(--blue)' }}></div>
                CPU % (1h)
              </div>
              {metrics.length > 0 ? (
                <ResponsiveContainer width="100%" height={180}>
                  <AreaChart data={metrics} margin={{ top: 0, right: 0, left: -25, bottom: 0 }}>
                    <defs>
                      <linearGradient id="cpuG" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%"  stopColor="#2563eb" stopOpacity={0.15} />
                        <stop offset="95%" stopColor="#2563eb" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
                    <XAxis dataKey="time" tick={{ fill: '#94a3b8', fontSize: 9 }} axisLine={false} tickLine={false} interval="preserveStartEnd" />
                    <YAxis tick={{ fill: '#94a3b8', fontSize: 9 }} axisLine={false} tickLine={false} domain={[0, 100]} />
                    <Tooltip content={<CustomTooltip />} />
                    <Area type="monotone" dataKey="cpu" name="CPU" unit="%" stroke="#2563eb" strokeWidth={2} fill="url(#cpuG)" dot={false} />
                  </AreaChart>
                </ResponsiveContainer>
              ) : (
                <div className="empty-state" style={{ padding: 30 }}><p>Sem dados. Dispositivo online?</p></div>
              )}
            </div>

            <div className="chart-card">
              <div className="chart-title">
                <div className="chart-label" style={{ background: 'var(--green)' }}></div>
                RAM % (1h)
              </div>
              {metrics.length > 0 ? (
                <ResponsiveContainer width="100%" height={180}>
                  <AreaChart data={metrics} margin={{ top: 0, right: 0, left: -25, bottom: 0 }}>
                    <defs>
                      <linearGradient id="ramG" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%"  stopColor="#16a34a" stopOpacity={0.15} />
                        <stop offset="95%" stopColor="#16a34a" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
                    <XAxis dataKey="time" tick={{ fill: '#94a3b8', fontSize: 9 }} axisLine={false} tickLine={false} interval="preserveStartEnd" />
                    <YAxis tick={{ fill: '#94a3b8', fontSize: 9 }} axisLine={false} tickLine={false} domain={[0, 100]} />
                    <Tooltip content={<CustomTooltip />} />
                    <Area type="monotone" dataKey="ram" name="RAM" unit="%" stroke="#16a34a" strokeWidth={2} fill="url(#ramG)" dot={false} />
                  </AreaChart>
                </ResponsiveContainer>
              ) : null}
            </div>
          </div>
        </div>
      )}

      {/* ====== SCRIPT ====== */}
      {activeTab === 'script' && (
        <div className="fade-in">
          {script ? (
            <>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
                <div>
                  <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-primary)' }}>Script RouterOS — OpenVPN</div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
                    Gerado para: <span style={{ color: 'var(--blue)', fontWeight: 600 }}>{generatedFor}</span>
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  {!device.script_applied && (
                    <button className="btn btn-success btn-sm" onClick={markApplied}>
                      <CheckCircle size={12} /> Marcar como Aplicado
                    </button>
                  )}
                  <button className="btn btn-ghost btn-sm" onClick={downloadScript}>
                    <Download size={12} /> Baixar .rsc
                  </button>
                  <button className="btn btn-primary btn-sm" onClick={copyScript}>
                    <Copy size={12} /> Copiar
                  </button>
                </div>
              </div>

              <div className="alert alert-warning" style={{ marginBottom: 12 }}>
                <AlertCircle size={14} style={{ flexShrink: 0 }} />
                <div>
                  <strong>Como aplicar:</strong> Acesse o MikroTik via Winbox → <strong>New Terminal</strong> e cole o script completo.
                </div>
              </div>

              <div className="script-viewer">
                <div className="script-viewer-header">
                  <div className="script-filename">
                    <Terminal size={12} />
                    mikrotik_{device.name.replace(/\s+/g, '_')}_openvpn.rsc
                  </div>
                  <span style={{ fontSize: 10, color: '#64748b' }}>RouterOS Script</span>
                </div>
                <div className="script-content">{script}</div>
              </div>
            </>
          ) : (
            <div className="empty-state">
              <Terminal size={48} />
              <div style={{ fontSize: 16, fontWeight: 600, color: 'var(--text-primary)' }}>Script não gerado ainda</div>
              <p>Clique em "Gerar Script" para criar o script RouterOS de configuração OpenVPN.</p>
              <button className="btn btn-primary" onClick={generateScript} disabled={generating} style={{ marginTop: 8 }}>
                {generating ? 'Gerando...' : <><Terminal size={14} /> Gerar Script Agora</>}
              </button>
            </div>
          )}
        </div>
      )}

      {/* ====== NETWORK ====== */}
      {activeTab === 'network' && (
        <div className="fade-in card">
          <div className="card-body" style={{ padding: '16px 20px' }}>
            <NetworkMap device={device} />
          </div>
        </div>
      )}

      {activeTab === 'mapped-equipment' && (
        <div className="fade-in card">
          <div className="card-body" style={{ padding: '16px 20px' }}>
            <NetworkMap device={device} mappedOnly />
          </div>
        </div>
      )}

      {/* ====== EVENTS ====== */}
      {activeTab === 'events' && (
        <div className="fade-in card">
          <div className="card-body" style={{ padding: '12px 20px' }}>
            {events.length > 0 ? (
              <div className="event-list">
                {events.map(e => (
                  <div key={e.id} className={`event-item ${e.severity}`}>
                    <span className="event-time">
                      {new Date(e.timestamp).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
                    </span>
                    <span className="event-msg">{e.message}</span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="empty-state" style={{ padding: 40 }}>
                <p>Nenhum evento para este dispositivo</p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Copy toast */}
      {showCopyToast && (
        <div className="copy-toast">
          <CheckCircle size={14} /> Copiado para a área de transferência!
        </div>
      )}

      {/* Modal Provisionar Acesso */}
      {provisionModal && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
          <div style={{ background: '#fff', borderRadius: 16, padding: 32, width: '100%', maxWidth: 460, boxShadow: '0 20px 60px rgba(0,0,0,0.2)' }}>
            <h2 style={{ fontWeight: 700, fontSize: 18, marginBottom: 6 }}>🔑 Provisionar Acesso</h2>
            <p style={{ color: '#64748b', fontSize: 14, marginBottom: 24 }}>
              Informe as credenciais <strong>atuais</strong> do MikroTik. O app vai entrar uma única vez e criar um usuário dedicado para gerenciamento.
            </p>

            <div style={{ background: '#f8fafc', borderRadius: 10, padding: 16, marginBottom: 20 }}>
              <p style={{ fontSize: 12, fontWeight: 600, color: '#94a3b8', marginBottom: 12, textTransform: 'uppercase', letterSpacing: 1 }}>Credenciais atuais do MikroTik</p>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <div>
                  <label style={{ fontSize: 12, color: '#475569', fontWeight: 500 }}>Usuário</label>
                  <input className="form-input" value={provisionForm.owner_user}
                    onChange={e => setProvisionForm(f => ({ ...f, owner_user: e.target.value }))}
                    placeholder="admin" style={{ marginTop: 4 }} />
                </div>
                <div>
                  <label style={{ fontSize: 12, color: '#475569', fontWeight: 500 }}>Senha</label>
                  <input className="form-input" type="password" value={provisionForm.owner_pass}
                    onChange={e => setProvisionForm(f => ({ ...f, owner_pass: e.target.value }))}
                    placeholder="Senha do dono" style={{ marginTop: 4 }} />
                </div>
              </div>
            </div>

            <div style={{ background: '#f0fdf4', borderRadius: 10, padding: 16, marginBottom: 20, border: '1px solid #bbf7d0' }}>
              <p style={{ fontSize: 12, fontWeight: 600, color: '#16a34a', marginBottom: 12, textTransform: 'uppercase', letterSpacing: 1 }}>Novo usuário do app (será criado)</p>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <div>
                  <label style={{ fontSize: 12, color: '#475569', fontWeight: 500 }}>Usuário</label>
                  <input className="form-input" value={provisionForm.app_user}
                    onChange={e => setProvisionForm(f => ({ ...f, app_user: e.target.value }))}
                    placeholder="mkt-app" style={{ marginTop: 4 }} />
                </div>
                <div>
                  <label style={{ fontSize: 12, color: '#475569', fontWeight: 500 }}>Senha</label>
                  <input className="form-input" type="password" value={provisionForm.app_pass}
                    onChange={e => setProvisionForm(f => ({ ...f, app_pass: e.target.value }))}
                    placeholder="Senha do app" style={{ marginTop: 4 }} />
                </div>
              </div>
            </div>

            {provisionError && (
              <div style={{ background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 8, padding: '10px 14px', color: '#dc2626', fontSize: 13, marginBottom: 16 }}>
                {provisionError}
              </div>
            )}
            {provisionSuccess && (
              <div style={{ background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: 8, padding: '10px 14px', color: '#16a34a', fontSize: 13, marginBottom: 16 }}>
                {provisionSuccess}
              </div>
            )}

            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
              <button className="btn btn-ghost" onClick={() => setProvisionModal(false)} disabled={provisionLoading}>
                Cancelar
              </button>
              <button className="btn btn-primary" onClick={handleProvisionAccess} disabled={provisionLoading}>
                {provisionLoading ? <><div className="spinner" style={{ width: 14, height: 14 }} /> Provisionando...</> : '🔑 Criar Usuário e Conectar'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
