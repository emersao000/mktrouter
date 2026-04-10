import { useState } from 'react';
import { authAPI } from '../api';
import { useAuth } from '../contexts/AuthContext';
import { Server, Building2, User, Mail, Lock, CheckCircle2, AlertCircle } from 'lucide-react';

export default function Register({ onBack }) {
  const { login } = useAuth();
  const [step, setStep] = useState(0);
  const [form, setForm] = useState({
    tenantName: '',
    tenantCnpj: '',
    tenantEmail: '',
    userName: '',
    email: '',
    password: '',
    confirm: '',
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));

  const handleSubmit = async (e) => {
    e.preventDefault();

    if (step === 0) {
      if (!form.tenantName) {
        setError('Nome da empresa obrigatorio');
        return;
      }
      setError('');
      setStep(1);
      return;
    }

    if (form.password !== form.confirm) {
      setError('Senhas nao coincidem');
      return;
    }

    if (form.password.length < 8) {
      setError('Senha minimo 8 caracteres');
      return;
    }

    setLoading(true);
    setError('');
    try {
      await authAPI.register({
        tenantName: form.tenantName,
        tenantCnpj: form.tenantCnpj,
        tenantEmail: form.tenantEmail,
        userName: form.userName,
        email: form.email,
        password: form.password,
      });
      await login(form.email, form.password);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-shell">
      <div className="auth-layout auth-layout-register">
        <section className="auth-panel auth-panel-hero">
          <div className="auth-brand">
            <div className="auth-brand-mark">
              <Server size={28} style={{ color: '#0a0f1e' }} />
            </div>
            <div>
              <div className="auth-brand-title">Criacao de workspace</div>
              <div className="auth-brand-subtitle">
                Estruture sua empresa, equipe e operacao em um ambiente unico.
              </div>
            </div>
          </div>

          <div className="auth-hero-copy">
            <div className="auth-hero-kicker">Provisionamento guiado</div>
            <h1 className="auth-hero-title">
              Cadastre a empresa e o administrador inicial em um fluxo simples.
            </h1>
            <p className="auth-hero-text">
              O cadastro prepara a base da sua operacao para adicionar MikroTiks, usuarios e acessos de forma organizada.
            </p>
          </div>

          <div className="auth-stepper">
            {['Empresa', 'Administrador'].map((label, i) => (
              <div key={label} className="auth-step-item">
                <div className={`auth-step-circle ${i < step ? 'done' : i === step ? 'active' : ''}`}>
                  {i < step ? <CheckCircle2 size={13} /> : i + 1}
                </div>
                <div className={`auth-step-label ${i === step ? 'active' : ''}`}>{label}</div>
              </div>
            ))}
          </div>
        </section>

        <section className="auth-panel auth-panel-form">
          <div className="auth-form-header">
            <div className="auth-form-eyebrow">Novo cadastro</div>
            <h2 className="auth-form-title">Criar conta</h2>
            <p className="auth-form-subtitle">
              {step === 0 ? 'Preencha os dados da empresa.' : 'Agora configure o usuario administrador.'}
            </p>
          </div>

          <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {step === 0 && (
              <>
                <div className="form-group">
                  <label className="form-label">
                    <Building2 size={10} style={{ marginRight: 4 }} />
                    Nome da Empresa *
                  </label>
                  <input
                    className="form-input"
                    value={form.tenantName}
                    autoFocus
                    onChange={(e) => set('tenantName', e.target.value)}
                    placeholder="Academia XYZ"
                  />
                </div>

                <div className="form-row">
                  <div className="form-group">
                    <label className="form-label">CNPJ</label>
                    <input
                      className="form-input"
                      value={form.tenantCnpj}
                      onChange={(e) => set('tenantCnpj', e.target.value)}
                      placeholder="00.000.000/0001-00"
                    />
                  </div>
                  <div className="form-group">
                    <label className="form-label">E-mail da Empresa</label>
                    <input
                      className="form-input"
                      type="email"
                      value={form.tenantEmail}
                      onChange={(e) => set('tenantEmail', e.target.value)}
                      placeholder="empresa@email.com"
                    />
                  </div>
                </div>
              </>
            )}

            {step === 1 && (
              <>
                <div className="form-group">
                  <label className="form-label">
                    <User size={10} style={{ marginRight: 4 }} />
                    Seu nome *
                  </label>
                  <input
                    className="form-input"
                    value={form.userName}
                    autoFocus
                    onChange={(e) => set('userName', e.target.value)}
                    placeholder="Nome Sobrenome"
                  />
                </div>

                <div className="form-group">
                  <label className="form-label">
                    <Mail size={10} style={{ marginRight: 4 }} />
                    E-mail *
                  </label>
                  <input
                    className="form-input"
                    type="email"
                    value={form.email}
                    onChange={(e) => set('email', e.target.value)}
                    placeholder="admin@empresa.com"
                  />
                </div>

                <div className="form-row">
                  <div className="form-group">
                    <label className="form-label">
                      <Lock size={10} style={{ marginRight: 4 }} />
                      Senha *
                    </label>
                    <input
                      className="form-input"
                      type="password"
                      value={form.password}
                      onChange={(e) => set('password', e.target.value)}
                      placeholder="Minimo 8 caracteres"
                    />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Confirmar senha *</label>
                    <input
                      className="form-input"
                      type="password"
                      value={form.confirm}
                      onChange={(e) => set('confirm', e.target.value)}
                      placeholder="Repetir senha"
                    />
                  </div>
                </div>
              </>
            )}

            {error && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  padding: '10px 12px',
                  background: 'rgba(255,59,59,0.08)',
                  border: '1px solid rgba(220,38,38,0.18)',
                  borderRadius: 12,
                  color: 'var(--red)',
                  fontSize: 12,
                }}
              >
                <AlertCircle size={13} />
                {error}
              </div>
            )}

            <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
              {step > 0 && (
                <button type="button" className="btn btn-ghost" onClick={() => setStep(0)}>
                  Voltar
                </button>
              )}
              <button
                className="btn btn-primary"
                type="submit"
                disabled={loading}
                style={{ flex: 1, justifyContent: 'center', minHeight: 46 }}
              >
                {loading ? (
                  <>
                    <div className="spinner" style={{ width: 14, height: 14 }} />
                    Criando...
                  </>
                ) : step === 0 ? (
                  'Proximo'
                ) : (
                  'Criar Conta'
                )}
              </button>
            </div>
          </form>

          <div className="auth-footer-link">
            Ja tem conta?{' '}
            <button type="button" className="auth-link-button" onClick={onBack}>
              Entrar
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
