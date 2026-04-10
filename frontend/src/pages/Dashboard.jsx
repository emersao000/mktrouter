// src/pages/Dashboard.jsx
import { useState, useEffect, useCallback } from 'react';
import {
  AreaChart, Area, BarChart, Bar, LineChart, Line,
  XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend
} from 'recharts';
import { Activity, Server, Wifi, WifiOff, Cpu, MemoryStick, AlertCircle, RefreshCw, TrendingUp } from 'lucide-react';
import { monitoringAPI, devicesAPI } from '../api';

const CustomTooltip = ({ active, payload, label }) => {
  if (!active || !payload?.length) return null;
  return (
    <div style={{ background: 'var(--bg-card2)', border: '1px solid var(--border)', borderRadius: 6, padding: '8px 12px', fontSize: 11 }}>
      <p style={{ color: 'var(--text-dim)', marginBottom: 4 }}>{label}</p>
      {payload.map((p, i) => (
        <p key={i} style={{ color: p.color, fontWeight: 600 }}>
          {p.name}: {typeof p.value === 'number' ? p.value.toFixed(1) : p.value}{p.unit || ''}
        </p>
      ))}
    </div>
  );
};

export default function Dashboard({ liveMetrics, liveSummary }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [selectedDevice, setSelectedDevice] = useState(null);
  const [deviceHistory, setDeviceHistory] = useState([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [historyPeriod, setHistoryPeriod] = useState('1h');

  const load = useCallback(async () => {
    try {
      const res = await monitoringAPI.dashboard();
      setData(res.data);
      if (!selectedDevice && res.data.devices?.length > 0) {
        setSelectedDevice(res.data.devices[0]);
      }
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  }, []);

  const loadHistory = useCallback(async (deviceId, period) => {
    if (!deviceId) return;
    setLoadingHistory(true);
    try {
      const res = await monitoringAPI.metrics(deviceId, period);
      const formatted = res.data.map(m => ({
        time: new Date(m.timestamp).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
        cpu: m.cpu,
        ram: m.ram_pct,
        rx: Math.round(m.rx_bytes / 1024 / 1024),
        tx: Math.round(m.tx_bytes / 1024 / 1024),
      }));
      setDeviceHistory(formatted);
    } catch (e) {
      console.error(e);
    } finally {
      setLoadingHistory(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    if (selectedDevice) loadHistory(selectedDevice.id, historyPeriod);
  }, [selectedDevice, historyPeriod, loadHistory]);

  // Update stats from live WS data
  useEffect(() => {
    if (liveSummary && data) {
      setData(prev => prev ? { ...prev, summary: { ...prev.summary, ...liveSummary } } : prev);
    }
  }, [liveSummary]);

  useEffect(() => {
    if (liveMetrics && data) {
      setData(prev => {
        if (!prev) return prev;
        return {
          ...prev,
          devices: prev.devices.map(d =>
            d.id === liveMetrics.deviceId
              ? { ...d, metric: liveMetrics, status: 'online' }
              : d
          ),
        };
      });
      // Update history chart
      if (selectedDevice?.id === liveMetrics.deviceId) {
        setDeviceHistory(prev => {
          const newPoint = {
            time: new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
            cpu: liveMetrics.cpu,
            ram: liveMetrics.ram_pct,
            rx: Math.round((liveMetrics.rx_bytes || 0) / 1024 / 1024),
            tx: Math.round((liveMetrics.tx_bytes || 0) / 1024 / 1024),
          };
          return [...prev.slice(-59), newPoint];
        });
      }
    }
  }, [liveMetrics]);

  if (loading) return (
    <div className="loading-overlay">
      <div className="spinner" />
      Carregando dashboard...
    </div>
  );

  const { summary = {}, devices = [], events = [] } = data || {};
  const onlineDevices = devices.filter(d => d.status === 'online');
  const offlineDevices = devices.filter(d => d.status === 'offline');

  // Dados para o gráfico de status
  const statusChartData = devices.map(d => ({
    name: d.name.substring(0, 10),
    cpu: d.metric?.cpu || 0,
    ram: d.metric?.ram_pct || 0,
    status: d.status,
  }));

  return (
    <div className="fade-in">
      {/* Stats */}
      <div className="stat-grid">
        <div className="stat-card cyan">
          <div className="stat-label">Total Dispositivos</div>
          <div className="stat-value cyan">{summary.total || 0}</div>
          <div className="stat-desc">MikroTiks registrados</div>
          <div className="stat-icon">🌐</div>
        </div>
        <div className="stat-card green">
          <div className="stat-label">Online</div>
          <div className="stat-value green">{summary.online || 0}</div>
          <div className="stat-desc">conectados via VPN</div>
          <div className="stat-icon">✅</div>
        </div>
        <div className="stat-card red">
          <div className="stat-label">Offline</div>
          <div className="stat-value red">{summary.offline || 0}</div>
          <div className="stat-desc">sem resposta</div>
          <div className="stat-icon">⚠️</div>
        </div>
        <div className="stat-card orange">
          <div className="stat-label">CPU Médio</div>
          <div className="stat-value orange">{summary.avgCpu || 0}%</div>
          <div className="stat-desc">média da frota</div>
          <div className="stat-icon">💻</div>
        </div>
      </div>

      {/* Charts Row */}
      <div className="charts-grid" style={{ marginBottom: 24 }}>
        {/* Gráfico CPU/RAM dos dispositivos */}
        <div className="chart-card">
          <div className="chart-title">
            <div className="chart-label" style={{ background: 'var(--cyan)' }}></div>
            CPU & RAM por Dispositivo
          </div>
          {statusChartData.length > 0 ? (
            <ResponsiveContainer width="100%" height={200}>
              <BarChart data={statusChartData} margin={{ top: 0, right: 0, left: -20, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                <XAxis dataKey="name" tick={{ fill: 'var(--text-dim)', fontSize: 10 }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fill: 'var(--text-dim)', fontSize: 10 }} axisLine={false} tickLine={false} domain={[0, 100]} />
                <Tooltip content={<CustomTooltip />} />
                <Legend wrapperStyle={{ fontSize: 11, color: 'var(--text-dim)' }} />
                <Bar dataKey="cpu" name="CPU %" fill="var(--cyan)" radius={[3, 3, 0, 0]} maxBarSize={24} opacity={0.85} />
                <Bar dataKey="ram" name="RAM %" fill="var(--green)" radius={[3, 3, 0, 0]} maxBarSize={24} opacity={0.85} />
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <div className="empty-state" style={{ padding: 40 }}>
              <Server size={32} />
              <p>Nenhum dado ainda</p>
            </div>
          )}
        </div>

        {/* Gauge-style online/offline */}
        <div className="chart-card">
          <div className="chart-title">
            <div className="chart-label" style={{ background: 'var(--green)' }}></div>
            Status da Frota em Tempo Real
          </div>
          <div style={{ display: 'flex', gap: 12, marginBottom: 20, flexWrap: 'wrap' }}>
            {devices.map(d => {
              const m = d.metric;
              const cpu = m?.cpu || 0;
              const cpuColor = cpu > 80 ? 'var(--red)' : cpu > 60 ? 'var(--orange)' : 'var(--green)';
              return (
                <div
                  key={d.id}
                  onClick={() => setSelectedDevice(d)}
                  style={{
                    background: selectedDevice?.id === d.id ? 'var(--bg-hover)' : 'var(--bg-deep)',
                    border: `1px solid ${d.status === 'online' ? 'rgba(0,255,136,0.3)' : 'var(--border)'}`,
                    borderRadius: 6,
                    padding: '8px 12px',
                    cursor: 'pointer',
                    minWidth: 110,
                    flex: '1 1 auto',
                    maxWidth: 160,
                    transition: 'var(--transition)',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 5, marginBottom: 4 }}>
                    <div className={`status-dot ${d.status}`}></div>
                    <span style={{ fontSize: 11, color: 'var(--text-bright)', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {d.name}
                    </span>
                  </div>
                  {d.status === 'online' && m ? (
                    <>
                      <div style={{ fontSize: 10, color: cpuColor }}>CPU {cpu.toFixed(0)}%</div>
                      <div style={{ fontSize: 10, color: 'var(--text-dim)' }}>RAM {(m.ram_pct || 0).toFixed(0)}%</div>
                    </>
                  ) : (
                    <div style={{ fontSize: 10, color: 'var(--red)' }}>OFFLINE</div>
                  )}
                </div>
              );
            })}
            {devices.length === 0 && (
              <div style={{ color: 'var(--text-ghost)', fontSize: 11, padding: 20 }}>
                Nenhum dispositivo cadastrado
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Device History Chart */}
      {selectedDevice && (
        <div className="card" style={{ marginBottom: 24 }}>
          <div className="card-header">
            <div className="card-title">
              <Activity size={15} />
              Histórico: <span style={{ color: 'var(--cyan)' }}>{selectedDevice.name}</span>
              <div className={`status-dot ${selectedDevice.status}`} style={{ marginLeft: 4 }}></div>
            </div>
            <div style={{ display: 'flex', gap: 6 }}>
              {['15m', '1h', '6h', '24h'].map(p => (
                <button
                  key={p}
                  className={`btn btn-ghost btn-sm ${historyPeriod === p ? 'active' : ''}`}
                  style={historyPeriod === p ? { borderColor: 'var(--cyan)', color: 'var(--cyan)' } : {}}
                  onClick={() => setHistoryPeriod(p)}
                >
                  {p}
                </button>
              ))}
            </div>
          </div>
          <div className="card-body">
            <div className="charts-grid">
              {/* CPU Chart */}
              <div>
                <div className="chart-title">
                  <div className="chart-label" style={{ background: 'var(--cyan)' }}></div>
                  CPU %
                </div>
                {loadingHistory ? (
                  <div className="loading-overlay" style={{ padding: 30 }}>
                    <div className="spinner" />
                  </div>
                ) : deviceHistory.length > 0 ? (
                  <ResponsiveContainer width="100%" height={160}>
                    <AreaChart data={deviceHistory} margin={{ top: 0, right: 0, left: -25, bottom: 0 }}>
                      <defs>
                        <linearGradient id="cpuGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="var(--cyan)" stopOpacity={0.3} />
                          <stop offset="95%" stopColor="var(--cyan)" stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                      <XAxis dataKey="time" tick={{ fill: 'var(--text-dim)', fontSize: 9 }} axisLine={false} tickLine={false} interval="preserveStartEnd" />
                      <YAxis tick={{ fill: 'var(--text-dim)', fontSize: 9 }} axisLine={false} tickLine={false} domain={[0, 100]} />
                      <Tooltip content={<CustomTooltip />} />
                      <Area type="monotone" dataKey="cpu" name="CPU" unit="%" stroke="var(--cyan)" strokeWidth={1.5} fill="url(#cpuGrad)" dot={false} />
                    </AreaChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="empty-state" style={{ padding: 30 }}>
                    <p>Sem histórico para este período</p>
                  </div>
                )}
              </div>

              {/* RAM Chart */}
              <div>
                <div className="chart-title">
                  <div className="chart-label" style={{ background: 'var(--green)' }}></div>
                  RAM %
                </div>
                {!loadingHistory && deviceHistory.length > 0 ? (
                  <ResponsiveContainer width="100%" height={160}>
                    <AreaChart data={deviceHistory} margin={{ top: 0, right: 0, left: -25, bottom: 0 }}>
                      <defs>
                        <linearGradient id="ramGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="var(--green)" stopOpacity={0.3} />
                          <stop offset="95%" stopColor="var(--green)" stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                      <XAxis dataKey="time" tick={{ fill: 'var(--text-dim)', fontSize: 9 }} axisLine={false} tickLine={false} interval="preserveStartEnd" />
                      <YAxis tick={{ fill: 'var(--text-dim)', fontSize: 9 }} axisLine={false} tickLine={false} domain={[0, 100]} />
                      <Tooltip content={<CustomTooltip />} />
                      <Area type="monotone" dataKey="ram" name="RAM" unit="%" stroke="var(--green)" strokeWidth={1.5} fill="url(#ramGrad)" dot={false} />
                    </AreaChart>
                  </ResponsiveContainer>
                ) : null}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Events Log */}
      <div className="card">
        <div className="card-header">
          <div className="card-title">
            <AlertCircle size={14} />
            Log de Eventos
          </div>
          <button className="btn btn-ghost btn-sm" onClick={load}>
            <RefreshCw size={12} /> Atualizar
          </button>
        </div>
        <div className="card-body" style={{ padding: '12px 20px' }}>
          {events.length > 0 ? (
            <div className="event-list">
              {events.map(e => (
                <div key={e.id} className={`event-item ${e.severity}`}>
                  <span className="event-time">
                    {new Date(e.timestamp).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
                  </span>
                  <span className="event-device">{e.device_name || 'Sistema'}</span>
                  <span className="event-msg">{e.message}</span>
                </div>
              ))}
            </div>
          ) : (
            <div className="empty-state" style={{ padding: 30 }}>
              <p>Nenhum evento registrado</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
