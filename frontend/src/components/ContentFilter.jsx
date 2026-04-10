import { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle, Globe, Plus, RefreshCw, Save, Shield, ShieldCheck, ShieldOff, Trash2 } from 'lucide-react';
import { mikrotikAPI } from '../api';

const CATEGORIES = [
  {
    id: 'adult',
    label: 'Conteudo Adulto',
    description: 'Pornografia, conteudo erotico e plataformas adultas.',
    icon: '🔞',
    color: '#dc2626',
    bg: '#fef2f2',
    border: '#fecaca',
    count: 50,
  },
  {
    id: 'gambling',
    label: 'Jogos e Apostas',
    description: 'Cassinos online, apostas esportivas e plataformas bet.',
    icon: '🎰',
    color: '#d97706',
    bg: '#fffbeb',
    border: '#fde68a',
    count: 50,
  },
  {
    id: 'social',
    label: 'Redes Sociais',
    description: 'Instagram, Facebook, TikTok, X, Discord, Telegram e similares.',
    icon: '💬',
    color: '#2563eb',
    bg: '#eff6ff',
    border: '#bfdbfe',
    count: 30,
  },
  {
    id: 'streaming',
    label: 'Streaming de Video e Audio',
    description: 'YouTube, Spotify, Netflix, Twitch, Deezer e outros.',
    icon: '🎬',
    color: '#7c3aed',
    bg: '#f5f3ff',
    border: '#ddd6fe',
    count: 30,
  },
  {
    id: 'games',
    label: 'Jogos Online',
    description: 'Steam, Epic, Roblox, Riot, Free Fire, PlayStation e Xbox.',
    icon: '🎮',
    color: '#059669',
    bg: '#ecfdf5',
    border: '#a7f3d0',
    count: 25,
  },
  {
    id: 'torrent',
    label: 'Torrent e Pirataria',
    description: 'Pirate Bay, 1337x, magnet links e trackers conhecidos.',
    icon: '🏴‍☠️',
    color: '#9333ea',
    bg: '#faf5ff',
    border: '#e9d5ff',
    count: 20,
  },
];

function CategoryCard({ cat, active, onChange, saving }) {
  return (
    <div
      onClick={() => !saving && onChange(!active)}
      style={{
        background: active ? cat.bg : '#fafafa',
        border: `2px solid ${active ? cat.border : '#e2e8f0'}`,
        borderRadius: 14,
        padding: '18px 20px',
        cursor: saving ? 'wait' : 'pointer',
        transition: 'all 0.2s ease',
        position: 'relative',
        userSelect: 'none',
        boxShadow: active ? `0 4px 16px ${cat.color}22` : '0 1px 3px rgba(0,0,0,0.05)',
      }}
    >
      <div
        style={{
          position: 'absolute',
          top: 16,
          right: 16,
          width: 44,
          height: 24,
          borderRadius: 12,
          background: active ? cat.color : '#e2e8f0',
          display: 'flex',
          alignItems: 'center',
          padding: '0 3px',
        }}
      >
        <div
          style={{
            width: 18,
            height: 18,
            borderRadius: '50%',
            background: '#fff',
            transform: active ? 'translateX(20px)' : 'translateX(0)',
            transition: 'transform 0.2s ease',
          }}
        />
      </div>

      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 14, paddingRight: 52 }}>
        <div
          style={{
            width: 46,
            height: 46,
            borderRadius: 12,
            flexShrink: 0,
            background: active ? `${cat.color}22` : '#f1f5f9',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: 22,
          }}
        >
          {cat.icon}
        </div>
        <div>
          <div style={{ fontWeight: 700, fontSize: 14, color: active ? cat.color : '#0f172a', marginBottom: 3 }}>
            {cat.label}
          </div>
          <div style={{ fontSize: 12, color: '#64748b', lineHeight: 1.4 }}>
            {cat.description}
          </div>
          <div style={{ marginTop: 8, fontSize: 11, fontWeight: 600, color: active ? cat.color : '#94a3b8', display: 'flex', alignItems: 'center', gap: 4 }}>
            <Globe size={10} />
            {cat.count}+ dominios na lista
          </div>
        </div>
      </div>
    </div>
  );
}

export default function ContentFilter({ device }) {
  const [categories, setCategories] = useState({
    adult: false,
    gambling: false,
    social: false,
    streaming: false,
    games: false,
    torrent: false,
  });
  const [original, setOriginal] = useState({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [activeTab, setActiveTab] = useState('categories');
  const [customDomains, setCustomDomains] = useState([]);
  const [loadingCustom, setLoadingCustom] = useState(false);
  const [newDomain, setNewDomain] = useState('');
  const [addingDomain, setAddingDomain] = useState(false);
  const [removingDomain, setRemovingDomain] = useState(null);
  const [toast, setToast] = useState(null);

  const isOnline = device.status === 'online';
  const activeCount = Object.values(categories).filter(Boolean).length;
  const hasChanges = JSON.stringify(categories) !== JSON.stringify(original);

  const showToast = (msg, type = 'success') => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 3500);
  };

  const loadStatus = async () => {
    setLoading(true);
    try {
      const res = await mikrotikAPI.contentStatus(device.id);
      setCategories(res.data);
      setOriginal(res.data);
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  };

  const loadCustom = async () => {
    setLoadingCustom(true);
    try {
      const res = await mikrotikAPI.getCustomBlocks(device.id);
      setCustomDomains(res.data || []);
    } catch (_) {
      setCustomDomains([]);
    } finally {
      setLoadingCustom(false);
    }
  };

  useEffect(() => {
    if (!isOnline) return;
    loadStatus();
    loadCustom();
  }, [device.id, isOnline]);

  const handleSave = async () => {
    setSaving(true);
    try {
      await mikrotikAPI.applyCategories(device.id, categories);
      setOriginal({ ...categories });
      const activeNames = CATEGORIES.filter((cat) => categories[cat.id]).map((cat) => cat.label);
      showToast(
        activeCount === 0
          ? 'Todos os filtros desativados'
          : `${activeCount} filtro${activeCount > 1 ? 's' : ''} ativo${activeCount > 1 ? 's' : ''}: ${activeNames.join(', ')}`
      );
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleAddDomain = async () => {
    if (!newDomain.trim()) return;
    setAddingDomain(true);
    try {
      await mikrotikAPI.addCustomBlock(device.id, newDomain.trim());
      showToast(`"${newDomain.trim()}" bloqueado com sucesso`);
      setNewDomain('');
      await loadCustom();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setAddingDomain(false);
    }
  };

  const handleRemoveDomain = async (domain) => {
    setRemovingDomain(domain);
    try {
      await mikrotikAPI.removeCustomBlock(device.id, domain);
      showToast(`"${domain}" desbloqueado`);
      await loadCustom();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setRemovingDomain(null);
    }
  };

  if (!isOnline) {
    return (
      <div className="alert alert-warning">
        <AlertCircle size={16} style={{ flexShrink: 0 }} />
        <div>Dispositivo <strong>offline</strong>. Conecte via VPN para gerenciar os filtros.</div>
      </div>
    );
  }

  return (
    <div className="fade-in">
      {toast && (
        <div
          style={{
            position: 'fixed',
            top: 20,
            right: 20,
            zIndex: 9999,
            background: toast.type === 'error' ? '#fef2f2' : '#f0fdf4',
            border: `1px solid ${toast.type === 'error' ? '#fecaca' : '#bbf7d0'}`,
            color: toast.type === 'error' ? '#b91c1c' : '#15803d',
            padding: '12px 18px',
            borderRadius: 12,
            boxShadow: '0 8px 24px rgba(0,0,0,0.12)',
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            fontSize: 13,
            fontWeight: 500,
            maxWidth: 420,
          }}
        >
          {toast.type === 'error' ? <AlertCircle size={16} /> : <CheckCircle size={16} />}
          {toast.msg}
        </div>
      )}

      <div style={{ display: 'flex', gap: 4, marginBottom: 24, background: '#f1f5f9', borderRadius: 10, padding: 4 }}>
        {[
          { id: 'categories', label: '🛡 Filtros por Categoria' },
          { id: 'custom', label: `🌐 Sites Manuais${customDomains.length > 0 ? ` (${customDomains.length})` : ''}` },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            style={{
              flex: 1,
              padding: '9px 16px',
              background: activeTab === tab.id ? '#fff' : 'transparent',
              border: 'none',
              borderRadius: 8,
              color: activeTab === tab.id ? '#0f172a' : '#64748b',
              fontWeight: activeTab === tab.id ? 600 : 500,
              fontSize: 13,
              cursor: 'pointer',
              boxShadow: activeTab === tab.id ? '0 1px 4px rgba(0,0,0,0.08)' : 'none',
            }}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {activeTab === 'categories' && (
        <div>
          {loading ? (
            <div className="loading-overlay" style={{ padding: 60 }}>
              <div className="spinner" /> Carregando filtros...
            </div>
          ) : (
            <>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  marginBottom: 20,
                  padding: '14px 18px',
                  background: activeCount > 0 ? '#f0fdf4' : '#fafafa',
                  border: `1px solid ${activeCount > 0 ? '#bbf7d0' : '#e2e8f0'}`,
                  borderRadius: 12,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <div
                    style={{
                      width: 40,
                      height: 40,
                      borderRadius: 10,
                      background: activeCount > 0 ? '#dcfce7' : '#f1f5f9',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    {activeCount > 0 ? <ShieldCheck size={20} style={{ color: '#16a34a' }} /> : <ShieldOff size={20} style={{ color: '#94a3b8' }} />}
                  </div>
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 14, color: activeCount > 0 ? '#15803d' : '#475569' }}>
                      {activeCount > 0 ? `${activeCount} filtro${activeCount > 1 ? 's' : ''} ativo${activeCount > 1 ? 's' : ''}` : 'Nenhum filtro ativo'}
                    </div>
                    <div style={{ fontSize: 12, color: '#64748b', marginTop: 1 }}>
                      Bloqueio granular por categoria. Voce pode marcar varias opcoes ao mesmo tempo.
                    </div>
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button className="btn btn-ghost btn-sm" type="button" onClick={loadStatus}>
                    <RefreshCw size={12} />
                  </button>
                  <button
                    className="btn btn-primary"
                    type="button"
                    onClick={handleSave}
                    disabled={saving || !hasChanges}
                    style={{ minWidth: 120, opacity: hasChanges ? 1 : 0.5 }}
                  >
                    {saving ? <><div className="spinner" style={{ width: 14, height: 14 }} /> Aplicando...</> : <><Save size={14} /> Salvar</>}
                  </button>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                {CATEGORIES.map((cat) => (
                  <CategoryCard
                    key={cat.id}
                    cat={cat}
                    active={categories[cat.id]}
                    saving={saving}
                    onChange={(value) => setCategories((prev) => ({ ...prev, [cat.id]: value }))}
                  />
                ))}
              </div>

              <div
                style={{
                  marginTop: 16,
                  padding: '12px 16px',
                  background: '#f8fafc',
                  border: '1px solid #e2e8f0',
                  borderRadius: 10,
                  fontSize: 12,
                  color: '#64748b',
                  display: 'flex',
                  gap: 10,
                  alignItems: 'flex-start',
                }}
              >
                <Shield size={14} style={{ flexShrink: 0, marginTop: 1, color: '#94a3b8' }} />
                <span>
                  Esses bloqueios funcionam por <strong>DNS estatico no MikroTik</strong> com listas por categoria, redirecionando para o host local do roteador. Sites manuais continuam por cima dessas categorias.
                </span>
              </div>
            </>
          )}
        </div>
      )}

      {activeTab === 'custom' && (
        <div>
          <div className="card" style={{ marginBottom: 16 }}>
            <div className="card-header">
              <div className="card-title"><Plus size={14} /> Bloquear Site Manualmente</div>
            </div>
            <div className="card-body">
              <p style={{ fontSize: 13, color: '#64748b', marginBottom: 16, lineHeight: 1.5 }}>
                Bloqueie qualquer site especifico que nao esteja nas categorias acima.
              </p>
              <div style={{ display: 'flex', gap: 8 }}>
                <input
                  className="form-input"
                  placeholder="Ex: tiktok.com, facebook.com, site-especifico.com.br"
                  value={newDomain}
                  onChange={(e) => setNewDomain(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleAddDomain()}
                  style={{ flex: 1 }}
                />
                <button className="btn btn-primary" type="button" onClick={handleAddDomain} disabled={addingDomain || !newDomain.trim()}>
                  {addingDomain ? <div className="spinner" style={{ width: 14, height: 14 }} /> : <><Plus size={14} /> Bloquear</>}
                </button>
              </div>
            </div>
          </div>

          <div className="card">
            <div className="card-header">
              <div className="card-title">
                <Globe size={14} /> Sites Bloqueados Manualmente
                {customDomains.length > 0 && (
                  <span style={{ marginLeft: 8, background: '#fee2e2', color: '#dc2626', fontSize: 11, padding: '2px 8px', borderRadius: 20, fontWeight: 700 }}>
                    {customDomains.length}
                  </span>
                )}
              </div>
              <button className="btn btn-ghost btn-sm" type="button" onClick={loadCustom}>
                <RefreshCw size={12} />
              </button>
            </div>

            {loadingCustom ? (
              <div className="loading-overlay" style={{ padding: 40 }}>
                <div className="spinner" /> Carregando...
              </div>
            ) : customDomains.length === 0 ? (
              <div className="empty-state" style={{ padding: 50 }}>
                <Globe size={36} />
                <div style={{ fontWeight: 600, color: '#475569' }}>Nenhum site bloqueado manualmente</div>
                <p>Use o campo acima para adicionar sites especificos.</p>
              </div>
            ) : (
              <div>
                {customDomains.map((domain, index) => (
                  <div
                    key={domain}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '12px 20px',
                      borderBottom: index < customDomains.length - 1 ? '1px solid #f1f5f9' : 'none',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <div
                        style={{
                          width: 32,
                          height: 32,
                          borderRadius: 8,
                          background: '#fef2f2',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        <ShieldOff size={14} style={{ color: '#dc2626' }} />
                      </div>
                      <span style={{ fontFamily: 'var(--font-mono)', fontSize: 13.5, color: '#0f172a', fontWeight: 500 }}>
                        {domain}
                      </span>
                    </div>
                    <button
                      className="btn btn-sm"
                      type="button"
                      style={{ color: '#dc2626', background: '#fef2f2', border: '1px solid #fecaca' }}
                      onClick={() => handleRemoveDomain(domain)}
                      disabled={removingDomain === domain}
                    >
                      {removingDomain === domain ? <div className="spinner" style={{ width: 12, height: 12 }} /> : <><Trash2 size={12} /> Desbloquear</>}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
