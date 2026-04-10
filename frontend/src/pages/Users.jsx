// src/pages/Users.jsx
import { useState, useEffect, useCallback } from 'react';
import { Users as UsersIcon, Plus, Trash2, Edit, Shield, Eye, RefreshCw } from 'lucide-react';
import { authAPI } from '../api';
import { useAuth } from '../contexts/AuthContext';

const ROLE_LABELS = { admin: 'Admin', viewer: 'Visualizador', superadmin: 'Super Admin' };
const ROLE_COLORS = { admin: 'var(--cyan)', viewer: 'var(--text-dim)', superadmin: 'var(--orange)' };

export default function Users() {
  const { user: me }  = useAuth();
  const [users,       setUsers]       = useState([]);
  const [loading,     setLoading]     = useState(true);
  const [showModal,   setShowModal]   = useState(false);
  const [editingUser, setEditingUser] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    try { const r = await authAPI.users.list(); setUsers(r.data || []); }
    catch { setUsers([]); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { load(); }, [load]);

  const handleDelete = async (u) => {
    if (!confirm(`Remover "${u.name}"?`)) return;
    await authAPI.users.remove(u.id);
    setUsers(prev => prev.filter(x => x.id !== u.id));
  };

  if (loading) return <div className="loading-overlay"><div className="spinner"/> Carregando...</div>;

  return (
    <div className="fade-in">
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 20 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <UsersIcon size={18} style={{ color: 'var(--cyan)' }}/>
          <span style={{ fontSize: 16, fontWeight: 600, color: 'var(--text-bright)' }}>Usuários</span>
          <span style={{ fontSize: 12, color: 'var(--text-ghost)' }}>({users.length})</span>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="btn btn-ghost btn-sm" onClick={load}><RefreshCw size={12}/></button>
          {me?.role !== 'viewer' && (
            <button className="btn btn-primary" onClick={() => { setEditingUser(null); setShowModal(true); }}>
              <Plus size={14}/> Novo Usuário
            </button>
          )}
        </div>
      </div>

      <div className="card">
        <div className="table-wrapper">
          <table>
            <thead>
              <tr>
                <th>Nome</th><th>E-mail</th><th>Função</th><th>Status</th>
                <th>Criado em</th><th style={{ textAlign: 'right' }}>Ações</th>
              </tr>
            </thead>
            <tbody>
              {users.map(u => (
                <tr key={u.id}>
                  <td>
                    <div style={{ fontWeight: 600, color: 'var(--text-bright)' }}>{u.name}</div>
                    {u.id === me?.id && <div style={{ fontSize: 10, color: 'var(--cyan)' }}>você</div>}
                  </td>
                  <td style={{ fontSize: 12, color: 'var(--text-dim)' }}>{u.email}</td>
                  <td>
                    <span style={{
                      padding: '2px 8px', borderRadius: 4, fontSize: 11, fontWeight: 600,
                      background: 'rgba(0,0,0,0.3)', color: ROLE_COLORS[u.role] || 'var(--text-dim)',
                    }}>
                      {ROLE_LABELS[u.role] || u.role}
                    </span>
                  </td>
                  <td>
                    <div className={`status-badge ${u.active ? 'online' : 'offline'}`}>
                      <div className={`status-dot ${u.active ? 'online' : 'offline'}`}/>
                      {u.active ? 'Ativo' : 'Inativo'}
                    </div>
                  </td>
                  <td style={{ fontSize: 11, color: 'var(--text-ghost)' }}>
                    {new Date(u.created_at).toLocaleDateString('pt-BR')}
                  </td>
                  <td>
                    <div style={{ display: 'flex', gap: 4, justifyContent: 'flex-end' }}>
                      {me?.role !== 'viewer' && u.id !== me?.id && (
                        <>
                          <button className="btn btn-ghost btn-sm btn-icon" title="Editar"
                            onClick={() => { setEditingUser(u); setShowModal(true); }}>
                            <Edit size={12}/>
                          </button>
                          <button className="btn btn-danger btn-sm btn-icon" title="Remover"
                            onClick={() => handleDelete(u)}>
                            <Trash2 size={12}/>
                          </button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {showModal && (
        <UserModal
          user={editingUser}
          myRole={me?.role}
          onClose={() => setShowModal(false)}
          onSaved={() => { setShowModal(false); load(); }}
        />
      )}
    </div>
  );
}

function UserModal({ user, myRole, onClose, onSaved }) {
  const [form,    setForm]    = useState({
    name:     user?.name     || '',
    email:    user?.email    || '',
    role:     user?.role     || 'viewer',
    password: '',
    active:   user?.active   ?? 1,
  });
  const [saving, setSaving]  = useState(false);
  const [error,  setError]   = useState('');
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));

  const handleSave = async () => {
    setSaving(true); setError('');
    try {
      if (user) {
        const payload = { name: form.name, email: form.email, role: form.role, active: form.active };
        if (form.password) payload.password = form.password;
        await authAPI.users.update(user.id, payload);
      } else {
        if (!form.password) { setError('Senha obrigatória'); setSaving(false); return; }
        await authAPI.users.create({ name: form.name, email: form.email, role: form.role, password: form.password });
      }
      onSaved();
    } catch (err) { setError(err.message); }
    finally { setSaving(false); }
  };

  const roles = myRole === 'superadmin'
    ? [['viewer','Visualizador'],['admin','Admin'],['superadmin','Super Admin']]
    : [['viewer','Visualizador'],['admin','Admin']];

  return (
    <div className="overlay">
      <div className="modal" style={{ maxWidth: 420 }}>
        <div className="modal-header">
          <div className="modal-title">{user ? `Editar - ${user.name}` : 'Novo Usuário'}</div>
          <button className="btn btn-ghost btn-sm btn-icon" onClick={onClose}>x</button>
        </div>
        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="form-group">
            <label className="form-label">Nome *</label>
            <input className="form-input" value={form.name} onChange={e => set('name', e.target.value)} autoFocus/>
          </div>
          <div className="form-group">
            <label className="form-label">E-mail *</label>
            <input className="form-input" type="email" value={form.email} onChange={e => set('email', e.target.value)}/>
          </div>
          <div className="form-row">
            <div className="form-group">
              <label className="form-label">Função</label>
              <select className="form-input" value={form.role} onChange={e => set('role', e.target.value)}
                style={{ appearance: 'auto' }}>
                {roles.map(([val, label]) => <option key={val} value={val}>{label}</option>)}
              </select>
            </div>
            {user && (
              <div className="form-group">
                <label className="form-label">Status</label>
                <select className="form-input" value={form.active} onChange={e => set('active', parseInt(e.target.value))}
                  style={{ appearance: 'auto' }}>
                  <option value={1}>Ativo</option>
                  <option value={0}>Inativo</option>
                </select>
              </div>
            )}
          </div>
          <div className="form-group">
            <label className="form-label">{user ? 'Nova senha (deixe vazio para manter)' : 'Senha *'}</label>
            <input className="form-input" type="password" value={form.password} onChange={e => set('password', e.target.value)}
              placeholder={user ? 'Deixe vazio para manter' : 'Minimo 6 caracteres'}/>
          </div>
          {error && <div style={{ padding: '8px 12px', borderRadius: 8, fontSize: 12, background: 'rgba(255,59,59,0.08)', border: '1px solid var(--red)', color: 'var(--red)' }}>x {error}</div>}
        </div>
        <div className="modal-footer">
          <button className="btn btn-ghost" onClick={onClose}>Cancelar</button>
          <button className="btn btn-primary" onClick={handleSave} disabled={saving}>
            {saving ? <><div className="spinner" style={{ width: 14, height: 14 }}/> Salvando...</> : 'Salvar'}
          </button>
        </div>
      </div>
    </div>
  );
}

