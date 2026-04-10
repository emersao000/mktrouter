import { useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { Server, Lock, Mail, Eye, EyeOff, AlertCircle } from 'lucide-react';

export default function Login({ onRegister }) {
  const { login } = useAuth();
  const [form, setForm] = useState({ email: '', password: '' });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [showPass, setShowPass] = useState(false);

  const handle = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      await login(form.email, form.password);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-shell">
      <div className="auth-layout">
        <section className="auth-panel auth-panel-hero">
          <div className="auth-brand">
            <div className="auth-brand-mark">
              <Server size={28} style={{ color: '#0a0f1e' }} />
            </div>
            <div>
              <div className="auth-brand-title">MikroTik Manager</div>
              <div className="auth-brand-subtitle">
                Plataforma SaaS de gerenciamento, acesso e operacao remota.
              </div>
            </div>
          </div>

          <div className="auth-hero-copy">
            <div className="auth-hero-kicker">Operacao centralizada</div>
            <h1 className="auth-hero-title">
              Controle suas unidades com um painel mais claro, rapido e profissional.
            </h1>
            <p className="auth-hero-text">
              Monitore MikroTiks, acesse dispositivos internos, aplique configuracoes e acompanhe a operacao em tempo real.
            </p>
          </div>

          <div className="auth-hero-grid">
            <div className="auth-feature-card">
              <div className="auth-feature-title">Gestao por unidade</div>
              <div className="auth-feature-text">
                Organize dispositivos, acessos e scripts em uma estrutura unica de operacao.
              </div>
            </div>
            <div className="auth-feature-card">
              <div className="auth-feature-title">Acesso operacional</div>
              <div className="auth-feature-text">
                Centralize proxy, RDP, SSH e abertura de equipamentos sem trocar de contexto.
              </div>
            </div>
            <div className="auth-feature-card">
              <div className="auth-feature-title">Monitoramento vivo</div>
              <div className="auth-feature-text">
                Veja status, eventos e indicadores em tempo real com foco em resposta rapida.
              </div>
            </div>
          </div>
        </section>

        <section className="auth-panel auth-panel-form">
          <div className="auth-form-header">
            <div className="auth-form-eyebrow">Acesso seguro</div>
            <h2 className="auth-form-title">Entrar na sua conta</h2>
            <p className="auth-form-subtitle">
              Use suas credenciais para acessar a empresa e continuar a operacao.
            </p>
          </div>

          <form onSubmit={handle} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div className="form-group">
              <label className="form-label">
                <Mail size={11} style={{ marginRight: 4 }} />
                E-mail
              </label>
              <input
                className="form-input"
                type="email"
                value={form.email}
                autoFocus
                onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
                placeholder="seu@email.com"
              />
            </div>

            <div className="form-group">
              <label className="form-label">
                <Lock size={11} style={{ marginRight: 4 }} />
                Senha
              </label>
              <div style={{ position: 'relative' }}>
                <input
                  className="form-input"
                  type={showPass ? 'text' : 'password'}
                  value={form.password}
                  onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))}
                  placeholder="••••••••"
                  style={{ paddingRight: 40 }}
                />
                <button
                  type="button"
                  onClick={() => setShowPass((s) => !s)}
                  style={{
                    position: 'absolute',
                    right: 10,
                    top: '50%',
                    transform: 'translateY(-50%)',
                    background: 'none',
                    border: 'none',
                    cursor: 'pointer',
                    color: 'var(--text-muted)',
                  }}
                >
                  {showPass ? <EyeOff size={14} /> : <Eye size={14} />}
                </button>
              </div>
            </div>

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

            <button
              className="btn btn-primary"
              type="submit"
              disabled={loading}
              style={{ width: '100%', justifyContent: 'center', marginTop: 8, minHeight: 46 }}
            >
              {loading ? (
                <>
                  <div className="spinner" style={{ width: 14, height: 14 }} />
                  Entrando...
                </>
              ) : (
                'Entrar'
              )}
            </button>
          </form>

          <div className="auth-footer-link">
            Nao tem conta?{' '}
            <button type="button" className="auth-link-button" onClick={onRegister}>
              Criar empresa
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
