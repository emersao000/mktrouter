// src/pages/Devices.jsx
import { useState, useEffect, useCallback } from 'react';
import {
  Server, Plus, Trash2, Edit, RefreshCw,
  ChevronRight
} from 'lucide-react';
import { devicesAPI, monitoringAPI } from '../api';
import AddDeviceWizard from '../components/AddDeviceWizard';
import EditDeviceModal  from '../components/EditDeviceModal';
import DeviceDetail     from '../components/DeviceDetail';

export default function Devices({ liveMetrics, liveStatus }) {
  const [devices,        setDevices]        = useState([]);
  const [loading,        setLoading]        = useState(true);
  const [showWizard,     setShowWizard]     = useState(false);
  const [editingDevice,  setEditingDevice]  = useState(null);
  const [editLoadingId,  setEditLoadingId]  = useState(null);
  const [selectedDevice, setSelectedDevice] = useState(null);
  const [pollingId,      setPollingId]      = useState(null);

  const load = useCallback(async () => {
    try {
      const dashRes = await monitoringAPI.dashboard();
      setDevices(dashRes.data.devices || []);
    } catch {
      const res = await devicesAPI.list();
      setDevices(res.data || []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    if (liveMetrics) {
      setDevices(prev => prev.map(d =>
        d.id === liveMetrics.deviceId ? { ...d, metric: liveMetrics, status: 'online' } : d
      ));
    }
  }, [liveMetrics]);

  useEffect(() => {
    if (liveStatus) {
      setDevices(prev => prev.map(d =>
        d.id === liveStatus.deviceId ? { ...d, status: liveStatus.status } : d
      ));
    }
  }, [liveStatus]);

  const handleDelete = async (device) => {
    if (!confirm(`Remover "${device.name}"? Esta ação não pode ser desfeita.`)) return;
    await devicesAPI.remove(device.id);
    setDevices(prev => prev.filter(d => d.id !== device.id));
  };

  const handlePoll = async (device) => {
    setPollingId(device.id);
    try {
      await devicesAPI.poll(device.id);
      await load();
    } catch (e) {
      alert(`Erro: ${e.message}`);
    } finally {
      setPollingId(null);
    }
  };

  const handleEdit = async (device) => {
    setEditLoadingId(device.id);
    try {
      const res = await devicesAPI.get(device.id);
      setEditingDevice(res.data || device);
    } catch (e) {
      alert(`Erro ao carregar dispositivo para edição: ${e.message}`);
    } finally {
      setEditLoadingId(null);
    }
  };

  const onlineCount  = devices.filter(d => d.status === 'online').length;
  const offlineCount = devices.filter(d => d.status === 'offline').length;

  if (loading) return (
    <div className="loading-overlay">
      <div className="spinner" /> Carregando dispositivos...
    </div>
  );

  if (selectedDevice) {
    return (
      <DeviceDetail
        device={selectedDevice}
        liveMetrics={liveMetrics?.deviceId === selectedDevice.id ? liveMetrics : null}
        onBack={() => { setSelectedDevice(null); load(); }}
        onDelete={() => { handleDelete(selectedDevice); setSelectedDevice(null); }}
      />
    );
  }

  return (
    <div className="fade-in">
      {/* Toolbar */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 20 }}>
        <div style={{ fontSize: 12, color: 'var(--text-dim)', display: 'flex', gap: 12 }}>
          <span style={{ color: 'var(--green)' }}>● {onlineCount} online</span>
          <span style={{ color: offlineCount > 0 ? 'var(--red)' : 'var(--text-ghost)' }}>● {offlineCount} offline</span>
          <span style={{ color: 'var(--text-ghost)' }}>/ {devices.length} total</span>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="btn btn-ghost btn-sm" onClick={load}>
            <RefreshCw size={12} /> Atualizar
          </button>
          <button className="btn btn-primary" onClick={() => setShowWizard(true)}>
            <Plus size={14} /> Novo Dispositivo
          </button>
        </div>
      </div>

      {/* Table */}
      {devices.length > 0 ? (
        <div className="card">
          <div className="table-wrapper">
            <table>
              <thead>
                <tr>
                  <th>Status</th>
                  <th>Dispositivo</th>
                  <th>Unidade</th>
                  <th>IP VPN</th>
                  <th>CPU</th>
                  <th>RAM</th>
                  <th>Uptime</th>
                  <th>Script</th>
                  <th>Versão</th>
                  <th style={{ textAlign: 'right' }}>Ações</th>
                </tr>
              </thead>
              <tbody>
                {devices.map(d => {
                  const m        = d.metric;
                  const cpu      = m?.cpu    || 0;
                  const ram      = m?.ram_pct || 0;
                  const cpuClass = cpu > 80 ? 'crit' : cpu > 60 ? 'warn' : '';
                  const ramClass = ram > 85 ? 'crit' : ram > 70 ? 'warn' : '';
                  return (
                    <tr key={d.id} style={{ cursor: 'pointer' }} onClick={() => setSelectedDevice(d)}>
                      <td>
                        <div className={`status-badge ${d.status}`}>
                          <div className={`status-dot ${d.status}`}></div>
                          {d.status === 'online' ? 'Online' : d.status === 'offline' ? 'Offline' : '?'}
                        </div>
                      </td>
                      <td>
                        <div style={{ fontWeight: 600, color: 'var(--text-bright)', fontSize: 13 }}>{d.name}</div>
                        <div style={{ fontSize: 10, color: 'var(--text-ghost)' }}>{d.model || 'Modelo desconhecido'}</div>
                      </td>
                      <td>
                        <span style={{ color: 'var(--text-main)', fontSize: 12 }}>{d.unit}</span>
                        {d.location && <div style={{ fontSize: 10, color: 'var(--text-ghost)' }}>{d.location}</div>}
                      </td>
                      <td>
                        <div style={{ fontSize: 11, fontFamily: 'var(--font-mono)', color: 'var(--cyan)' }}>
                          {d.vpn_ip || d.ip || '—'}
                        </div>
                      </td>
                      <td>
                        {d.status === 'online' ? (
                          <div>
                            <div className={`metric-value ${cpuClass}`} style={{ fontSize: 13 }}>{cpu.toFixed(0)}%</div>
                            <div className="metric-bar" style={{ width: 60 }}>
                              <div className={`metric-bar-fill cpu ${cpuClass}`} style={{ width: `${cpu}%` }}></div>
                            </div>
                          </div>
                        ) : <span style={{ color: 'var(--text-ghost)' }}>—</span>}
                      </td>
                      <td>
                        {d.status === 'online' ? (
                          <div>
                            <div className={`metric-value ${ramClass}`} style={{ fontSize: 13 }}>{ram.toFixed(0)}%</div>
                            <div className="metric-bar" style={{ width: 60 }}>
                              <div className={`metric-bar-fill ram ${ramClass}`} style={{ width: `${ram}%` }}></div>
                            </div>
                          </div>
                        ) : <span style={{ color: 'var(--text-ghost)' }}>—</span>}
                      </td>
                      <td>
                        {m?.uptime
                          ? <span className="uptime-tag">{m.uptime.split(' ')[0]}</span>
                          : <span style={{ color: 'var(--text-ghost)' }}>—</span>}
                      </td>
                      <td>
                        <div style={{ display: 'flex', gap: 4 }}>
                          {d.script_generated
                            ? <span className="flag-badge gen">GEN</span>
                            : <span className="flag-badge pend">PEND</span>}
                          {d.script_applied && <span className="flag-badge app">APL</span>}
                        </div>
                      </td>
                      <td>
                        <span style={{ fontSize: 11, color: 'var(--text-dim)' }}>
                          {d.version ? d.version.split(' ')[0] : '—'}
                        </span>
                      </td>
                      <td onClick={e => e.stopPropagation()}>
                        <div style={{ display: 'flex', gap: 4, justifyContent: 'flex-end' }}>
                          <button className="btn btn-ghost btn-sm btn-icon" title="Forçar poll"
                            disabled={pollingId === d.id} onClick={() => handlePoll(d)}>
                            {pollingId === d.id
                              ? <div className="spinner" style={{ width: 12, height: 12 }} />
                              : <RefreshCw size={12} />}
                          </button>
                          <button className="btn btn-ghost btn-sm btn-icon" title="Editar"
                            disabled={editLoadingId === d.id}
                            onClick={() => handleEdit(d)}>
                            {editLoadingId === d.id
                              ? <div className="spinner" style={{ width: 12, height: 12 }} />
                              : <Edit size={12} />}
                          </button>
                          <button className="btn btn-ghost btn-sm btn-icon" title="Detalhes"
                            onClick={() => setSelectedDevice(d)}>
                            <ChevronRight size={12} />
                          </button>
                          <button className="btn btn-danger btn-sm btn-icon" title="Remover"
                            onClick={() => handleDelete(d)}>
                            <Trash2 size={12} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="empty-state">
          <Server size={48} />
          <div style={{ fontFamily: 'var(--font-display)', fontSize: 18, color: 'var(--text-main)' }}>
            Nenhum MikroTik cadastrado
          </div>
          <p>Clique em "Novo Dispositivo" para adicionar<br />seu primeiro MikroTik ao sistema.</p>
          <button className="btn btn-primary" onClick={() => setShowWizard(true)} style={{ marginTop: 8 }}>
            <Plus size={14} /> Adicionar MikroTik
          </button>
        </div>
      )}

      {showWizard && (
        <AddDeviceWizard
          onClose={() => setShowWizard(false)}
          onSuccess={() => { setShowWizard(false); load(); }}
        />
      )}

      {editingDevice && (
        <EditDeviceModal
          device={editingDevice}
          onClose={() => setEditingDevice(null)}
          onSaved={() => { setEditingDevice(null); load(); }}
        />
      )}
    </div>
  );
}
