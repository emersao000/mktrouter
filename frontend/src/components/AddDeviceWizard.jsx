import { useState, useEffect } from 'react';
import {
  X, Check, ChevronRight, ChevronLeft, Wifi, Server, Globe,
  CheckCircle2, AlertCircle, RefreshCw, Zap, Lock, User,
  ShieldCheck, ShieldAlert, Info, Loader
} from 'lucide-react';
import { devicesAPI, vpnAPI } from '../api';

const STEPS = [
  { label: 'Dispositivo', Icon: Server, desc: 'Identificacao' },
  { label: 'VPN', Icon: Globe, desc: 'Criar usuario VPN' },
  { label: 'SSH', Icon: CheckCircle2, desc: 'Acesso remoto' },
  { label: 'Confirmar', Icon: Check, desc: 'Salvar' },
];

const genPass = (n = 16) => {
  const c = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  return Array.from({ length: n }, () => c[Math.floor(Math.random() * c.length)]).join('');
};

const slugify = (s = '') =>
  s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '_').replace(/_+/g, '_')
    .replace(/^_|_$/g, '').substring(0, 20);

export default function AddDeviceWizard({ onClose, onSuccess }) {
  const [step, setStep] = useState(0);
  const [form, setForm] = useState({
    name: '',
    unit: '',
    location: '',
    model: '',
    notes: '',
    ssh_port: '22',
    ssh_user: 'mkt-app',
    ssh_pass: genPass(),
    ovpn_user: '',
    ovpn_pass: genPass(),
  });
  const [errors, setErrors] = useState({});
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState(null);
  const [saving, setSaving] = useState(false);
  const [provisioning, setProvisioning] = useState(false);
  const [provResult, setProvResult] = useState(null);
  const [vpnConfig, setVpnConfig] = useState(null);
  const [vpnLoading, setVpnLoading] = useState(false);

  useEffect(() => {
    setVpnLoading(true);
    vpnAPI.config()
      .then(r => setVpnConfig(r.data))
      .catch(() => setVpnConfig(null))
      .finally(() => setVpnLoading(false));
  }, []);

  const set = (k, v) => {
    setForm(f => ({ ...f, [k]: v }));
    setErrors(e => ({ ...e, [k]: '' }));
  };

  const setUnit = (v) => {
    setForm(f => ({ ...f, unit: v, ovpn_user: slugify(v) || f.ovpn_user }));
    setErrors(e => ({ ...e, unit: '' }));
  };

  const validate = () => {
    const e = {};
    if (step === 0) {
      if (!form.name.trim()) e.name = 'Obrigatorio';
      if (!form.unit.trim()) e.unit = 'Obrigatorio';
    }
    if (step === 1) {
      if (!form.ovpn_user.trim()) e.ovpn_user = 'Obrigatorio';
      if (!form.ovpn_pass.trim()) e.ovpn_pass = 'Obrigatorio';
    }
    if (step === 2) {
      if (!form.ssh_user.trim()) e.ssh_user = 'Obrigatorio';
      if (!form.ssh_pass.trim()) e.ssh_pass = 'Obrigatorio';
      const p = parseInt(form.ssh_port, 10);
      if (isNaN(p) || p < 1 || p > 65535) e.ssh_port = 'Porta invalida';
    }
    setErrors(e);
    return !Object.keys(e).length;
  };

  const provisionUser = async () => {
    if (!form.ovpn_user || !form.ovpn_pass) return;
    setProvisioning(true);
    setProvResult(null);
    try {
      const res = await vpnAPI.provisionNew(form.ovpn_user, form.ovpn_pass);
      setProvResult(res.data);
    } catch (e) {
      setProvResult({ error: e.message });
    } finally {
      setProvisioning(false);
    }
  };

  const testSSH = async () => {
    const ip = provResult?.vpnIp;
    if (!ip || !form.ssh_pass) {
      setErrors(prev => ({ ...prev, ssh_pass: 'Obrigatorio' }));
      return;
    }
    setTesting(true);
    setTestResult(null);
    try {
      const tmp = await devicesAPI.create({
        name: `__test_${Date.now()}`,
        unit: '__test__',
        ip,
        ssh_port: parseInt(form.ssh_port, 10) || 22,
        ssh_user: form.ssh_user,
        ssh_pass: form.ssh_pass,
      });
      const res = await devicesAPI.test(tmp.data.id);
      devicesAPI.remove(tmp.data.id).catch(() => {});
      setTestResult({ ok: res.data?.success, uptime: res.data?.uptime, error: res.data?.error });
    } catch (e) {
      setTestResult({ ok: false, error: e.message });
    } finally {
      setTesting(false);
    }
  };

  const handleNext = () => {
    if (!validate()) return;
    setStep(s => s + 1);
  };

  const handleSave = async () => {
    const e = {};
    if (!form.ssh_pass.trim()) e.ssh_pass = 'Obrigatorio';
    if (Object.keys(e).length) {
      setErrors(prev => ({ ...prev, ...e }));
      setStep(2);
      return;
    }

    setSaving(true);
    try {
      const vpnIp = provResult?.vpnIp || '';
      await devicesAPI.create({
        name: form.name,
        unit: form.unit,
        location: form.location,
        ip: vpnIp,
        vpn_ip: vpnIp,
        ssh_port: parseInt(form.ssh_port, 10) || 22,
        ssh_user: form.ssh_user,
        ssh_pass: form.ssh_pass,
        ovpn_user: form.ovpn_user,
        ovpn_pass: form.ovpn_pass,
        model: form.model,
        notes: form.notes,
      });
      onSuccess();
    } catch (e) {
      const message = e?.response?.data?.error || e?.message || 'Erro desconhecido ao salvar dispositivo';
      alert(`Erro ao salvar: ${message}`);
    } finally {
      setSaving(false);
    }
  };

  const inp = (field) => ({
    className: 'form-input',
    style: errors[field] ? { border: '1px solid var(--red)' } : {},
  });

  const provOk = provResult && !provResult.error;
  const vpnIp = provResult?.vpnIp;

  return (
    <div className="overlay">
      <div className="modal modal-md">
        <div className="modal-header">
          <div className="modal-title">
            <Server size={15} style={{ color: 'var(--cyan)', marginRight: 8 }} />
            Adicionar MikroTik
          </div>
          <button className="btn btn-ghost btn-sm btn-icon" onClick={onClose}><X size={16} /></button>
        </div>

        <div style={{ padding: '16px 24px 0' }}>
          <div className="wizard-steps">
            {STEPS.map(({ label, Icon, desc }, i) => (
              <div key={i} className="wizard-step">
                <div className={`step-circle ${i === step ? 'active' : i < step ? 'done' : ''}`}>
                  {i < step ? <Check size={11} /> : <Icon size={11} />}
                </div>
                <div style={{ textAlign: 'center' }}>
                  <div className={`step-label ${i === step ? 'active' : i < step ? 'done' : ''}`}>{label}</div>
                  {i === step && <div style={{ fontSize: 9, color: 'var(--text-ghost)', marginTop: 1 }}>{desc}</div>}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="modal-body">
          {step === 0 && (
            <div className="slide-in">
              <div className="wizard-panel-title">Informacoes do Dispositivo</div>
              <div className="wizard-panel-sub">Identifique o MikroTik desta unidade.</div>
              <div className="form-row">
                <div className="form-group">
                  <label className="form-label">Nome *</label>
                  <input {...inp('name')} value={form.name} onChange={e => set('name', e.target.value)} placeholder="Ex: MikroTik Centro" autoFocus />
                  {errors.name && <div className="form-error">{errors.name}</div>}
                </div>
                <div className="form-group">
                  <label className="form-label">Unidade *</label>
                  <input {...inp('unit')} value={form.unit} onChange={e => setUnit(e.target.value)} placeholder="Ex: Centro" />
                  {errors.unit && <div className="form-error">{errors.unit}</div>}
                </div>
              </div>
              <div className="form-row">
                <div className="form-group">
                  <label className="form-label">Localizacao</label>
                  <input className="form-input" value={form.location} onChange={e => set('location', e.target.value)} placeholder="Ex: Sao Paulo - SP" />
                </div>
                <div className="form-group">
                  <label className="form-label">Modelo</label>
                  <input className="form-input" value={form.model} onChange={e => set('model', e.target.value)} placeholder="Ex: hAP ac2" />
                </div>
              </div>
              <div className="form-group">
                <label className="form-label">Observacoes</label>
                <textarea className="form-textarea" value={form.notes} onChange={e => set('notes', e.target.value)} placeholder="Informacoes adicionais..." style={{ minHeight: 56 }} />
              </div>
            </div>
          )}

          {step === 1 && (
            <div className="slide-in">
              <div className="wizard-panel-title">Configurar Usuario VPN</div>
              <div className="wizard-panel-sub">
                Crie o usuario no servidor OpenVPN. O IP fixo sera alocado automaticamente.
              </div>

              <div style={{
                background: 'var(--bg-deep)', border: '1px solid var(--border)',
                borderRadius: 8, padding: '12px 14px', marginBottom: 16,
              }}>
                <div style={{ fontSize: 9, color: 'var(--text-ghost)', letterSpacing: '1.5px', textTransform: 'uppercase', marginBottom: 8 }}>
                  Servidor OpenVPN - 147.93.70.206:1194
                </div>
                {vpnLoading ? (
                  <div style={{ fontSize: 11, color: 'var(--text-dim)', display: 'flex', alignItems: 'center', gap: 6 }}>
                    <Loader size={11} style={{ animation: 'spin 1s linear infinite' }} /> Conectando ao VPS...
                  </div>
                ) : vpnConfig ? (
                  <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap', fontSize: 11 }}>
                    {[
                      ['Subnet', vpnConfig.subnet],
                      ['Proximo IP', vpnConfig.nextIP || '-'],
                      ['Usuarios', `${(vpnConfig.users || []).length} cadastrados`],
                    ].map(([k, v]) => (
                      <div key={k} style={{ display: 'flex', gap: 5, alignItems: 'center' }}>
                        <span style={{ color: 'var(--text-ghost)' }}>{k}:</span>
                        <span style={{ color: k === 'Proximo IP' ? 'var(--green)' : 'var(--cyan)', fontWeight: 600 }}>{v}</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div style={{ fontSize: 11, color: 'var(--orange)' }}>
                    Nao conectou ao VPS. Verifique VPS_SSH_PASS no .env do backend.
                  </div>
                )}
              </div>

              <div className="form-row">
                <div className="form-group">
                  <label className="form-label"><User size={10} style={{ marginRight: 4 }} />Usuario VPN *</label>
                  <input {...inp('ovpn_user')} value={form.ovpn_user} onChange={e => set('ovpn_user', e.target.value)} placeholder="unit_centro" />
                  {errors.ovpn_user && <div className="form-error">{errors.ovpn_user}</div>}
                </div>
                <div className="form-group">
                  <label className="form-label"><Lock size={10} style={{ marginRight: 4 }} />Senha VPN *</label>
                  <input {...inp('ovpn_pass')} value={form.ovpn_pass} onChange={e => set('ovpn_pass', e.target.value)} />
                  {errors.ovpn_pass && <div className="form-error">{errors.ovpn_pass}</div>}
                </div>
              </div>

              <div style={{ display: 'flex', gap: 8, marginBottom: 14 }}>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => { set('ovpn_pass', genPass()); setProvResult(null); }}>
                  <RefreshCw size={11} /> Nova senha
                </button>
                <button type="button" className="btn btn-primary btn-sm" onClick={provisionUser} disabled={provisioning || !form.ovpn_user || !form.ovpn_pass}>
                  {provisioning ? <><div className="spinner" style={{ width: 12, height: 12 }} /> Criando na VPS...</> : <><Zap size={11} /> Criar Usuario na VPS</>}
                </button>
              </div>

              {provOk && (
                <div style={{
                  background: 'rgba(0,255,136,0.06)', border: '1px solid var(--green)',
                  borderRadius: 8, padding: '12px 14px', marginBottom: 12,
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                    <ShieldCheck size={15} style={{ color: 'var(--green)' }} />
                    <span style={{ color: 'var(--green)', fontWeight: 700, fontSize: 12 }}>
                      {provResult.alreadyExisted ? 'Usuario ja existia - OK' : 'Usuario criado!'}
                    </span>
                  </div>
                  <div style={{ display: 'flex', gap: 20, fontSize: 11 }}>
                    <div><span style={{ color: 'var(--text-dim)' }}>Usuario: </span><span style={{ color: 'var(--cyan)', fontWeight: 600 }}>{form.ovpn_user}</span></div>
                    <div><span style={{ color: 'var(--text-dim)' }}>IP VPN fixo: </span><span style={{ color: 'var(--green)', fontWeight: 700, fontSize: 16 }}>{provResult.vpnIp}</span></div>
                  </div>
                </div>
              )}

              {provResult?.error && (
                <div style={{
                  background: 'rgba(255,59,59,0.06)', border: '1px solid var(--red)',
                  borderRadius: 8, padding: '10px 14px', marginBottom: 12,
                  display: 'flex', alignItems: 'center', gap: 8,
                }}>
                  <ShieldAlert size={14} style={{ color: 'var(--red)' }} />
                  <span style={{ color: 'var(--red)', fontSize: 11 }}>{provResult.error}</span>
                </div>
              )}
            </div>
          )}

          {step === 2 && (
            <div className="slide-in">
              <div className="wizard-panel-title">Usuario de Gerenciamento</div>
              <div className="wizard-panel-sub">
                Defina o usuario e senha que o app vai criar dentro do MikroTik para gerenciamento remoto.
              </div>

              <div style={{
                background: 'rgba(0,255,136,0.05)', border: '1px solid var(--green)',
                borderRadius: 8, padding: '10px 14px', marginBottom: 16,
                display: 'flex', alignItems: 'center', gap: 12,
              }}>
                <ShieldCheck size={16} style={{ color: 'var(--green)', flexShrink: 0 }} />
                <div>
                  <div style={{ fontSize: 10, color: 'var(--text-ghost)', marginBottom: 2 }}>IP VPN de gerencia</div>
                  <div style={{ color: 'var(--green)', fontWeight: 700, fontSize: 18, letterSpacing: 1 }}>
                    {vpnIp || '-'}
                  </div>
                </div>
              </div>

              <div className="form-row">
                <div className="form-group">
                  <label className="form-label">Usuario *</label>
                  <input {...inp('ssh_user')} value={form.ssh_user} onChange={e => set('ssh_user', e.target.value)} placeholder="ex: mkt-app" />
                  {errors.ssh_user && <div className="form-error">{errors.ssh_user}</div>}
                </div>
                <div className="form-group">
                  <label className="form-label">Porta SSH</label>
                  <input {...inp('ssh_port')} type="number" value={form.ssh_port} onChange={e => set('ssh_port', e.target.value)} placeholder="22" />
                  {errors.ssh_port && <div className="form-error">{errors.ssh_port}</div>}
                </div>
              </div>

              <div className="form-group">
                <label className="form-label">Senha SSH</label>
                <input {...inp('ssh_pass')} type="password" value={form.ssh_pass} onChange={e => set('ssh_pass', e.target.value)} placeholder="Senha SSH" />
                {errors.ssh_pass && <div className="form-error">{errors.ssh_pass}</div>}
                <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => set('ssh_pass', genPass())}>
                    <RefreshCw size={11} /> Gerar senha forte
                  </button>
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 8 }}>
                <button type="button" className="btn btn-ghost btn-sm" onClick={testSSH} disabled={testing || !vpnIp}>
                  {testing ? <><div className="spinner" style={{ width: 12, height: 12 }} /> Testando...</> : <><Wifi size={12} /> Testar SSH</>}
                </button>
                {testResult && (
                  <div style={{
                    flex: 1, padding: '6px 10px', borderRadius: 6, fontSize: 11,
                    background: testResult.ok ? 'rgba(0,255,136,0.08)' : 'rgba(255,59,59,0.08)',
                    border: `1px solid ${testResult.ok ? 'var(--green)' : 'var(--red)'}`,
                    color: testResult.ok ? 'var(--green)' : 'var(--red)',
                  }}>
                    {testResult.ok ? `SSH OK - Uptime: ${testResult.uptime || 'N/A'}` : testResult.error}
                  </div>
                )}
              </div>

              <div className="alert alert-info" style={{ marginTop: 14 }}>
                <Info size={13} style={{ flexShrink: 0 }} />
                Recomendo usar senha forte. Para teste, voce pode usar uma senha simples.
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="slide-in">
              <div className="wizard-panel-title">Confirmar e Salvar</div>
              <div className="wizard-panel-sub">Revise os dados antes de salvar.</div>

              <div style={{
                background: 'var(--bg-deep)', border: '1px solid var(--border)',
                borderRadius: 8, padding: 16, marginBottom: 14,
              }}>
                <table style={{ width: '100%' }}>
                  <tbody>
                    {[
                      ['Nome', form.name],
                      ['Unidade', form.unit],
                      ['Localizacao', form.location || '-'],
                      ['Modelo', form.model || '-'],
                      ['IP VPN', vpnIp || '-'],
                      ['SSH', `${form.ssh_user}@${vpnIp || '?'}:${form.ssh_port}`],
                      ['Usuario VPN', form.ovpn_user],
                      ['VPS', provOk ? 'Provisionado' : 'Nao provisionado'],
                    ].map(([k, v]) => (
                      <tr key={k}>
                        <td style={{ padding: '5px 0', color: 'var(--text-dim)', width: '38%', fontSize: 11 }}>{k}</td>
                        <td style={{ padding: '5px 0', fontSize: 12, fontWeight: 500, color: 'var(--text-bright)' }}>{v}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {!provOk && (
                <div className="alert alert-warning">
                  <AlertCircle size={13} style={{ flexShrink: 0 }} />
                  <span>Usuario nao provisionado. Volte para provisionar.</span>
                </div>
              )}

              {provOk && (
                <div className="alert alert-success">
                  <ShieldCheck size={13} style={{ flexShrink: 0 }} />
                  Tudo pronto. Apos salvar, clique em Gerar Script e cole no MikroTik.
                </div>
              )}
            </div>
          )}
        </div>

        <div className="modal-footer">
          {step > 0 && (
            <button className="btn btn-ghost" onClick={() => setStep(s => s - 1)}>
              <ChevronLeft size={14} /> Voltar
            </button>
          )}
          <div style={{ flex: 1 }} />
          <button className="btn btn-ghost" onClick={onClose}>Cancelar</button>
          {step < STEPS.length - 1 ? (
            <button className="btn btn-primary" onClick={handleNext} disabled={step === 1 && !provOk}>
              Proximo <ChevronRight size={14} />
            </button>
          ) : (
            <button className="btn btn-success" onClick={handleSave} disabled={saving}>
              {saving ? <><div className="spinner" style={{ width: 14, height: 14 }} /> Salvando...</> : <><Check size={14} /> Salvar Dispositivo</>}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
