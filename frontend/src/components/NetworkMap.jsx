import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Edit2,
  ExternalLink,
  GitFork,
  HelpCircle,
  List,
  Loader,
  Monitor,
  Play,
  Printer,
  Radio,
  RefreshCw,
  Router,
  Shield,
  Smartphone,
  Tablet,
  Wifi,
  X,
} from 'lucide-react';
import { networkAPI, remoteDesktopAPI } from '../api';

const TYPE_CFG = {
  switch: { label: 'Switch', color: '#38bdf8', bg: 'rgba(56,189,248,0.16)', icon: Router },
  wifi_antenna: { label: 'Antena WiFi', color: '#22c55e', bg: 'rgba(34,197,94,0.16)', icon: Radio },
  ap: { label: 'Access Point', color: '#14b8a6', bg: 'rgba(20,184,166,0.16)', icon: Wifi },
  camera: { label: 'Camera', color: '#f59e0b', bg: 'rgba(245,158,11,0.16)', icon: Camera },
  dvr: { label: 'DVR', color: '#fb7185', bg: 'rgba(251,113,133,0.16)', icon: Shield },
  printer: { label: 'Impressora', color: '#94a3b8', bg: 'rgba(148,163,184,0.14)', icon: Printer },
  phone: { label: 'Celular', color: '#a78bfa', bg: 'rgba(167,139,250,0.16)', icon: Smartphone },
  tablet: { label: 'Tablet', color: '#8b5cf6', bg: 'rgba(139,92,246,0.16)', icon: Tablet },
  pc: { label: 'Computador', color: '#60a5fa', bg: 'rgba(96,165,250,0.14)', icon: Monitor },
  reception_pc: { label: 'Computador Recepcao', color: '#22c55e', bg: 'rgba(34,197,94,0.16)', icon: Monitor },
  catraca: { label: 'Catraca', color: '#f87171', bg: 'rgba(248,113,113,0.16)', icon: Shield },
  router: { label: 'Roteador', color: '#06b6d4', bg: 'rgba(6,182,212,0.16)', icon: Router },
  unknown: { label: 'Desconhecido', color: '#64748b', bg: 'rgba(100,116,139,0.14)', icon: HelpCircle },
};

const DEVICE_TYPES = Object.keys(TYPE_CFG);
const TRACKABLE_TYPES = ['wifi_antenna', 'catraca', 'pc', 'reception_pc', 'dvr', 'tablet', 'phone'];
const REMOTE_DESKTOP_TYPES = ['pc', 'reception_pc'];

function supportsRemoteDesktop(device) {
  return REMOTE_DESKTOP_TYPES.includes(String(device?.device_type || '').toLowerCase());
}

function blankRemoteDesktopForm() {
  return {
    username: '',
    password: '',
    domain: '',
    security_mode: 'any',
    ignore_cert: true,
    width: 1600,
    height: 900,
  };
}

function getDeviceDisplayName(device) {
  return device.display_name || device.comment || device.hostname || '';
}

function getVisualState(device) {
  if (device.is_tracked) {
    return device.ping_status === 'online' ? 'online' : 'offline';
  }
  return device.is_present ? 'online' : 'offline';
}

function openDirectTarget(target) {
  window.open(`http://${target}/`, '_blank', 'noopener,noreferrer');
}

async function openDirectTargetResolved(mikrotikId, target, port = 80) {
  if (!target) return;
  try {
    const res = await networkAPI.resolve(mikrotikId, target, port);
    const accessIp = res?.data?.accessIp || target;
    openDirectTarget(accessIp);
  } catch {
    openDirectTarget(target);
  }
}

function DeviceGlyph({ type, size = 16, color }) {
  const Icon = (TYPE_CFG[type] || TYPE_CFG.unknown).icon;
  return <Icon size={size} color={color} strokeWidth={2} />;
}

async function ensureProxySession() {
  const token = localStorage.getItem('mkt_token');
  const res = await fetch('/api/auth/proxy-session', {
    method: 'POST',
    credentials: 'same-origin',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || 'Falha ao criar sessao do proxy');
  }
}

async function proxyUrl(mikrotikId, mikrotikName, target, label) {
  const token = localStorage.getItem('mkt_token');
  const res = await fetch('/api/auth/proxy-ticket', {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ deviceId: mikrotikId, deviceName: mikrotikName, target, label }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || 'Falha ao criar ticket do proxy');
  const alias = body.data?.alias;
  const ticket = body.data?.ticket;
  const openToken = body.data?.openToken;
  const query = openToken ? `?proxy_token=${encodeURIComponent(openToken)}` : '';
  if (ticket) return `http://mkt-${ticket}.localhost:3001/${query}`;
  if (alias) return `http://${alias}.localhost:3001/${query}`;
  throw new Error('Ticket do proxy nao retornado');
}

async function openProxyTarget(mikrotikId, mikrotikName, target, label) {
  const tab = window.open('about:blank', '_blank');
  try {
    await ensureProxySession();
    const url = await proxyUrl(mikrotikId, mikrotikName, target, label);
    if (tab) tab.location.href = url;
    else window.open(url, '_blank');
  } catch (err) {
    if (tab) tab.close();
    alert(err.message || 'Falha ao abrir proxy');
  }
}

async function openRemoteDesktopSession(mikrotikId, networkDeviceId) {
  const tab = window.open('about:blank', '_blank');
  try {
    const res = await remoteDesktopAPI.launch(mikrotikId, networkDeviceId);
    const url = res?.data?.url;
    if (!url) throw new Error('Guacamole nao retornou URL de acesso');
    if (tab) tab.location.href = url;
    else window.open(url, '_blank', 'noopener,noreferrer');
  } catch (err) {
    if (tab) tab.close();
    throw err;
  }
}

function TopologyMap({ mikrotik, devices, onSelect, selectedId, onNodeClick, realtime = false }) {
  const wrapperRef = useRef(null);
  const [dims, setDims] = useState({ w: 900, h: 620 });

  useEffect(() => {
    const obs = new ResizeObserver(entries => {
      const { width } = entries[0].contentRect;
      setDims({ w: width, h: Math.max(520, Math.min(760, width * 0.7)) });
    });
    if (wrapperRef.current) obs.observe(wrapperRef.current);
    return () => obs.disconnect();
  }, []);

  const { w, h } = dims;
  const cx = w / 2;
  const cy = h / 2;
  const mkR = 44;
  const availableRadius = Math.min(w, h) * 0.42;

  const wrapLabel = (text = '', max = 16) => {
    const value = String(text || '').trim();
    if (!value) return [];
    const words = value.split(/\s+/);
    const lines = [];
    let current = '';
    for (const word of words) {
      const next = current ? `${current} ${word}` : word;
      if (next.length <= max) current = next;
      else {
        if (current) lines.push(current);
        current = word;
      }
    }
    if (current) lines.push(current);
    return lines.slice(0, 2);
  };

  const sectors = useMemo(() => {
    const order = ['switch', 'wifi_antenna', 'ap', 'reception_pc', 'pc', 'dvr', 'camera', 'catraca', 'tablet', 'phone', 'printer', 'router', 'unknown'];
    const groups = order
      .map(type => ({
        type,
        items: devices
          .filter(item => item.device_type === type)
          .sort((a, b) => (getDeviceDisplayName(a) || a.hostname || a.ip || '').localeCompare(getDeviceDisplayName(b) || b.hostname || b.ip || '', 'pt-BR')),
      }))
      .filter(group => group.items.length > 0);

    const sectorCount = Math.max(groups.length, 1);
    const arc = (Math.PI * 2) / sectorCount;
    const startOffset = -Math.PI / 2;

    return groups.flatMap((group, groupIndex) => {
      const sectorStart = startOffset + groupIndex * arc;
      const sectorCenter = sectorStart + arc / 2;
      const rows = [];
      let consumed = 0;
      let ringIndex = 0;

      while (consumed < group.items.length) {
        const capacity = 6 + ringIndex * 3;
        rows.push(group.items.slice(consumed, consumed + capacity));
        consumed += capacity;
        ringIndex += 1;
      }

      return rows.flatMap((row, rowIndex) => {
        const ringRadius = Math.min(availableRadius * 0.44 + rowIndex * 54, availableRadius);
        const rowArc = Math.min(arc * 0.82, 0.95 + row.length * 0.03);
        return row.map((item, itemIndex) => {
          const angle = row.length === 1
            ? sectorCenter
            : sectorCenter - rowArc / 2 + (rowArc * itemIndex) / (row.length - 1);
          return {
            ...item,
            x: cx + ringRadius * Math.cos(angle),
            y: cy + ringRadius * Math.sin(angle),
            angle,
            groupType: group.type,
            ringRadius,
          };
        });
      });
    });
  }, [availableRadius, cx, cy, devices]);

  const totalDevices = devices.length;

  return (
    <div ref={wrapperRef}>
      <svg width="100%" height={h} style={{ display: 'block' }}>
        <defs>
          <radialGradient id="mkGlow" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.18" />
            <stop offset="100%" stopColor="#38bdf8" stopOpacity="0" />
          </radialGradient>
          <radialGradient id="nodeCore" cx="50%" cy="45%" r="65%">
            <stop offset="0%" stopColor="#ffffff" />
            <stop offset="100%" stopColor="#f8fafc" />
          </radialGradient>
        </defs>

        <rect x="0" y="0" width={w} height={h} rx="24" fill="#f2f6fb" />
        <rect x="18" y="18" width={w - 36} height={h - 36} rx="22" fill="rgba(255,255,255,0.58)" />
        <circle cx={cx} cy={cy} r={availableRadius + 36} fill="rgba(59,130,246,0.03)" />
        <circle cx={cx} cy={cy} r={availableRadius * 0.7} fill="rgba(56,189,248,0.03)" />

        {[0.24, 0.38, 0.52, 0.66, 0.8].map(scale => (
          <circle
            key={scale}
            cx={cx}
            cy={cy}
            r={availableRadius * scale}
            fill="none"
            stroke="rgba(148,163,184,0.18)"
            strokeWidth="1"
            strokeDasharray="2 6"
          />
        ))}

        {sectors.map(item => {
          const baseCfg = TYPE_CFG[item.device_type] || TYPE_CFG.unknown;
          const visualState = getVisualState(item);
          const cfg = visualState === 'offline'
            ? { ...baseCfg, color: '#ef4444', bg: 'rgba(239,68,68,0.10)' }
            : visualState === 'online'
              ? { ...baseCfg, color: '#22c55e', bg: 'rgba(34,197,94,0.10)' }
              : baseCfg;
          const isSelected = selectedId === item.id;
          const nodeRadius = totalDevices > 36 ? 18 : 22;
          const x1 = cx + (mkR + 4) * Math.cos(item.angle);
          const y1 = cy + (mkR + 4) * Math.sin(item.angle);
          const x2 = item.x - nodeRadius * Math.cos(item.angle);
          const y2 = item.y - nodeRadius * Math.sin(item.angle);
          const label = getDeviceDisplayName(item) || item.hostname || item.vendor || item.ip || cfg.label;
          const labelLines = wrapLabel(label, totalDevices > 24 ? 14 : 18);
          const showLabel = isSelected || realtime || totalDevices <= 14 || item.is_tracked;
          const pathId = `topology-path-${item.id}`;

          const handleNodeActivate = () => {
            if (onNodeClick && item.ip) {
              onNodeClick(item);
              return;
            }
            onSelect(isSelected ? null : item);
          };

          return (
            <g key={item.id} style={{ cursor: 'pointer' }} onClick={handleNodeActivate}>
              <path id={pathId} d={`M ${x1} ${y1} L ${x2} ${y2}`} fill="none" stroke="none" />
              <line
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                stroke={cfg.color}
                strokeWidth={isSelected ? 2.2 : 1.1}
                strokeOpacity={isSelected ? 0.5 : 0.16}
                strokeDasharray={isSelected ? 'none' : '3 5'}
              />
              {realtime && visualState === 'online' && (
                <circle r="2.8" fill={cfg.color} opacity="0.85" pointerEvents="none">
                  <animateMotion dur="2.2s" repeatCount="indefinite">
                    <mpath href={`#${pathId}`} />
                  </animateMotion>
                </circle>
              )}
              <circle cx={item.x} cy={item.y} r={nodeRadius + 4} fill={cfg.color} opacity={isSelected ? 0.12 : 0.05} />
              <circle
                cx={item.x}
                cy={item.y}
                r={nodeRadius}
                fill="url(#nodeCore)"
                stroke={cfg.color}
                strokeWidth={isSelected ? 2 : 1.35}
              />
              <foreignObject x={item.x - 9} y={item.y - 10} width="18" height="18" style={{ pointerEvents: 'none' }}>
                <div style={{ width: 18, height: 18, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <DeviceGlyph type={item.device_type} size={14} color={cfg.color} />
                </div>
              </foreignObject>
              <text x={item.x} y={item.y + nodeRadius + 11} textAnchor="middle" fontSize="8" fill={cfg.color} fontFamily="monospace" fontWeight="700">
                {item.ip || '-'}
              </text>
              {visualState === 'online' && (
                <circle cx={item.x + nodeRadius - 2} cy={item.y - nodeRadius + 2} r="4.2" fill="#22c55e" stroke="#ffffff" strokeWidth="1.4">
                  {realtime && <animate attributeName="opacity" values="1;0.45;1" dur="1.4s" repeatCount="indefinite" />}
                </circle>
              )}
              {showLabel && labelLines.map((line, index) => (
                <text
                  key={`${item.id}-${index}`}
                  x={item.x}
                  y={item.y + nodeRadius + 23 + (index * 10)}
                  textAnchor="middle"
                  fontSize="8.5"
                  fill="#334155"
                  fontFamily="system-ui, sans-serif"
                  fontWeight={isSelected ? 700 : 500}
                >
                  {line}
                </text>
              ))}
              {item.is_tracked && visualState === 'offline' && (
                <text
                  x={item.x}
                  y={item.y + nodeRadius + 23 + (labelLines.length * 10)}
                  textAnchor="middle"
                  fontSize="8"
                  fill="#ef4444"
                  fontFamily="system-ui, sans-serif"
                  fontWeight={700}
                >
                  offline
                </text>
              )}
            </g>
          );
        })}

        <g>
          <circle cx={cx} cy={cy} r={mkR * 2.1} fill="url(#mkGlow)" />
          {realtime && (
            <circle cx={cx} cy={cy} r={mkR + 10} fill="none" stroke="rgba(34,211,238,0.32)" strokeWidth="1.6" pointerEvents="none">
              <animate attributeName="r" values={`${mkR + 6};${mkR + 18};${mkR + 6}`} dur="2.4s" repeatCount="indefinite" />
              <animate attributeName="opacity" values="0.5;0.08;0.5" dur="2.4s" repeatCount="indefinite" />
            </circle>
          )}
          <circle cx={cx} cy={cy} r={mkR} fill="#ffffff" stroke="#22d3ee" strokeWidth="2.4" />
          <foreignObject x={cx - 12} y={cy - 25} width="24" height="24" style={{ pointerEvents: 'none' }}>
            <div style={{ width: 24, height: 24, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Router size={20} color="#22d3ee" strokeWidth={2.2} />
            </div>
          </foreignObject>
          <text x={cx} y={cy + 10} textAnchor="middle" fontSize="9" fill="#0284c7" fontFamily="monospace" fontWeight="700">
            {(mikrotik.name || 'MikroTik').toUpperCase().slice(0, 10)}
          </text>
          <text x={cx} y={cy + 22} textAnchor="middle" fontSize="8" fill="#0ea5e9" fontFamily="monospace">
            {mikrotik.vpn_ip || mikrotik.ip}
          </text>
          <circle cx={cx + mkR - 5} cy={cy - mkR + 5} r="5" fill={mikrotik.status === 'online' ? '#22c55e' : '#ef4444'} stroke="#ffffff" strokeWidth="2" />
        </g>
      </svg>
    </div>
  );
}

function DevicePanel({ device, mikrotikId, mikrotikName, mikrotikVpnIp, onClose, onUpdate }) {
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({
    device_type: TRACKABLE_TYPES.includes(device.device_type) ? device.device_type : 'wifi_antenna',
    display_name: device.display_name || '',
    comment: device.comment || '',
  });
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const cfg = TYPE_CFG[device.device_type] || TYPE_CFG.unknown;

  useEffect(() => {
    setEditing(false);
    setSaveError('');
    setForm({
      device_type: TRACKABLE_TYPES.includes(device.device_type) ? device.device_type : 'wifi_antenna',
      display_name: device.display_name || '',
      comment: device.comment || '',
    });
  }, [device]);

  async function save() {
    const displayName = form.display_name.trim();
    if (!displayName) {
      setSaveError('Informe o nome do dispositivo.');
      return;
    }
    if (!device.mac) {
      setSaveError('Esse dispositivo nao possui MAC valido para mapeamento.');
      return;
    }

    setSaving(true);
    setSaveError('');
    try {
      const payload = {
        device_type: form.device_type,
        display_name: displayName,
        comment: form.comment.trim() || displayName,
        is_tracked: true,
      };
      await networkAPI.updateType(mikrotikId, device.id, payload);
      onUpdate({ ...device, ...payload });
      setEditing(false);
    } catch (err) {
      setSaveError(err.message || 'Falha ao salvar.');
    } finally {
      setSaving(false);
    }
  }

  const infoRows = [
    ['IP atual', device.ip || '-'],
    ['MAC address', device.mac || '-'],
    ['Hostname', device.hostname || '-'],
    ['Fabricante', device.vendor || '-'],
    ['Interface', device.interface || '-'],
    ['Nome mapeado', getDeviceDisplayName(device) || '-'],
    ['Rastreio', device.is_tracked ? 'Mapeado por MAC' : 'Nao mapeado'],
    ['Status', device.is_tracked ? (device.ping_status === 'online' ? 'Online' : 'Offline') : (device.is_present ? 'Online' : 'Offline')],
    ['Ultimo scan', device.last_seen ? new Date(device.last_seen).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '-'],
    ['Ultima troca de IP', device.last_ip_change_at ? new Date(device.last_ip_change_at).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '-'],
    ['Ultimo ping', device.last_ping_at ? new Date(device.last_ping_at).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '-'],
  ];

  return (
    <div
      style={{
        position: 'absolute',
        top: 8,
        right: 8,
        width: 290,
        background: 'rgba(13,25,35,0.98)',
        border: `1px solid ${cfg.color}40`,
        borderRadius: 12,
        padding: 16,
        backdropFilter: 'blur(12px)',
        boxShadow: `0 0 24px ${cfg.color}20`,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div style={{ width: 32, height: 32, borderRadius: 10, background: cfg.bg, display: 'flex', alignItems: 'center', justifyContent: 'center', border: `1px solid ${cfg.color}30` }}>
            <DeviceGlyph type={device.device_type} size={16} color={cfg.color} />
          </div>
          <div>
            <div style={{ fontSize: 12, fontWeight: 700, color: cfg.color }}>{cfg.label}</div>
            <div style={{ fontSize: 10, color: 'rgba(255,255,255,0.45)', fontFamily: 'monospace' }}>{device.mac || '-'}</div>
          </div>
        </div>
        <button onClick={onClose} style={{ background: 'none', border: 'none', color: 'rgba(255,255,255,0.4)', cursor: 'pointer', padding: 2 }}>
          <X size={14} />
        </button>
      </div>

      {infoRows.map(([label, value]) => (
        <div key={label} style={{ display: 'flex', justifyContent: 'space-between', gap: 10, padding: '4px 0', borderBottom: '1px solid rgba(255,255,255,0.04)' }}>
          <span style={{ fontSize: 10, color: 'rgba(255,255,255,0.38)' }}>{label}</span>
          <span style={{ fontSize: 10, color: 'rgba(255,255,255,0.76)', textAlign: 'right', maxWidth: 160, wordBreak: 'break-word', fontFamily: label.includes('IP') || label.includes('MAC') ? 'monospace' : 'inherit' }}>
            {value}
          </span>
        </div>
      ))}

      {device.ip && (
        <div style={{ display: 'flex', gap: 6, marginTop: 12 }}>
          <button
            type="button"
            onClick={() => openDirectTargetResolved(mikrotikId, device.ip)}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
              flex: 1,
              padding: '6px 0',
              borderRadius: 6,
              border: `1px solid ${cfg.color}50`,
              background: `${cfg.color}15`,
              color: cfg.color,
              fontSize: 11,
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            <ExternalLink size={11} />
            Direto
          </button>
          <button
            type="button"
            onClick={() => openProxyTarget(mikrotikId, mikrotikName, device.ip, getDeviceDisplayName(device) || device.device_type)}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
              padding: '6px 9px',
              borderRadius: 6,
              border: `1px solid ${cfg.color}35`,
              background: 'rgba(255,255,255,0.04)',
              color: cfg.color,
              fontSize: 11,
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            Abrir
          </button>
        </div>
      )}

      {editing ? (
        <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
          <select
            value={form.device_type}
            onChange={e => setForm(prev => ({ ...prev, device_type: e.target.value }))}
            style={{ background: '#0d1923', border: '1px solid rgba(255,255,255,0.15)', color: 'white', borderRadius: 6, padding: '6px 8px', fontSize: 11 }}
          >
            {TRACKABLE_TYPES.map(type => (
              <option key={type} value={type}>{TYPE_CFG[type].label}</option>
            ))}
          </select>
          <input
            value={form.display_name}
            onChange={e => setForm(prev => ({ ...prev, display_name: e.target.value }))}
            placeholder="Nome do dispositivo"
            style={{ background: '#0d1923', border: '1px solid rgba(255,255,255,0.15)', color: 'white', borderRadius: 6, padding: '6px 8px', fontSize: 11 }}
          />
          <input
            value={form.comment}
            onChange={e => setForm(prev => ({ ...prev, comment: e.target.value }))}
            placeholder="Observacao opcional"
            style={{ background: '#0d1923', border: '1px solid rgba(255,255,255,0.15)', color: 'white', borderRadius: 6, padding: '6px 8px', fontSize: 11 }}
          />
          <div style={{ fontSize: 10, lineHeight: 1.5, color: 'rgba(255,255,255,0.65)', padding: '8px 10px', borderRadius: 8, background: 'rgba(255,255,255,0.04)' }}>
            Ao salvar, esse dispositivo fica mapeado pelo MAC address. Se o IP mudar, o sistema atualiza automaticamente no proximo scan.
          </div>
          {saveError && (
            <div style={{ fontSize: 10, color: '#fca5a5', background: 'rgba(239,68,68,0.12)', border: '1px solid rgba(239,68,68,0.35)', borderRadius: 8, padding: '8px 10px' }}>
              {saveError}
            </div>
          )}
          <div style={{ display: 'flex', gap: 6 }}>
            <button
              onClick={save}
              disabled={saving}
              style={{
                flex: 1,
                padding: '6px 0',
                borderRadius: 6,
                border: 'none',
                cursor: 'pointer',
                background: `${cfg.color}22`,
                color: cfg.color,
                fontSize: 11,
                fontWeight: 600,
              }}
            >
              {saving ? 'Salvando...' : 'Salvar mapeamento'}
            </button>
            <button
              onClick={() => setEditing(false)}
              style={{
                padding: '6px 10px',
                borderRadius: 6,
                border: 'none',
                cursor: 'pointer',
                background: 'rgba(255,255,255,0.06)',
                color: 'rgba(255,255,255,0.6)',
                fontSize: 11,
              }}
            >
              Cancelar
            </button>
          </div>
        </div>
      ) : (
        <>
          <div style={{ marginTop: 12, fontSize: 10, lineHeight: 1.5, color: 'rgba(255,255,255,0.58)' }}>
            Clique abaixo para cadastrar esse equipamento pelo MAC e manter o IP sincronizado em tempo real.
          </div>
          <button
            onClick={() => setEditing(true)}
            style={{
              width: '100%',
              marginTop: 10,
              padding: '6px 0',
              borderRadius: 6,
              border: `1px solid ${cfg.color}30`,
              background: `${cfg.color}0a`,
              color: cfg.color,
              fontSize: 11,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
            }}
          >
            <Edit2 size={11} />
            {device.is_tracked ? 'Editar mapeamento' : 'Mapear por MAC'}
          </button>
        </>
      )}
    </div>
  );
}

function RemoteDesktopModal({ mikrotik, target, onClose, onProfileSaved }) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [launching, setLaunching] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState('');
  const [hasSavedProfile, setHasSavedProfile] = useState(false);
  const [form, setForm] = useState(blankRemoteDesktopForm());

  useEffect(() => {
    if (!target) return undefined;
    let cancelled = false;
    setLoading(true);
    setError('');
    setHasSavedProfile(false);
    setForm(blankRemoteDesktopForm());

    remoteDesktopAPI.getProfile(mikrotik.id, target.id)
      .then((res) => {
        if (cancelled) return;
        if (!res?.data?.supported) {
          setError('Esse equipamento nao suporta acesso remoto via RDP.');
          return;
        }
        const profile = res?.data?.profile;
        if (profile) {
          setHasSavedProfile(true);
          setForm({
            username: profile.username || '',
            password: '',
            domain: profile.domain || '',
            security_mode: profile.security_mode || 'any',
            ignore_cert: profile.ignore_cert !== 0,
            width: Number(profile.width) || 1600,
            height: Number(profile.height) || 900,
          });
        }
      })
      .catch((err) => {
        if (!cancelled) setError(err.message || 'Falha ao carregar perfil RDP.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [mikrotik.id, target]);

  if (!target) return null;

  function patchForm(key, value) {
    setForm(prev => ({ ...prev, [key]: value }));
  }

  async function saveProfile() {
    const username = form.username.trim();
    const password = form.password.trim();
    if (!username) {
      throw new Error('Informe o usuario RDP.');
    }
    if (!hasSavedProfile && !password) {
      throw new Error('Informe a senha RDP.');
    }

    await remoteDesktopAPI.saveProfile(mikrotik.id, target.id, {
      username,
      password,
      domain: form.domain.trim(),
      security_mode: form.security_mode,
      ignore_cert: !!form.ignore_cert,
      width: Number(form.width) || 1600,
      height: Number(form.height) || 900,
    });

    setHasSavedProfile(true);
    setForm(prev => ({ ...prev, password: '' }));
    onProfileSaved?.(target.id);
  }

  async function handleSaveOnly() {
    setSaving(true);
    setError('');
    try {
      await saveProfile();
    } catch (err) {
      setError(err.message || 'Falha ao salvar perfil RDP.');
    } finally {
      setSaving(false);
    }
  }

  async function handleLaunch() {
    setLaunching(true);
    setError('');
    try {
      await saveProfile();
      await openRemoteDesktopSession(mikrotik.id, target.id);
      onClose();
    } catch (err) {
      setError(err.message || 'Falha ao abrir a area de trabalho remota.');
    } finally {
      setLaunching(false);
    }
  }

  async function handleRemove() {
    setRemoving(true);
    setError('');
    try {
      await remoteDesktopAPI.removeProfile(mikrotik.id, target.id);
      setHasSavedProfile(false);
      setForm(blankRemoteDesktopForm());
      onProfileSaved?.(target.id, false);
    } catch (err) {
      setError(err.message || 'Falha ao remover perfil RDP.');
    } finally {
      setRemoving(false);
    }
  }

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(2,6,23,0.58)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 1000,
        padding: 24,
      }}
      onClick={onClose}
    >
      <div
        onClick={e => e.stopPropagation()}
        style={{
          width: 'min(560px, 100%)',
          background: '#ffffff',
          borderRadius: 22,
          border: '1px solid #dbe4ee',
          boxShadow: '0 30px 80px rgba(15,23,42,0.22)',
          overflow: 'hidden',
        }}
      >
        <div style={{ padding: '20px 24px', borderBottom: '1px solid #e2e8f0', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16 }}>
          <div>
            <div style={{ fontSize: 18, fontWeight: 700, color: '#0f172a' }}>Area de trabalho remota</div>
            <div style={{ marginTop: 4, fontSize: 12, color: '#64748b' }}>
              {getDeviceDisplayName(target) || target.hostname || target.ip || `Equipamento ${target.id}`} • {target.ip || 'sem IP'}
            </div>
          </div>
          <button onClick={onClose} style={{ background: 'none', border: 'none', color: '#64748b', cursor: 'pointer', padding: 4 }}>
            <X size={18} />
          </button>
        </div>

        <div style={{ padding: 24, display: 'grid', gap: 16 }}>
          {loading ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: '#64748b', fontSize: 13 }}>
              <Loader size={16} style={{ animation: 'spin 1s linear infinite' }} />
              Carregando configuracao RDP...
            </div>
          ) : (
            <>
              <div style={{ display: 'grid', gap: 14, gridTemplateColumns: '1fr 1fr' }}>
                <label style={{ display: 'grid', gap: 6 }}>
                  <span style={{ fontSize: 12, fontWeight: 600, color: '#334155' }}>Usuario</span>
                  <input
                    value={form.username}
                    onChange={e => patchForm('username', e.target.value)}
                    placeholder="Ex.: leandro, Leandro Domiciano ou NOMEPC\\leandro"
                    style={{ borderRadius: 12, border: '1px solid #cbd5e1', padding: '11px 12px', fontSize: 13 }}
                  />
                  <span style={{ fontSize: 11, color: '#64748b' }}>
                    Use o usuario real de login do Windows. Se necessario, teste tambem no formato NOMEPC\\usuario.
                  </span>
                </label>
                <label style={{ display: 'grid', gap: 6 }}>
                  <span style={{ fontSize: 12, fontWeight: 600, color: '#334155' }}>
                    Senha {hasSavedProfile ? '(preencha apenas para trocar)' : ''}
                  </span>
                  <input
                    type="password"
                    value={form.password}
                    onChange={e => patchForm('password', e.target.value)}
                    placeholder={hasSavedProfile ? 'Senha ja salva' : 'Senha RDP'}
                    style={{ borderRadius: 12, border: '1px solid #cbd5e1', padding: '11px 12px', fontSize: 13 }}
                  />
                </label>
                <label style={{ display: 'grid', gap: 6 }}>
                  <span style={{ fontSize: 12, fontWeight: 600, color: '#334155' }}>Dominio</span>
                  <input
                    value={form.domain}
                    onChange={e => patchForm('domain', e.target.value)}
                    placeholder="Opcional"
                    style={{ borderRadius: 12, border: '1px solid #cbd5e1', padding: '11px 12px', fontSize: 13 }}
                  />
                </label>
                <label style={{ display: 'grid', gap: 6 }}>
                  <span style={{ fontSize: 12, fontWeight: 600, color: '#334155' }}>Seguranca RDP</span>
                  <select
                    value={form.security_mode}
                    onChange={e => patchForm('security_mode', e.target.value)}
                    style={{ borderRadius: 12, border: '1px solid #cbd5e1', padding: '11px 12px', fontSize: 13, background: '#fff' }}
                  >
                    <option value="any">Automatica</option>
                    <option value="nla">NLA</option>
                    <option value="rdp">RDP</option>
                    <option value="tls">TLS</option>
                  </select>
                </label>
              </div>

              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: '#475569' }}>
                <input
                  type="checkbox"
                  checked={!!form.ignore_cert}
                  onChange={e => patchForm('ignore_cert', e.target.checked)}
                />
                Ignorar certificado/TLS do host remoto
              </label>

              <div style={{ fontSize: 12, lineHeight: 1.6, color: '#64748b', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 14, padding: '12px 14px' }}>
                O acesso e aberto no navegador usando Guacamole no VPS. Depois da primeira configuracao, o botao do computador passa a abrir a area de trabalho diretamente.
              </div>

              {error && (
                <div style={{ fontSize: 12, color: '#dc2626', background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.2)', borderRadius: 12, padding: '10px 12px' }}>
                  {error}
                </div>
              )}
            </>
          )}
        </div>

        <div style={{ padding: '18px 24px', borderTop: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between', gap: 12 }}>
          <div>
            {hasSavedProfile && (
              <button
                type="button"
                onClick={handleRemove}
                disabled={loading || saving || launching || removing}
                style={{
                  padding: '10px 14px',
                  borderRadius: 12,
                  border: '1px solid #fecaca',
                  background: '#fff5f5',
                  color: '#dc2626',
                  fontWeight: 700,
                  cursor: 'pointer',
                  opacity: loading || saving || launching || removing ? 0.6 : 1,
                }}
              >
                {removing ? 'Removendo...' : 'Remover perfil'}
              </button>
            )}
          </div>
          <div style={{ display: 'flex', gap: 10 }}>
            <button
              type="button"
              onClick={handleSaveOnly}
              disabled={loading || saving || launching || removing}
              style={{
                padding: '10px 14px',
                borderRadius: 12,
                border: '1px solid #cbd5e1',
                background: '#fff',
                color: '#334155',
                fontWeight: 700,
                cursor: 'pointer',
                opacity: loading || saving || launching || removing ? 0.6 : 1,
              }}
            >
              {saving ? 'Salvando...' : 'Salvar perfil'}
            </button>
            <button
              type="button"
              onClick={handleLaunch}
              disabled={loading || saving || launching || removing}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 8,
                padding: '10px 16px',
                borderRadius: 12,
                border: 'none',
                background: 'linear-gradient(135deg, #2563eb, #0ea5e9)',
                color: '#fff',
                fontWeight: 700,
                cursor: 'pointer',
                opacity: loading || saving || launching || removing ? 0.6 : 1,
              }}
            >
              <Play size={14} />
              {launching ? 'Abrindo...' : hasSavedProfile ? 'Abrir area de trabalho' : 'Salvar e abrir'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function MappedEquipmentCards({ device, devices, onSelect, onRemoteDesktop, onConfigureRemoteDesktop }) {
  return (
    <div style={{ overflowX: 'auto' }}>
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12, background: '#fff', border: '1px solid #e2e8f0', borderRadius: 14, overflow: 'hidden' }}>
        <thead>
          <tr style={{ borderBottom: '1px solid #e2e8f0', background: '#f8fafc' }}>
            {['Tipo', 'Nome', 'IP atual', 'MAC', 'Fabricante', 'Interface', 'Status', 'Acao'].map(header => (
              <th key={header} style={{ padding: '9px 10px', textAlign: 'left', color: '#94a3b8', fontSize: 10, textTransform: 'uppercase', letterSpacing: '1px', whiteSpace: 'nowrap' }}>
                {header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {devices.map(item => {
            const baseCfg = TYPE_CFG[item.device_type] || TYPE_CFG.unknown;
            const visualState = getVisualState(item);
            const cfg = visualState === 'offline'
              ? { ...baseCfg, color: '#ef4444', bg: 'rgba(239,68,68,0.10)' }
              : visualState === 'online'
                ? { ...baseCfg, color: '#22c55e', bg: 'rgba(34,197,94,0.10)' }
                : baseCfg;
            const displayName = getDeviceDisplayName(item) || cfg.label;

            return (
              <tr key={item.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                <td style={{ padding: '10px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 20, height: 20, borderRadius: 999, background: cfg.bg, border: `1px solid ${cfg.color}24` }}>
                      <DeviceGlyph type={item.device_type} size={12} color={cfg.color} />
                    </span>
                    <span style={{ color: cfg.color, fontSize: 11, fontWeight: 600 }}>{cfg.label}</span>
                  </div>
                </td>
                <td style={{ padding: '10px', color: '#0f172a', fontWeight: 600 }}>{displayName}</td>
                <td style={{ padding: '10px', fontFamily: 'monospace', color: '#2563eb', fontWeight: 600 }}>{item.ip || '-'}</td>
                <td style={{ padding: '10px', fontFamily: 'monospace', fontSize: 11, color: '#64748b' }}>{item.mac || '-'}</td>
                <td style={{ padding: '10px', color: '#64748b' }}>{item.vendor || '-'}</td>
                <td style={{ padding: '10px', color: '#64748b' }}>{item.interface || '-'}</td>
                <td style={{ padding: '10px', fontSize: 11, fontWeight: 600, color: visualState === 'online' ? '#22c55e' : '#ef4444' }}>
                  {visualState === 'online' ? 'Online' : 'Offline'}
                </td>
                <td style={{ padding: '10px' }}>
                  <div style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      onClick={() => openProxyTarget(device.id, device.name, item.ip, displayName)}
                      disabled={!item.ip}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 4,
                        padding: '4px 8px',
                        borderRadius: 8,
                        fontSize: 11,
                        fontWeight: 700,
                        background: cfg.bg,
                        border: `1px solid ${cfg.color}40`,
                        color: cfg.color,
                        cursor: item.ip ? 'pointer' : 'not-allowed',
                        opacity: item.ip ? 1 : 0.5,
                      }}
                    >
                      <ExternalLink size={12} />
                      Abrir
                    </button>
                    <button
                      type="button"
                      onClick={() => openDirectTargetResolved(device.id, item.ip)}
                      disabled={!item.ip}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 4,
                        padding: '4px 8px',
                        borderRadius: 8,
                        fontSize: 11,
                        fontWeight: 700,
                        border: '1px solid #cbd5e1',
                        background: '#fff',
                        color: '#475569',
                        cursor: item.ip ? 'pointer' : 'not-allowed',
                        opacity: item.ip ? 1 : 0.5,
                      }}
                    >
                      Direto
                    </button>
                    {supportsRemoteDesktop(item) && (
                      <>
                        <button
                          type="button"
                          onClick={() => onRemoteDesktop(item)}
                          disabled={!item.ip}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 4,
                            padding: '4px 8px',
                            borderRadius: 8,
                            fontSize: 11,
                            fontWeight: 700,
                            border: '1px solid rgba(37,99,235,0.25)',
                            background: Number(item.has_remote_desktop) ? 'rgba(14,165,233,0.12)' : 'rgba(37,99,235,0.08)',
                            color: '#2563eb',
                            cursor: item.ip ? 'pointer' : 'not-allowed',
                            opacity: item.ip ? 1 : 0.5,
                          }}
                        >
                          {Number(item.has_remote_desktop) ? 'Acessar PC' : 'Configurar RDP'}
                        </button>
                        {Number(item.has_remote_desktop) && (
                          <button
                            type="button"
                            onClick={() => onConfigureRemoteDesktop(item)}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 4,
                              padding: '4px 8px',
                              borderRadius: 8,
                              fontSize: 11,
                              fontWeight: 700,
                              border: '1px solid rgba(14,165,233,0.28)',
                              background: 'rgba(14,165,233,0.08)',
                              color: '#0284c7',
                              cursor: 'pointer',
                            }}
                          >
                            Reconfigurar RDP
                          </button>
                        )}
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => onSelect(item)}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 4,
                        padding: '4px 8px',
                        borderRadius: 8,
                        fontSize: 11,
                        fontWeight: 700,
                        border: '1px solid #dbe4ee',
                        background: '#f8fafc',
                        color: '#475569',
                        cursor: 'pointer',
                      }}
                    >
                      <Edit2 size={12} />
                      Editar
                    </button>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export default function NetworkMap({ device, mappedOnly = false }) {
  const [netDevices, setNetDevices] = useState([]);
  const [loading, setLoading] = useState(true);
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState(null);
  const [view, setView] = useState(mappedOnly ? 'list' : 'map');
  const [remoteDesktopTarget, setRemoteDesktopTarget] = useState(null);

  useEffect(() => {
    networkAPI.list(device.id)
      .then(r => setNetDevices(r.data || []))
      .catch(() => setNetDevices([]))
      .finally(() => setLoading(false));
  }, [device.id]);

  useEffect(() => {
    if (device.status !== 'online') return undefined;
    const timer = setInterval(() => {
      networkAPI.list(device.id).then(r => setNetDevices(r.data || [])).catch(() => {});
    }, mappedOnly ? 3000 : 15000);
    return () => clearInterval(timer);
  }, [device.id, device.status, mappedOnly]);

  useEffect(() => {
    if (device.status === 'online') ensureProxySession().catch(() => {});
  }, [device.id, device.status]);

  async function handleScan() {
    setScanning(true);
    setError('');
    setSelected(null);
    try {
      await networkAPI.scan(device.id);
      const res = await networkAPI.list(device.id);
      setNetDevices(res.data || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setScanning(false);
    }
  }

  function handleUpdate(updated) {
    setNetDevices(prev => prev.map(item => (item.id === updated.id ? updated : item)));
    setSelected(updated);
  }

  function markRemoteDesktopProfile(networkDeviceId, enabled = true) {
    setNetDevices(prev => prev.map(item => (
      item.id === networkDeviceId
        ? { ...item, has_remote_desktop: enabled ? 1 : 0 }
        : item
    )));
  }

  async function handleRemoteDesktopAction(item) {
    if (!item?.ip) {
      alert('Esse equipamento ainda nao possui IP atual para acesso remoto.');
      return;
    }
    if (!supportsRemoteDesktop(item)) return;
    if (Number(item.has_remote_desktop)) {
      try {
        await openRemoteDesktopSession(device.id, item.id);
      } catch (err) {
        alert(err.message || 'Falha ao abrir a area de trabalho remota.');
      }
      return;
    }
    setRemoteDesktopTarget(item);
  }

  function handleConfigureRemoteDesktop(item) {
    if (!supportsRemoteDesktop(item)) return;
    setRemoteDesktopTarget(item);
  }

  const visibleDevices = useMemo(
    () => (mappedOnly ? netDevices.filter(item => item.is_tracked) : netDevices),
    [mappedOnly, netDevices]
  );

  useEffect(() => {
    if (selected && !visibleDevices.some(item => item.id === selected.id)) {
      setSelected(null);
    }
  }, [selected, visibleDevices]);

  const counts = useMemo(() => DEVICE_TYPES.reduce((acc, type) => {
    const total = visibleDevices.filter(item => item.device_type === type).length;
    if (total) acc[type] = total;
    return acc;
  }, {}), [visibleDevices]);

  if (loading) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: 32, color: 'var(--text-dim)', fontSize: 13, justifyContent: 'center' }}>
        <div className="spinner" style={{ width: 16, height: 16 }} />
        Carregando...
      </div>
    );
  }

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
        <div>
          <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-bright)' }}>Topologia da Rede</div>
          <div style={{ fontSize: 11, color: 'var(--text-ghost)', marginTop: 2 }}>
            {mappedOnly
              ? (visibleDevices.length > 0
                  ? `${visibleDevices.length} equipamentos mapeados por MAC`
                  : 'Nenhum equipamento mapeado por MAC ainda')
              : (visibleDevices.length > 0
                  ? `${visibleDevices.length} dispositivos - ARP / DHCP / LLDP`
                  : 'Clique em Escanear para descobrir dispositivos')}
          </div>
        </div>
        <div style={{ display: 'flex', gap: 6 }}>
          <div style={{ display: 'flex', background: 'var(--bg-deep)', borderRadius: 7, border: '1px solid var(--border)', overflow: 'hidden' }}>
            {[['map', <GitFork key="map-icon" size={12} />], ['list', <List key="list-icon" size={12} />]].map(([mode, icon]) => (
              <button
                key={mode}
                onClick={() => setView(mode)}
                style={{
                  padding: '5px 10px',
                  border: 'none',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 4,
                  background: view === mode ? 'rgba(0,212,255,0.12)' : 'none',
                  color: view === mode ? 'var(--cyan)' : 'var(--text-ghost)',
                  fontSize: 11,
                }}
              >
                {icon}
                {mode === 'map' ? 'Mapa' : 'Lista'}
              </button>
            ))}
          </div>
          {!mappedOnly && (
            <button className="btn btn-primary btn-sm" onClick={handleScan} disabled={scanning || device.status !== 'online'}>
              {scanning ? <><Loader size={12} style={{ animation: 'spin 1s linear infinite' }} /> Escaneando...</> : <><RefreshCw size={12} /> Escanear</>}
            </button>
          )}
        </div>
      </div>

      {device.status !== 'online' && (
        <div className="alert alert-warning" style={{ marginBottom: 12 }}>
          MikroTik offline - conecte na VPN para escanear.
        </div>
      )}

      {error && (
        <div style={{ padding: '8px 12px', borderRadius: 8, marginBottom: 12, fontSize: 12, background: 'rgba(255,59,59,0.08)', border: '1px solid var(--red)', color: 'var(--red)' }}>
          {error}
        </div>
      )}

      {Object.keys(counts).length > 0 && (
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 14 }}>
          {Object.entries(counts).map(([type, total]) => {
            const cfg = TYPE_CFG[type] || TYPE_CFG.unknown;
            return (
              <div key={type} style={{ display: 'flex', alignItems: 'center', gap: 7, padding: '5px 11px', background: cfg.bg, border: `1px solid ${cfg.color}30`, borderRadius: 999, fontSize: 11 }}>
                <span style={{ width: 18, height: 18, borderRadius: 999, background: 'rgba(255,255,255,0.06)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
                  <DeviceGlyph type={type} size={12} color={cfg.color} />
                </span>
                <span style={{ color: cfg.color, fontWeight: 600 }}>{total}</span>
                <span style={{ color: '#64748b' }}>{cfg.label}</span>
              </div>
            );
          })}
        </div>
      )}

      {visibleDevices.length === 0 && !scanning ? (
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '60px 0', color: 'var(--text-ghost)' }}>
          <div style={{ fontSize: 42, marginBottom: 16, color: 'var(--cyan)' }}>SCAN</div>
          <div style={{ fontSize: 14, color: 'var(--text-dim)', marginBottom: 6 }}>
            {mappedOnly ? 'Nenhum equipamento mapeado' : 'Rede ainda nao escaneada'}
          </div>
          <div style={{ fontSize: 12, textAlign: 'center', maxWidth: 320, lineHeight: 1.6 }}>
            {mappedOnly
              ? 'Mapeie dispositivos pelo MAC na aba Rede para que eles aparecam aqui com acesso rapido.'
              : 'O scan consulta ARP, DHCP e vizinhos LLDP para descobrir MAC address, IP atual e hostname.'}
          </div>
        </div>
      ) : mappedOnly && view === 'map' ? (
        <div style={{ position: 'relative', background: 'linear-gradient(180deg, #f3f6fb 0%, #eaf0f6 100%)', borderRadius: 20, border: '1px solid #dbe4ee', overflow: 'hidden', boxShadow: '0 12px 30px rgba(15,23,42,0.05)' }}>
          <svg style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', opacity: 0.08 }}>
            <defs>
              <pattern id="grid-mapped" width="32" height="32" patternUnits="userSpaceOnUse">
                <path d="M 32 0 L 0 0 0 32" fill="none" stroke="#bfdbfe" strokeWidth="0.7" />
              </pattern>
            </defs>
            <rect width="100%" height="100%" fill="url(#grid-mapped)" />
          </svg>

          <TopologyMap
            mikrotik={device}
            devices={visibleDevices}
            selectedId={null}
            onSelect={() => {}}
            onNodeClick={(item) => {
              if (item.ip) openProxyTarget(device.id, device.name, item.ip, getDeviceDisplayName(item) || item.device_type);
            }}
            realtime
          />

          <div style={{ position: 'absolute', bottom: 12, left: '50%', transform: 'translateX(-50%)', fontSize: 10, color: '#64748b', fontFamily: 'monospace', whiteSpace: 'nowrap' }}>
            clique no equipamento para abrir a pagina do dispositivo
          </div>
        </div>
      ) : mappedOnly && view === 'list' ? (
        <MappedEquipmentCards
          device={device}
          devices={visibleDevices}
          onSelect={setSelected}
          onRemoteDesktop={handleRemoteDesktopAction}
          onConfigureRemoteDesktop={handleConfigureRemoteDesktop}
        />
      ) : view === 'map' ? (
        <div style={{ position: 'relative', background: 'linear-gradient(180deg, #f8fbff 0%, #eef4f8 100%)', borderRadius: 18, border: '1px solid #dbe4ee', overflow: 'hidden', boxShadow: '0 10px 26px rgba(15,23,42,0.04)' }}>
          <svg style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', opacity: 0.05 }}>
            <defs>
              <pattern id="grid" width="30" height="30" patternUnits="userSpaceOnUse">
                <path d="M 30 0 L 0 0 0 30" fill="none" stroke="#c7d2e3" strokeWidth="0.55" />
              </pattern>
            </defs>
            <rect width="100%" height="100%" fill="url(#grid)" />
          </svg>

          <TopologyMap mikrotik={device} devices={visibleDevices} selectedId={selected?.id} onSelect={setSelected} />

          {selected && (
            <DevicePanel
              device={selected}
              mikrotikId={device.id}
              mikrotikName={device.name}
              mikrotikVpnIp={device.vpn_ip}
              onClose={() => setSelected(null)}
              onUpdate={handleUpdate}
            />
          )}

          {visibleDevices.length > 0 && !selected && (
            <div style={{ position: 'absolute', bottom: 12, left: '50%', transform: 'translateX(-50%)', fontSize: 10, color: '#94a3b8', fontFamily: 'monospace', whiteSpace: 'nowrap' }}>
              {mappedOnly ? 'clique em um equipamento mapeado para abrir ou editar' : 'clique em um dispositivo para mapear pelo MAC'}
            </div>
          )}
        </div>
      ) : (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
            <thead>
              <tr style={{ borderBottom: '1px solid var(--border)' }}>
                {['Tipo', 'IP', 'Nome', 'MAC', 'Fabricante', 'Interface', 'Rastreio', 'Ultimo scan', 'Acao'].map(header => (
                  <th key={header} style={{ padding: '7px 10px', textAlign: 'left', color: 'var(--text-ghost)', fontSize: 10, textTransform: 'uppercase', letterSpacing: '1px', whiteSpace: 'nowrap' }}>
                    {header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {visibleDevices.map(item => {
                const baseCfg = TYPE_CFG[item.device_type] || TYPE_CFG.unknown;
                const visualState = getVisualState(item);
                const cfg = visualState === 'offline'
                  ? { ...baseCfg, color: '#ef4444', bg: 'rgba(239,68,68,0.10)' }
                  : visualState === 'online'
                    ? { ...baseCfg, color: '#22c55e', bg: 'rgba(34,197,94,0.10)' }
                    : baseCfg;
                return (
                  <tr
                    key={item.id}
                    style={{ borderBottom: '1px solid rgba(255,255,255,0.04)', cursor: 'pointer', transition: 'background 0.1s' }}
                    onClick={() => {
                      setSelected(item.id === selected?.id ? null : item);
                      setView('map');
                    }}
                    onMouseEnter={e => { e.currentTarget.style.background = 'rgba(255,255,255,0.03)'; }}
                    onMouseLeave={e => { e.currentTarget.style.background = 'none'; }}
                  >
                    <td style={{ padding: '9px 10px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 20, height: 20, borderRadius: 999, background: cfg.bg, border: `1px solid ${cfg.color}24` }}>
                          <DeviceGlyph type={item.device_type} size={12} color={cfg.color} />
                        </span>
                        <span style={{ color: cfg.color, fontSize: 11 }}>{cfg.label}</span>
                      </div>
                    </td>
                    <td style={{ padding: '9px 10px', fontFamily: 'monospace', color: 'var(--cyan)', fontWeight: 600 }}>{item.ip || '-'}</td>
                    <td style={{ padding: '9px 10px', color: 'var(--text-bright)' }}>{getDeviceDisplayName(item) || <span style={{ color: 'var(--text-ghost)' }}>-</span>}</td>
                    <td style={{ padding: '9px 10px', fontFamily: 'monospace', fontSize: 10, color: 'var(--text-dim)' }}>{item.mac || '-'}</td>
                    <td style={{ padding: '9px 10px', color: 'var(--text-dim)' }}>{item.vendor || '-'}</td>
                    <td style={{ padding: '9px 10px', color: 'var(--text-ghost)', fontSize: 11 }}>{item.interface || '-'}</td>
                    <td style={{ padding: '9px 10px', fontSize: 11, color: visualState === 'online' ? '#22c55e' : visualState === 'offline' ? '#ef4444' : 'var(--text-ghost)' }}>
                      {item.is_tracked ? (visualState === 'online' ? 'Online' : visualState === 'offline' ? 'Offline' : 'Mapeado') : 'Dinamico'}
                    </td>
                    <td style={{ padding: '9px 10px', fontSize: 10, color: 'var(--text-ghost)', whiteSpace: 'nowrap' }}>
                      {item.last_seen ? new Date(item.last_seen).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '-'}
                    </td>
                    <td style={{ padding: '9px 10px' }} onClick={e => e.stopPropagation()}>
                      {item.ip ? (
                        <div style={{ display: 'inline-flex', gap: 6 }}>
                          <button
                            type="button"
                            onClick={() => openProxyTarget(device.id, device.name, item.ip, getDeviceDisplayName(item) || item.device_type)}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 4,
                              padding: '4px 8px',
                              borderRadius: 6,
                              fontSize: 10,
                              fontWeight: 600,
                              background: `${cfg.color}18`,
                              border: `1px solid ${cfg.color}40`,
                              color: cfg.color,
                              cursor: 'pointer',
                            }}
                            >
                              <ExternalLink size={10} />
                              Abrir
                            </button>
                            <button
                              type="button"
                              onClick={() => openDirectTargetResolved(device.id, item.ip)}
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                              gap: 4,
                              padding: '4px 8px',
                              borderRadius: 6,
                              fontSize: 10,
                              fontWeight: 600,
                              background: 'rgba(255,255,255,0.04)',
                              border: `1px solid ${cfg.color}30`,
                              color: 'var(--text-dim)',
                              cursor: 'pointer',
                              }}
                            >
                              Direto
                            </button>
                            {supportsRemoteDesktop(item) && (
                              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                                <button
                                  type="button"
                                  onClick={() => handleRemoteDesktopAction(item)}
                                  style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: 4,
                                    padding: '4px 8px',
                                    borderRadius: 6,
                                    fontSize: 10,
                                    fontWeight: 700,
                                    background: Number(item.has_remote_desktop) ? 'rgba(14,165,233,0.14)' : 'rgba(37,99,235,0.08)',
                                    border: '1px solid rgba(37,99,235,0.24)',
                                    color: '#2563eb',
                                    cursor: 'pointer',
                                  }}
                                >
                                  <Monitor size={10} />
                                  {Number(item.has_remote_desktop) ? 'Acessar PC' : 'Configurar RDP'}
                                </button>
                                {Number(item.has_remote_desktop) && (
                                  <button
                                    type="button"
                                    onClick={() => handleConfigureRemoteDesktop(item)}
                                    style={{
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      gap: 4,
                                      padding: '4px 8px',
                                      borderRadius: 6,
                                      fontSize: 10,
                                      fontWeight: 700,
                                      background: 'rgba(14,165,233,0.08)',
                                      border: '1px solid rgba(14,165,233,0.28)',
                                      color: '#0284c7',
                                      cursor: 'pointer',
                                    }}
                                  >
                                    Reconfigurar RDP
                                  </button>
                                )}
                              </div>
                            )}
                        </div>
                      ) : (
                        <span style={{ color: 'var(--text-ghost)', fontSize: 10 }}>-</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {remoteDesktopTarget && (
        <RemoteDesktopModal
          mikrotik={device}
          target={remoteDesktopTarget}
          onClose={() => setRemoteDesktopTarget(null)}
          onProfileSaved={markRemoteDesktopProfile}
        />
      )}
    </div>
  );
}
