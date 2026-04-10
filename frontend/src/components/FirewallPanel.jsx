// src/components/FirewallPanel.jsx
import { useState, useEffect } from 'react';
import { Shield, Plus, Trash2, RefreshCw, AlertCircle, CheckCircle,
         ToggleLeft, ToggleRight, List } from 'lucide-react';
import { mikrotikAPI } from '../api';

function ActionBadge({ action }) {
  const map = {
    accept:    { bg: '#f0fdf4', color: '#16a34a', label: 'ACEITAR' },
    drop:      { bg: '#fef2f2', color: '#dc2626', label: 'DESCARTAR' },
    reject:    { bg: '#fff7ed', color: '#ea580c', label: 'REJEITAR' },
    'dst-nat': { bg: '#eff6ff', color: '#2563eb', label: 'DST-NAT' },
    'src-nat': { bg: '#f5f3ff', color: '#7c3aed', label: 'SRC-NAT' },
    masquerade:{ bg: '#ecfdf5', color: '#059669', label: 'MASQUERADE' },
    log:       { bg: '#fefce8', color: '#ca8a04', label: 'LOG' },
  };
  const s = map[action] || { bg: '#f8fafc', color: '#64748b', label: (action||'').toUpperCase() };
  return <span style={{ background: s.bg, color: s.color, fontSize: 10, fontWeight: 700, padding: '2px 7px', borderRadius: 4 }}>{s.label}</span>;
}

function ChainBadge({ chain }) {
  const colors = { input:'#2563eb', forward:'#7c3aed', output:'#059669', srcnat:'#ea580c', dstnat:'#dc2626' };
  const c = colors[chain] || '#64748b';
  return <span style={{ background: c+'15', color: c, border:`1px solid ${c}30`, fontSize: 10, fontWeight: 600, padding: '2px 7px', borderRadius: 4 }}>{chain}</span>;
}

function EmptyRow({ cols, text }) {
  return <tr><td colSpan={cols} style={{ padding: '32px', textAlign: 'center', color: '#94a3b8', fontSize: 13 }}>{text}</td></tr>;
}

function AddFilterModal({ onClose, onSave }) {
  const [form, setForm] = useState({ chain: 'forward', action: 'drop', protocol: 'any', srcAddr: '', dstAddr: '', dstPort: '', comment: 'mkt-manager' });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const set = (k,v) => setForm(f=>({...f,[k]:v}));
  const handleSave = async () => { setSaving(true); setError(''); try { await onSave(form); onClose(); } catch(e) { setError(e.message); setSaving(false); } };
  return (
    <div className="overlay">
      <div className="modal modal-md">
        <div className="modal-header"><div className="modal-title"><Shield size={15} style={{marginRight:6}}/> Nova Regra de Filtro</div><button className="btn btn-ghost btn-sm btn-icon" onClick={onClose}>✕</button></div>
        <div className="modal-body">
          {error && <div className="alert alert-error" style={{marginBottom:12}}><AlertCircle size={13}/> {error}</div>}
          <div className="form-row">
            <div className="form-group"><label className="form-label">Chain *</label><select className="form-select" value={form.chain} onChange={e=>set('chain',e.target.value)}><option value="input">input</option><option value="forward">forward</option><option value="output">output</option></select></div>
            <div className="form-group"><label className="form-label">Ação *</label><select className="form-select" value={form.action} onChange={e=>set('action',e.target.value)}><option value="accept">accept</option><option value="drop">drop</option><option value="reject">reject</option><option value="log">log</option></select></div>
          </div>
          <div className="form-group"><label className="form-label">Protocolo</label><select className="form-select" value={form.protocol} onChange={e=>set('protocol',e.target.value)}><option value="any">any (todos)</option><option value="tcp">tcp</option><option value="udp">udp</option><option value="icmp">icmp</option></select></div>
          <div className="form-row">
            <div className="form-group"><label className="form-label">IP de Origem</label><input className="form-input" placeholder="192.168.1.100 ou 10.0.0.0/24" value={form.srcAddr} onChange={e=>set('srcAddr',e.target.value)}/></div>
            <div className="form-group"><label className="form-label">IP de Destino</label><input className="form-input" placeholder="8.8.8.8 ou deixe vazio" value={form.dstAddr} onChange={e=>set('dstAddr',e.target.value)}/></div>
          </div>
          <div className="form-group"><label className="form-label">Porta de Destino</label><input className="form-input" placeholder="80, 443, 8080-8090" value={form.dstPort} onChange={e=>set('dstPort',e.target.value)}/><div className="form-hint">Requer protocolo tcp ou udp</div></div>
          <div className="form-group"><label className="form-label">Comentário</label><input className="form-input" value={form.comment} onChange={e=>set('comment',e.target.value)}/></div>
        </div>
        <div className="modal-footer"><button className="btn btn-ghost" onClick={onClose}>Cancelar</button><button className="btn btn-primary" onClick={handleSave} disabled={saving}>{saving?<><div className="spinner" style={{width:13,height:13}}/> Adicionando...</>:<><Plus size={13}/> Adicionar</>}</button></div>
      </div>
    </div>
  );
}

function AddNatModal({ onClose, onSave }) {
  const [form, setForm] = useState({ chain: 'dstnat', action: 'dst-nat', protocol: 'tcp', dstAddr: '', dstPort: '', toAddr: '', toPort: '', comment: 'mkt-manager' });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const set = (k,v) => setForm(f=>({...f,[k]:v}));
  const handleSave = async () => { setSaving(true); setError(''); try { await onSave(form); onClose(); } catch(e) { setError(e.message); setSaving(false); } };
  return (
    <div className="overlay">
      <div className="modal modal-md">
        <div className="modal-header"><div className="modal-title">🔀 Nova Regra NAT</div><button className="btn btn-ghost btn-sm btn-icon" onClick={onClose}>✕</button></div>
        <div className="modal-body">
          {error && <div className="alert alert-error" style={{marginBottom:12}}><AlertCircle size={13}/> {error}</div>}
          <div className="form-row">
            <div className="form-group"><label className="form-label">Chain *</label><select className="form-select" value={form.chain} onChange={e=>set('chain',e.target.value)}><option value="dstnat">dstnat (Port Forward)</option><option value="srcnat">srcnat</option></select></div>
            <div className="form-group"><label className="form-label">Ação *</label><select className="form-select" value={form.action} onChange={e=>set('action',e.target.value)}><option value="dst-nat">dst-nat</option><option value="masquerade">masquerade</option><option value="src-nat">src-nat</option></select></div>
          </div>
          <div className="form-group"><label className="form-label">Protocolo</label><select className="form-select" value={form.protocol} onChange={e=>set('protocol',e.target.value)}><option value="tcp">tcp</option><option value="udp">udp</option><option value="any">any</option></select></div>
          <div className="form-row">
            <div className="form-group"><label className="form-label">IP Destino (WAN)</label><input className="form-input" placeholder="Deixe vazio = qualquer IP" value={form.dstAddr} onChange={e=>set('dstAddr',e.target.value)}/></div>
            <div className="form-group"><label className="form-label">Porta WAN *</label><input className="form-input" placeholder="Ex: 8080, 443, 3389" value={form.dstPort} onChange={e=>set('dstPort',e.target.value)}/></div>
          </div>
          <div className="form-row">
            <div className="form-group"><label className="form-label">Redirecionar para IP</label><input className="form-input" placeholder="192.168.1.100" value={form.toAddr} onChange={e=>set('toAddr',e.target.value)}/></div>
            <div className="form-group"><label className="form-label">Redirecionar para Porta</label><input className="form-input" placeholder="80, 22, 3389" value={form.toPort} onChange={e=>set('toPort',e.target.value)}/></div>
          </div>
          <div className="form-group"><label className="form-label">Comentário</label><input className="form-input" value={form.comment} onChange={e=>set('comment',e.target.value)}/></div>
        </div>
        <div className="modal-footer"><button className="btn btn-ghost" onClick={onClose}>Cancelar</button><button className="btn btn-primary" onClick={handleSave} disabled={saving}>{saving?<><div className="spinner" style={{width:13,height:13}}/></>:<><Plus size={13}/> Adicionar NAT</>}</button></div>
      </div>
    </div>
  );
}

function AddAddrListModal({ onClose, onSave }) {
  const [form, setForm] = useState({ list: '', address: '', comment: '' });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const set = (k,v) => setForm(f=>({...f,[k]:v}));
  const handleSave = async () => { if (!form.list||!form.address) return setError('Lista e endereço obrigatórios'); setSaving(true); try { await onSave(form); onClose(); } catch(e) { setError(e.message); setSaving(false); } };
  return (
    <div className="overlay">
      <div className="modal modal-md">
        <div className="modal-header"><div className="modal-title"><List size={15} style={{marginRight:6}}/> Novo Endereço na Lista</div><button className="btn btn-ghost btn-sm btn-icon" onClick={onClose}>✕</button></div>
        <div className="modal-body">
          {error && <div className="alert alert-error" style={{marginBottom:12}}><AlertCircle size={13}/> {error}</div>}
          <div className="form-group"><label className="form-label">Nome da Lista *</label><input className="form-input" placeholder="blocked, trusted, vpn-clients" value={form.list} onChange={e=>set('list',e.target.value)}/></div>
          <div className="form-group"><label className="form-label">Endereço IP / Rede *</label><input className="form-input" placeholder="192.168.1.0/24 ou 8.8.8.8" value={form.address} onChange={e=>set('address',e.target.value)}/></div>
          <div className="form-group"><label className="form-label">Comentário</label><input className="form-input" placeholder="Opcional" value={form.comment} onChange={e=>set('comment',e.target.value)}/></div>
        </div>
        <div className="modal-footer"><button className="btn btn-ghost" onClick={onClose}>Cancelar</button><button className="btn btn-primary" onClick={handleSave} disabled={saving}>{saving?<div className="spinner" style={{width:13,height:13}}/>:<><Plus size={13}/> Adicionar</>}</button></div>
      </div>
    </div>
  );
}

export default function FirewallPanel({ device }) {
  const [fw,       setFw]       = useState(null);
  const [loading,  setLoading]  = useState(true);
  const [activeTab,setActiveTab]= useState('filter');
  const [modal,    setModal]    = useState(null);
  const [toast,    setToast]    = useState(null);
  const [removing, setRemoving] = useState(null);
  const [toggling, setToggling] = useState(null);
  const isOnline = device.status === 'online';

  useEffect(() => { load(); }, [device.id]);

  const showToast = (msg, type='success') => { setToast({msg,type}); setTimeout(()=>setToast(null),3000); };

  const load = async () => {
    setLoading(true);
    try { const res = await mikrotikAPI.getFirewall(device.id); setFw(res.data); }
    catch(e) { showToast(e.message,'error'); }
    finally { setLoading(false); }
  };

  const handleRemoveFilter = async (idx) => {
    if (!confirm('Remover esta regra?')) return;
    setRemoving(`f${idx}`);
    try { await mikrotikAPI.removeFilter(device.id,idx); showToast('Regra removida'); await load(); }
    catch(e) { showToast(e.message,'error'); } finally { setRemoving(null); }
  };

  const handleToggleFilter = async (idx, dis) => {
    setToggling(`f${idx}`);
    try { await mikrotikAPI.toggleFilter(device.id,idx,!dis); await load(); }
    catch(e) { showToast(e.message,'error'); } finally { setToggling(null); }
  };

  const handleRemoveNat = async (idx) => {
    if (!confirm('Remover esta regra NAT?')) return;
    setRemoving(`n${idx}`);
    try { await mikrotikAPI.removeNat(device.id,idx); showToast('Regra NAT removida'); await load(); }
    catch(e) { showToast(e.message,'error'); } finally { setRemoving(null); }
  };

  const handleRemoveAddrList = async (r) => {
    if (!confirm(`Remover ${r.address} de "${r.list}"?`)) return;
    setRemoving(`a${r.address}`);
    try { await mikrotikAPI.removeAddrList(device.id,{list:r.list,address:r.address}); showToast('Removido'); await load(); }
    catch(e) { showToast(e.message,'error'); } finally { setRemoving(null); }
  };

  const TABS = [
    { id:'filter',   label:`Filter (${fw?.filter?.length??'…'})` },
    { id:'nat',      label:`NAT (${fw?.nat?.length??'…'})` },
    { id:'addrlist', label:`Address Lists (${fw?.addressList?.length??'…'})` },
  ];

  return (
    <div className="fade-in">
      {toast && (
        <div style={{ position:'fixed',top:20,right:20,zIndex:9999, background:toast.type==='error'?'#fef2f2':'#f0fdf4', border:`1px solid ${toast.type==='error'?'#fecaca':'#bbf7d0'}`, color:toast.type==='error'?'#b91c1c':'#15803d', padding:'10px 16px',borderRadius:10,boxShadow:'0 4px 20px rgba(0,0,0,0.1)', display:'flex',alignItems:'center',gap:8,fontSize:13,fontWeight:500 }}>
          {toast.type==='error'?<AlertCircle size={14}/>:<CheckCircle size={14}/>} {toast.msg}
        </div>
      )}

      <div style={{ display:'flex',alignItems:'center',justifyContent:'space-between',marginBottom:16 }}>
        <div style={{ display:'flex',gap:2,background:'#f1f5f9',borderRadius:8,padding:3 }}>
          {TABS.map(t=>(
            <button key={t.id} onClick={()=>setActiveTab(t.id)} style={{ padding:'6px 14px',border:'none',borderRadius:6,cursor:'pointer', background:activeTab===t.id?'#fff':'transparent', color:activeTab===t.id?'#0f172a':'#64748b', fontWeight:activeTab===t.id?600:400,fontSize:12.5, boxShadow:activeTab===t.id?'0 1px 3px rgba(0,0,0,0.07)':'none',transition:'all 0.15s' }}>{t.label}</button>
          ))}
        </div>
        <div style={{ display:'flex',gap:8 }}>
          <button className="btn btn-ghost btn-sm" onClick={load}><RefreshCw size={12}/> Atualizar</button>
          {isOnline && <button className="btn btn-primary btn-sm" onClick={()=>setModal(activeTab)}><Plus size={13}/> {activeTab==='filter'?'+ Regra Filter':activeTab==='nat'?'+ Regra NAT':'+ Endereço'}</button>}
        </div>
      </div>

      {!isOnline && <div className="alert alert-warning" style={{marginBottom:12}}><AlertCircle size={14} style={{flexShrink:0}}/> Modo leitura — dispositivo offline. Para adicionar/remover, conecte via VPN.</div>}

      {loading ? (
        <div className="loading-overlay" style={{padding:50}}><div className="spinner"/> Carregando regras...</div>
      ) : (
        <>
          {activeTab==='filter' && (
            <div className="card"><div className="table-wrapper"><table>
              <thead><tr><th style={{width:36}}></th><th>Chain</th><th>Ação</th><th>Protocolo</th><th>Origem</th><th>Destino</th><th>Porta</th><th>Comentário</th><th style={{textAlign:'right'}}>Ações</th></tr></thead>
              <tbody>
                {!fw?.filter?.length ? <EmptyRow cols={9} text="Nenhuma regra de filtro"/> : fw.filter.map((r,i)=>(
                  <tr key={i} style={{opacity:r.disabled?0.45:1}}>
                    <td><button style={{background:'none',border:'none',cursor:'pointer',padding:2,color:r.disabled?'#94a3b8':'#16a34a'}} onClick={()=>handleToggleFilter(i,r.disabled)} disabled={toggling===`f${i}`||!isOnline}>{toggling===`f${i}`?<div className="spinner" style={{width:12,height:12}}/>:r.disabled?<ToggleLeft size={16}/>:<ToggleRight size={16}/>}</button></td>
                    <td><ChainBadge chain={r.chain}/></td>
                    <td><ActionBadge action={r.action}/></td>
                    <td style={{fontSize:12,color:'#64748b'}}>{r.protocol||'any'}</td>
                    <td style={{fontFamily:'var(--font-mono)',fontSize:12}}>{r.srcAddr||<span style={{color:'#cbd5e1'}}>*</span>}</td>
                    <td style={{fontFamily:'var(--font-mono)',fontSize:12}}>{r.dstAddr||<span style={{color:'#cbd5e1'}}>*</span>}</td>
                    <td style={{fontFamily:'var(--font-mono)',fontSize:12}}>{r.dstPort||<span style={{color:'#cbd5e1'}}>*</span>}</td>
                    <td style={{fontSize:12,color:'#64748b',maxWidth:140,overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>{r.comment||'—'}</td>
                    <td style={{textAlign:'right'}}><button className="btn btn-danger btn-sm btn-icon" onClick={()=>handleRemoveFilter(i)} disabled={removing===`f${i}`||!isOnline}>{removing===`f${i}`?<div className="spinner" style={{width:12,height:12}}/>:<Trash2 size={12}/>}</button></td>
                  </tr>
                ))}
              </tbody>
            </table></div></div>
          )}

          {activeTab==='nat' && (
            <div className="card"><div className="table-wrapper"><table>
              <thead><tr><th>Chain</th><th>Ação</th><th>Protocolo</th><th>Porta WAN</th><th>Para IP</th><th>Para Porta</th><th>Comentário</th><th style={{textAlign:'right'}}>Ações</th></tr></thead>
              <tbody>
                {!fw?.nat?.length ? <EmptyRow cols={8} text="Nenhuma regra NAT"/> : fw.nat.map((r,i)=>(
                  <tr key={i} style={{opacity:r.disabled?0.45:1}}>
                    <td><ChainBadge chain={r.chain}/></td>
                    <td><ActionBadge action={r.action}/></td>
                    <td style={{fontSize:12,color:'#64748b'}}>{r.protocol||'any'}</td>
                    <td style={{fontFamily:'var(--font-mono)',fontSize:12}}>{r.dstAddr&&<span style={{color:'#64748b'}}>{r.dstAddr}:</span>}{r.dstPort||<span style={{color:'#cbd5e1'}}>*</span>}</td>
                    <td style={{fontFamily:'var(--font-mono)',fontSize:12,color:'#2563eb'}}>{r.toAddr||'—'}</td>
                    <td style={{fontFamily:'var(--font-mono)',fontSize:12}}>{r.toPort||'—'}</td>
                    <td style={{fontSize:12,color:'#64748b'}}>{r.comment||'—'}</td>
                    <td style={{textAlign:'right'}}><button className="btn btn-danger btn-sm btn-icon" onClick={()=>handleRemoveNat(i)} disabled={removing===`n${i}`||!isOnline}>{removing===`n${i}`?<div className="spinner" style={{width:12,height:12}}/>:<Trash2 size={12}/>}</button></td>
                  </tr>
                ))}
              </tbody>
            </table></div></div>
          )}

          {activeTab==='addrlist' && (
            <div className="card"><div className="table-wrapper"><table>
              <thead><tr><th>Lista</th><th>Endereço</th><th>Comentário</th><th style={{textAlign:'right'}}>Ações</th></tr></thead>
              <tbody>
                {!fw?.addressList?.length ? <EmptyRow cols={4} text="Nenhum endereço"/> : fw.addressList.map((r,i)=>(
                  <tr key={i}>
                    <td><span style={{background:'#eff6ff',color:'#2563eb',fontSize:11,fontWeight:600,padding:'2px 8px',borderRadius:4,fontFamily:'var(--font-mono)'}}>{r.list}</span></td>
                    <td style={{fontFamily:'var(--font-mono)',fontSize:13,fontWeight:500}}>{r.address}</td>
                    <td style={{fontSize:12,color:'#64748b'}}>{r.comment||'—'}</td>
                    <td style={{textAlign:'right'}}><button className="btn btn-danger btn-sm btn-icon" onClick={()=>handleRemoveAddrList(r)} disabled={removing===`a${r.address}`||!isOnline}>{removing===`a${r.address}`?<div className="spinner" style={{width:12,height:12}}/>:<Trash2 size={12}/>}</button></td>
                  </tr>
                ))}
              </tbody>
            </table></div></div>
          )}
        </>
      )}

      {modal==='filter'   && <AddFilterModal   onClose={()=>setModal(null)} onSave={async r=>{await mikrotikAPI.addFilter(device.id,r);await load();showToast('Regra adicionada!');}}/>}
      {modal==='nat'      && <AddNatModal      onClose={()=>setModal(null)} onSave={async r=>{await mikrotikAPI.addNat(device.id,r);await load();showToast('Regra NAT adicionada!');}}/>}
      {modal==='addrlist' && <AddAddrListModal onClose={()=>setModal(null)} onSave={async e=>{await mikrotikAPI.addAddrList(device.id,e);await load();showToast('Adicionado!');}}/>}
    </div>
  );
}
