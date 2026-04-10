// src/components/WifiPanel.jsx
import { useState, useEffect } from 'react';
import { Wifi, WifiOff, Users, Plus, RefreshCw, AlertCircle, CheckCircle, Eye, EyeOff, Signal, Monitor, Smartphone, Router, ToggleLeft, ToggleRight } from 'lucide-react';
import { mikrotikAPI } from '../api';

function SignalBadge({ signal }) {
  if (!signal) return <span style={{ color: 'var(--text-muted)' }}>—</span>;
  const val = parseInt(signal);
  const color = val >= -60 ? 'var(--green)' : val >= -75 ? 'var(--orange)' : 'var(--red)';
  const label = val >= -60 ? 'Forte' : val >= -75 ? 'Médio' : 'Fraco';
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color, fontSize: 12, fontWeight: 500 }}>
      <Signal size={12} /> {signal} dBm ({label})
    </span>
  );
}

function CreateWifiModal({ device, onClose, onCreated }) {
  const [form, setForm] = useState({ ssid: '', password: '', band: '2ghz-b/g/n', disabled: false });
  const [saving, setSaving] = useState(false);
  const [showPass, setShowPass] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async () => {
    if (!form.ssid.trim()) return setError('SSID é obrigatório');
    if (form.password.length < 8) return setError('Senha deve ter no mínimo 8 caracteres');
    setError(''); setSaving(true);
    try {
      await mikrotikAPI.createWifi(device.id, form);
      onCreated(`Rede "${form.ssid}" configurada com sucesso!`);
      onClose();
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="overlay">
      <div className="modal modal-md">
        <div className="modal-header">
          <div className="modal-title"><Wifi size={16} style={{ marginRight: 6, verticalAlign: 'middle' }} /> Configurar Rede WiFi</div>
          <button className="btn btn-ghost btn-sm btn-icon" onClick={onClose}>✕</button>
        </div>
        <div className="modal-body">
          {error && (
            <div className="alert alert-error" style={{ marginBottom: 16 }}>
              <AlertCircle size={14} style={{ flexShrink: 0 }} /> {error}
            </div>
          )}
          <div className="form-group">
            <label className="form-label">Nome da Rede (SSID) *</label>
            <input className="form-input" placeholder="Ex: MinhaRede, Loja-WiFi" maxLength={32}
              value={form.ssid} onChange={e => setForm(f => ({ ...f, ssid: e.target.value }))} />
            <div className="form-hint">{form.ssid.length}/32 caracteres</div>
          </div>
          <div className="form-group">
            <label className="form-label">Senha WiFi * (mín. 8 caracteres)</label>
            <div style={{ position: 'relative' }}>
              <input
                className="form-input"
                type={showPass ? 'text' : 'password'}
                placeholder="Senha da rede"
                value={form.password}
                onChange={e => setForm(f => ({ ...f, password: e.target.value }))}
                style={{ paddingRight: 40 }}
              />
              <button
                type="button"
                onClick={() => setShowPass(s => !s)}
                style={{ position: 'absolute', right: 10, top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)' }}
              >
                {showPass ? <EyeOff size={14} /> : <Eye size={14} />}
              </button>
            </div>
          </div>
          <div className="form-row">
            <div className="form-group">
              <label className="form-label">Banda</label>
              <select className="form-select" value={form.band} onChange={e => setForm(f => ({ ...f, band: e.target.value }))}>
                <option value="2ghz-b/g/n">2.4 GHz (b/g/n)</option>
                <option value="5ghz-a/n/ac">5 GHz (a/n/ac)</option>
                <option value="2ghz-g">2.4 GHz (somente g)</option>
                <option value="2ghz-n">2.4 GHz (somente n)</option>
              </select>
            </div>
            <div className="form-group">
              <label className="form-label">Estado inicial</label>
              <select className="form-select" value={form.disabled ? 'yes' : 'no'} onChange={e => setForm(f => ({ ...f, disabled: e.target.value === 'yes' }))}>
                <option value="no">Habilitada</option>
                <option value="yes">Desabilitada</option>
              </select>
            </div>
          </div>

          <div className="alert alert-warning" style={{ marginTop: 8 }}>
            <AlertCircle size={14} style={{ flexShrink: 0 }} />
            <div style={{ fontSize: 12 }}>
              Isso reconfigura a <strong>primeira interface wireless</strong> do MikroTik. Se já houver uma rede configurada, ela será substituída.
            </div>
          </div>
        </div>
        <div className="modal-footer">
          <button className="btn btn-ghost" onClick={onClose}>Cancelar</button>
          <button className="btn btn-primary" onClick={handleSubmit} disabled={saving}>
            {saving ? <><div className="spinner" style={{ width: 14, height: 14 }} /> Aplicando...</> : <><Wifi size={14} /> Salvar Configuração</>}
          </button>
        </div>
      </div>
    </div>
  );
}

export default function WifiPanel({ device }) {
  const [wifi,       setWifi]       = useState(null);
  const [clients,    setClients]    = useState(null);
  const [loading,    setLoading]    = useState(true);
  const [loadingClients, setLoadingClients] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const [activeSection, setActiveSection] = useState('redes');
  const [toast,      setToast]      = useState(null);
  const [toggling,   setToggling]   = useState(null);

  const isOnline = device.status === 'online';

  useEffect(() => { if (isOnline) { loadWifi(); loadClients(); } }, [device.id]);

  const showToast = (msg, type = 'success') => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 3500);
  };

  const loadWifi = async () => {
    setLoading(true);
    try {
      const res = await mikrotikAPI.getWifi(device.id);
      setWifi(res.data);
    } catch (e) {
      showToast(e.message, 'error');
    } finally {
      setLoading(false);
    }
  };

  const loadClients = async () => {
    setLoadingClients(true);
    try {
      const res = await mikrotikAPI.getClients(device.id);
      setClients(res.data);
    } catch (e) {
      // silencioso — nem todo MikroTik tem wireless
    } finally {
      setLoadingClients(false);
    }
  };

  const handleToggle = async (iface, currentDisabled) => {
    setToggling(iface);
    try {
      await mikrotikAPI.toggleWifi(device.id, iface, currentDisabled); // disabled=true → queremos enable
      showToast(`${iface} ${currentDisabled ? 'habilitada' : 'desabilitada'}`);
      await loadWifi();
    } catch (e) {
      showToast(e.message, 'error');
    } finally {
      setToggling(null);
    }
  };

  if (!isOnline) return (
    <div className="alert alert-warning">
      <AlertCircle size={16} style={{ flexShrink: 0 }} />
      <div>Dispositivo <strong>offline</strong>. Conecte via VPN para gerenciar o WiFi.</div>
    </div>
  );

  const wirelessClients = clients?.wireless || [];
  const dhcpLeases = clients?.dhcpLeases || [];
  const totalClients = Math.max(wirelessClients.length, dhcpLeases.filter(l => l.status === 'bound').length);

  return (
    <div className="fade-in">
      {/* Toast */}
      {toast && (
        <div style={{
          position: 'fixed', top: 20, right: 20, zIndex: 9999,
          background: toast.type === 'error' ? '#fef2f2' : '#f0fdf4',
          border: `1px solid ${toast.type === 'error' ? '#fecaca' : '#bbf7d0'}`,
          color: toast.type === 'error' ? '#b91c1c' : '#15803d',
          padding: '10px 16px', borderRadius: 10, boxShadow: '0 4px 20px rgba(0,0,0,0.1)',
          display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, fontWeight: 500,
        }}>
          {toast.type === 'error' ? <AlertCircle size={14} /> : <CheckCircle size={14} />}
          {toast.msg}
        </div>
      )}

      {/* Sub-tabs */}
      <div style={{ display: 'flex', gap: 8, marginBottom: 20 }}>
        {[
          { id: 'redes', label: 'Redes WiFi', icon: <Wifi size={13} /> },
          { id: 'clientes', label: `Clientes${totalClients > 0 ? ` (${totalClients})` : ''}`, icon: <Users size={13} /> },
        ].map(s => (
          <button
            key={s.id}
            className={`btn btn-ghost ${activeSection === s.id ? 'active' : ''}`}
            onClick={() => setActiveSection(s.id)}
          >
            {s.icon} {s.label}
          </button>
        ))}
        <div style={{ flex: 1 }} />
        <button className="btn btn-ghost btn-sm" onClick={() => { loadWifi(); loadClients(); }}>
          <RefreshCw size={12} /> Atualizar
        </button>
      </div>

      {/* ── REDES ── */}
      {activeSection === 'redes' && (
        <div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 16 }}>
            <button className="btn btn-primary" onClick={() => setShowCreate(true)}>
              <Plus size={14} /> Configurar WiFi
            </button>
          </div>

          {loading ? (
            <div className="loading-overlay" style={{ padding: 40 }}>
              <div className="spinner" /> Carregando redes...
            </div>
          ) : wifi?.networks?.length > 0 ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {wifi.networks.map((net, i) => (
                <div key={i} className="card" style={{ padding: 0 }}>
                  <div style={{ padding: '16px 20px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                      <div style={{
                        width: 44, height: 44, borderRadius: 10,
                        background: net.disabled ? '#f8fafc' : 'var(--blue-light)',
                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                      }}>
                        {net.disabled
                          ? <WifiOff size={20} style={{ color: 'var(--text-muted)' }} />
                          : <Wifi size={20} style={{ color: 'var(--blue)' }} />}
                      </div>
                      <div>
                        <div style={{ fontWeight: 700, fontSize: 15, color: 'var(--text-primary)' }}>
                          {net.ssid || '(sem SSID)'}
                        </div>
                        <div style={{ fontSize: 12, color: 'var(--text-muted)', display: 'flex', gap: 12, marginTop: 3 }}>
                          <span>{net.name}</span>
                          {net.band && <span>{net.band}</span>}
                          {net.frequency && net.frequency !== 'auto' && <span>{net.frequency} MHz</span>}
                        </div>
                      </div>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                      <span className={`status-badge ${net.disabled ? 'offline' : 'online'}`}>
                        <div className={`status-dot ${net.disabled ? 'offline' : 'online'}`}></div>
                        {net.disabled ? 'Desabilitada' : 'Ativa'}
                      </span>
                      <button
                        className="btn btn-ghost btn-sm"
                        onClick={() => handleToggle(net.name, net.disabled)}
                        disabled={toggling === net.name}
                        title={net.disabled ? 'Habilitar' : 'Desabilitar'}
                        style={{ display: 'flex', alignItems: 'center', gap: 6 }}
                      >
                        {toggling === net.name
                          ? <div className="spinner" style={{ width: 12, height: 12 }} />
                          : net.disabled
                            ? <><ToggleLeft size={16} style={{ color: 'var(--text-muted)' }} /> Habilitar</>
                            : <><ToggleRight size={16} style={{ color: 'var(--green)' }} /> Desabilitar</>}
                      </button>
                    </div>
                  </div>

                  {/* Security profile */}
                  {wifi.profiles?.find(p => p.name !== 'default') && (
                    <div style={{ padding: '10px 20px 14px', borderTop: '1px solid var(--border)', background: 'var(--bg-page)' }}>
                      <div style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.5px', marginBottom: 6 }}>
                        Segurança
                      </div>
                      <div style={{ display: 'flex', gap: 20, fontSize: 12.5 }}>
                        <span><strong>Tipo:</strong> WPA2-PSK</span>
                        <span><strong>Modo:</strong> {net.mode || 'ap-bridge'}</span>
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <div className="empty-state card" style={{ padding: 50 }}>
              <WifiOff size={40} />
              <div style={{ fontWeight: 600, fontSize: 15, color: 'var(--text-secondary)' }}>Nenhuma interface wireless detectada</div>
              <p>Este MikroTik pode não ter suporte a WiFi ou a interface está com nome diferente.</p>
              <button className="btn btn-primary" onClick={() => setShowCreate(true)} style={{ marginTop: 8 }}>
                <Plus size={14} /> Tentar Configurar WiFi
              </button>
            </div>
          )}
        </div>
      )}

      {/* ── CLIENTES ── */}
      {activeSection === 'clientes' && (
        <div>
          {loadingClients ? (
            <div className="loading-overlay" style={{ padding: 40 }}>
              <div className="spinner" /> Carregando clientes...
            </div>
          ) : (
            <>
              {/* Clientes wireless */}
              {wirelessClients.length > 0 && (
                <div className="card" style={{ marginBottom: 16 }}>
                  <div className="card-header">
                    <div className="card-title"><Signal size={14} /> Clientes WiFi ({wirelessClients.length})</div>
                  </div>
                  <div className="table-wrapper">
                    <table>
                      <thead>
                        <tr>
                          <th>MAC</th>
                          <th>IP</th>
                          <th>Hostname</th>
                          <th>Interface</th>
                          <th>Sinal</th>
                          <th>TX / RX</th>
                          <th>Uptime</th>
                        </tr>
                      </thead>
                      <tbody>
                        {wirelessClients.map((c, i) => (
                          <tr key={i}>
                            <td><span style={{ fontFamily: 'var(--font-mono)', fontSize: 12 }}>{c.mac}</span></td>
                            <td><span style={{ fontFamily: 'var(--font-mono)', fontSize: 12, color: 'var(--blue)' }}>{c.ip}</span></td>
                            <td style={{ color: 'var(--text-secondary)' }}>{c.hostname !== '—' ? c.hostname : <span style={{ color: 'var(--text-muted)' }}>—</span>}</td>
                            <td><span style={{ fontFamily: 'var(--font-mono)', fontSize: 11 }}>{c.interface}</span></td>
                            <td><SignalBadge signal={c.signal} /></td>
                            <td style={{ fontSize: 11, color: 'var(--text-muted)' }}>{c.txRate} / {c.rxRate}</td>
                            <td><span className="uptime-tag">{c.uptime?.split(' ')[0] || '—'}</span></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Leases DHCP */}
              <div className="card">
                <div className="card-header">
                  <div className="card-title"><Monitor size={14} /> Leases DHCP ({dhcpLeases.length})</div>
                  <button className="btn btn-ghost btn-sm" onClick={loadClients}>
                    <RefreshCw size={12} /> Atualizar
                  </button>
                </div>
                {dhcpLeases.length > 0 ? (
                  <div className="table-wrapper">
                    <table>
                      <thead>
                        <tr>
                          <th>MAC</th>
                          <th>IP</th>
                          <th>Hostname</th>
                          <th>Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {dhcpLeases.map((l, i) => (
                          <tr key={i}>
                            <td><span style={{ fontFamily: 'var(--font-mono)', fontSize: 12 }}>{l.mac}</span></td>
                            <td><span style={{ fontFamily: 'var(--font-mono)', fontSize: 12, color: 'var(--blue)' }}>{l.ip}</span></td>
                            <td style={{ color: 'var(--text-secondary)', fontSize: 13 }}>{l.hostname || <span style={{ color: 'var(--text-muted)' }}>—</span>}</td>
                            <td>
                              <span className={`status-badge ${l.status === 'bound' ? 'online' : 'unknown'}`}>
                                <div className={`status-dot ${l.status === 'bound' ? 'online' : 'unknown'}`}></div>
                                {l.status}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div className="empty-state" style={{ padding: 40 }}>
                    <Users size={32} />
                    <p>Nenhum cliente DHCP encontrado</p>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      )}

      {showCreate && (
        <CreateWifiModal
          device={device}
          onClose={() => setShowCreate(false)}
          onCreated={(msg) => { showToast(msg); loadWifi(); loadClients(); }}
        />
      )}
    </div>
  );
}
