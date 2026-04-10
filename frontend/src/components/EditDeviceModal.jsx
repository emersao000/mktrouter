// src/components/EditDeviceModal.jsx
import { useState } from 'react';
import { X, Save, RefreshCw, Loader } from 'lucide-react';
import { devicesAPI, vpnAPI } from '../api';

export default function EditDeviceModal({ device, onClose, onSaved }) {
  const [form, setForm] = useState({
    name:      device.name      || '',
    unit:      device.unit      || '',
    location:  device.location  || '',
    model:     device.model     || '',
    notes:     device.notes     || '',
    ip:        device.ip        || '',
    vpn_ip:    device.vpn_ip    || '',
    ssh_port:  device.ssh_port  || 22,
    ssh_user:  device.ssh_user  || '',
    ssh_pass:  '',               // não exibe senha atual por segurança
    ovpn_user: device.ovpn_user || '',
    ovpn_pass: '',
  });
  const [saving,        setSaving]        = useState(false);
  const [reprovisioning,setReprovisioning] = useState(false);
  const [reprovMsg,     setReprovMsg]     = useState(null);
  const [error,         setError]         = useState(null);

  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));

  const handleReprovision = async () => {
    setReprovisioning(true);
    setReprovMsg(null);
    try {
      const res = await vpnAPI.provision(device.id);
      const newIp = res.data?.vpnIp;
      setForm(f => ({ ...f, ip: newIp, vpn_ip: newIp }));
      setReprovMsg({ ok: true, text: `IP realocado: ${newIp}` });
    } catch (e) {
      setReprovMsg({ ok: false, text: e.response?.data?.error || e.message });
    } finally {
      setReprovisioning(false);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    try {
      const payload = {
        name:      form.name,
        unit:      form.unit,
        location:  form.location,
        model:     form.model,
        notes:     form.notes,
        ip:        form.vpn_ip || form.ip,
        vpn_ip:    form.vpn_ip || form.ip,
        ssh_port:  parseInt(form.ssh_port) || 22,
        ssh_user:  form.ssh_user,
        ovpn_user: form.ovpn_user,
      };
      // só envia ssh_pass se o usuário digitou algo
      if (form.ssh_pass.trim()) payload.ssh_pass = form.ssh_pass;
      if (form.ovpn_pass.trim()) payload.ovpn_pass = form.ovpn_pass;

      await devicesAPI.update(device.id, payload);
      onSaved();
    } catch (e) {
      setError(e.response?.data?.error || e.message);
    } finally {
      setSaving(false);
    }
  };

  const inp = 'form-input';

  return (
    <div className="overlay">
      <div className="modal modal-md">
        <div className="modal-header">
          <div className="modal-title">Editar — {device.name}</div>
          <button className="btn btn-ghost btn-sm btn-icon" onClick={onClose}><X size={16}/></button>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>

          {/* Identificação */}
          <div>
            <div style={{ fontSize: 10, color: 'var(--text-ghost)', letterSpacing: '1.5px', textTransform: 'uppercase', marginBottom: 10 }}>
              Identificação
            </div>
            <div className="form-row">
              <div className="form-group">
                <label className="form-label">Nome *</label>
                <input className={inp} value={form.name} onChange={e => set('name', e.target.value)}/>
              </div>
              <div className="form-group">
                <label className="form-label">Unidade *</label>
                <input className={inp} value={form.unit} onChange={e => set('unit', e.target.value)}/>
              </div>
            </div>
            <div className="form-row">
              <div className="form-group">
                <label className="form-label">Localização</label>
                <input className={inp} value={form.location} onChange={e => set('location', e.target.value)}/>
              </div>
              <div className="form-group">
                <label className="form-label">Modelo</label>
                <input className={inp} value={form.model} onChange={e => set('model', e.target.value)}/>
              </div>
            </div>
            <div className="form-group">
              <label className="form-label">Observações</label>
              <textarea className="form-textarea" value={form.notes}
                onChange={e => set('notes', e.target.value)} style={{ minHeight: 48 }}/>
            </div>
          </div>

          {/* Rede / VPN */}
          <div>
            <div style={{ fontSize: 10, color: 'var(--text-ghost)', letterSpacing: '1.5px', textTransform: 'uppercase', marginBottom: 10 }}>
              Rede / VPN
            </div>
            <div className="form-row">
              <div className="form-group">
                <label className="form-label">IP VPN</label>
                <input className={inp} value={form.vpn_ip} onChange={e => set('vpn_ip', e.target.value)}
                  placeholder="10.99.0.x"/>
              </div>
              <div className="form-group" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'flex-end' }}>
                <button className="btn btn-ghost btn-sm" onClick={handleReprovision}
                  disabled={reprovisioning} style={{ marginTop: 20 }}>
                  {reprovisioning
                    ? <><Loader size={12} style={{ animation: 'spin 1s linear infinite' }}/> Realocando...</>
                    : <><RefreshCw size={12}/> Re-alocar IP no VPS</>}
                </button>
              </div>
            </div>
            {reprovMsg && (
              <div style={{
                padding: '6px 10px', borderRadius: 6, fontSize: 11, marginTop: 4,
                background: reprovMsg.ok ? 'rgba(0,255,136,0.08)' : 'rgba(255,59,59,0.08)',
                border: `1px solid ${reprovMsg.ok ? 'var(--green)' : 'var(--red)'}`,
                color: reprovMsg.ok ? 'var(--green)' : 'var(--red)',
              }}>
                {reprovMsg.ok ? '✓ ' : '✗ '}{reprovMsg.text}
              </div>
            )}
            <div className="form-row" style={{ marginTop: 8 }}>
              <div className="form-group">
                <label className="form-label">Usuário VPN</label>
                <input className={inp} value={form.ovpn_user} onChange={e => set('ovpn_user', e.target.value)}/>
              </div>
              <div className="form-group">
                <label className="form-label">Senha VPN</label>
                <input className={inp} type="password" value={form.ovpn_pass} onChange={e => set('ovpn_pass', e.target.value)}
                  placeholder="Deixe em branco para manter a atual"/>
              </div>
            </div>
          </div>

          {/* SSH */}
          <div>
            <div style={{ fontSize: 10, color: 'var(--text-ghost)', letterSpacing: '1.5px', textTransform: 'uppercase', marginBottom: 10 }}>
              SSH
            </div>
            <div className="form-row">
              <div className="form-group">
                <label className="form-label">Usuário SSH</label>
                <input className={inp} value={form.ssh_user} onChange={e => set('ssh_user', e.target.value)}/>
              </div>
              <div className="form-group">
                <label className="form-label">Porta SSH</label>
                <input className={inp} type="number" value={form.ssh_port} onChange={e => set('ssh_port', e.target.value)}/>
              </div>
            </div>
            <div className="form-group">
              <label className="form-label">Senha SSH</label>
              <input className={inp} type="password" value={form.ssh_pass}
                onChange={e => set('ssh_pass', e.target.value)}
                placeholder="Deixe em branco para manter a atual"/>
              <div className="form-hint">A senha atual é mantida se o campo estiver vazio</div>
            </div>
          </div>

          {error && (
            <div style={{
              padding: '8px 12px', borderRadius: 6, fontSize: 12,
              background: 'rgba(255,59,59,0.08)', border: '1px solid var(--red)',
              color: 'var(--red)',
            }}>
              ✗ {error}
            </div>
          )}
        </div>

        <div className="modal-footer">
          <button className="btn btn-ghost" onClick={onClose}>Cancelar</button>
          <button className="btn btn-primary" onClick={handleSave} disabled={saving}>
            {saving
              ? <><div className="spinner" style={{ width: 14, height: 14 }}/> Salvando...</>
              : <><Save size={14}/> Salvar</>}
          </button>
        </div>
      </div>
    </div>
  );
}
