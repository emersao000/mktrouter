import { useEffect, useState } from 'react';
import { authAPI } from '../api';

export default function DeviceProxy({ deviceName, alias, restPath = '/' }) {
  const [ready, setReady] = useState(false);
  const safeRest = restPath && restPath.startsWith('/') ? restPath : `/${restPath || ''}`;
  const src = `/proxy/${encodeURIComponent(deviceName)}/${encodeURIComponent(alias)}${safeRest}`;

  useEffect(() => {
    document.title = `${deviceName} • ${alias}`;
  }, [deviceName, alias]);

  useEffect(() => {
    let active = true;
    setReady(false);
    authAPI.proxySession()
      .then(() => { if (active) setReady(true); })
      .catch(() => { if (active) setReady(false); });
    return () => { active = false; };
  }, [deviceName, alias, safeRest]);

  return (
    <div style={{ height: '100vh', display: 'flex', flexDirection: 'column', background: '#0b0f14' }}>
      <div style={{
        display: 'flex', alignItems: 'center', gap: 12,
        padding: '10px 14px', background: '#0f1620', borderBottom: '1px solid rgba(255,255,255,0.08)'
      }}>
        <button
          onClick={() => (window.location.href = '/')}
          style={{
            background: 'rgba(255,255,255,0.08)', color: '#fff', border: '1px solid rgba(255,255,255,0.12)',
            padding: '8px 10px', borderRadius: 10, cursor: 'pointer'
          }}
        >
          ← Voltar
        </button>
        <div style={{ color: '#fff', fontWeight: 600 }}>
          {deviceName} <span style={{ opacity: 0.7 }}>/ {alias}</span>
        </div>
        <div style={{ marginLeft: 'auto', color: 'rgba(255,255,255,0.65)', fontSize: 12 }}>
          via VPN/VPS
        </div>
      </div>

      {ready ? (
        <iframe
          title={`${deviceName}-${alias}`}
          src={src}
          style={{ flex: 1, width: '100%', border: 0, background: '#fff' }}
        />
      ) : (
        <div style={{ flex: 1, display: 'grid', placeItems: 'center', color: '#fff' }}>
          Preparando sessão segura...
        </div>
      )}
    </div>
  );
}
