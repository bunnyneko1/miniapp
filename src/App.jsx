import React, { useState, useEffect } from 'react';
import { Plus, X, Trash2, ChevronRight, Edit3, Check, Zap, Bell, QrCode, Building2, User as UserIcon, Clock } from 'lucide-react';

const STORAGE_KEY = 'fenzhang_ledger_v2';

// localStorage wrapper kept async-compatible so the rest of the code is unchanged
const storage = {
  get: async (key) => {
    try { const v = localStorage.getItem(key); return v == null ? null : { value: v }; }
    catch (e) { return null; }
  },
  set: async (key, value) => {
    try { localStorage.setItem(key, value); return { value }; }
    catch (e) { return null; }
  },
};

// Telegram WebApp helper
const tg = () => (typeof window !== 'undefined' ? window.Telegram?.WebApp : null);
const haptic = (type = 'light') => {
  try { tg()?.HapticFeedback?.impactOccurred(type); } catch (e) {}
};
const hapticNotify = (type = 'success') => {
  try { tg()?.HapticFeedback?.notificationOccurred(type); } catch (e) {}
};

const parseAmount = (input) => {
  if (typeof input === 'number') return input;
  const str = String(input).trim().replace(/[,,\s]/g, '');
  if (!str) return 0;
  let mult = 1, n = str;
  if (str.endsWith('亿')) { mult = 1e8; n = str.slice(0, -1); }
  else if (str.endsWith('万') || /[wW]$/.test(str)) { mult = 1e4; n = str.slice(0, -1); }
  else if (/[kK千]$/.test(str)) { mult = 1e3; n = str.slice(0, -1); }
  const v = parseFloat(n);
  return isNaN(v) ? 0 : v * mult;
};
const fmt = (n) => (n == null || isNaN(n)) ? '0' : Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 });
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const sumPaid = (g) => (g.payments || []).reduce((s, p) => s + p.amount, 0);

const ageColor = (createdAt) => {
  const h = (Date.now() - createdAt) / 3.6e6;
  if (h >= 24) return { tint: '#c4654d', label: `${Math.floor(h)}h` };
  if (h >= 12) return { tint: '#d99a4a', label: `${Math.floor(h)}h` };
  return { tint: null, label: h < 1 ? `${Math.floor(h * 60)}m` : `${Math.floor(h)}h` };
};

const orderStatus = (o) => {
  const assigned = o.groups.reduce((s, g) => s + g.assigned, 0);
  const paid = o.groups.reduce((s, g) => s + sumPaid(g), 0);
  const owed = o.groups.reduce((s, g) => s + Math.max(0, g.assigned - sumPaid(g)), 0);
  const unassigned = o.amount - assigned;
  const settled = o.groups.length > 0 && owed === 0 && unassigned === 0;
  return { assigned, paid, owed, unassigned, settled };
};

// Archived = settled AND 24h+ since settlement
const isArchived = (o) => {
  const { settled } = orderStatus(o);
  if (!settled || !o.settledAt) return false;
  return Date.now() - o.settledAt >= 24 * 3600 * 1000;
};

// Stamp settledAt when an order becomes settled, clear it if no longer settled
const normalizeSettledAt = (masters) => masters.map(m => ({
  ...m,
  orders: m.orders.map(o => {
    const { settled } = orderStatus(o);
    if (settled && !o.settledAt) return { ...o, settledAt: Date.now() };
    if (!settled && o.settledAt) return { ...o, settledAt: null };
    return o;
  }),
}));

const T = {
  bg: '#0d0b08', surface: '#15110d', surface2: '#1d1812', surface3: '#251e16',
  border: '#2a2218', borderStrong: '#3d3122',
  text: '#ede1c8', text2: '#a8997e', text3: '#6e6151',
  accent: '#d4a553', success: '#8a9f6b', danger: '#c4654d',
  urgent: '#e8b04a', chase: '#a83a2c', ink: '#0a0805',
};

const Field = ({ label, children, hint }) => (
  <div style={{ marginBottom: 16 }}>
    <div style={{ fontSize: 11, letterSpacing: '0.12em', textTransform: 'uppercase', color: T.text3, marginBottom: 6, fontFamily: 'JetBrains Mono, monospace' }}>{label}</div>
    {children}
    {hint && <div style={{ fontSize: 11, color: T.text3, marginTop: 4, fontStyle: 'italic' }}>{hint}</div>}
  </div>
);
const inputStyle = { width: '100%', background: T.ink, border: `1px solid ${T.border}`, borderRadius: 6, padding: '12px 14px', color: T.text, fontSize: 16, fontFamily: 'JetBrains Mono, monospace', outline: 'none' };
const Btn = ({ onClick, children, variant = 'primary', style, ...rest }) => {
  const styles = {
    primary: { background: T.accent, color: T.ink, fontWeight: 600 },
    ghost: { background: 'transparent', color: T.text, border: `1px solid ${T.border}` },
    danger: { background: 'transparent', color: T.danger, border: `1px solid ${T.danger}33` },
    quiet: { background: T.surface3, color: T.text2, border: `1px solid ${T.border}` },
  };
  return <button onClick={onClick} style={{ borderRadius: 6, padding: '11px 16px', fontSize: 14, cursor: 'pointer', fontFamily: 'Fraunces, serif', letterSpacing: '0.02em', border: 'none', transition: 'all 0.15s', ...styles[variant], ...style }} {...rest}>{children}</button>;
};
const Badge = ({ color, icon, children }) => (
  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3, padding: '2px 7px', background: color + '22', border: `1px solid ${color}`, borderRadius: 4, fontSize: 10, color, fontFamily: 'JetBrains Mono, monospace', letterSpacing: '0.05em', fontWeight: 600 }}>{icon} {children}</span>
);

export default function App() {
  const [masters, setMasters] = useState([]);
  const [loading, setLoading] = useState(true);
  const [view, setView] = useState('main'); // 'main' | 'archive'
  const [expandedMaster, setExpandedMaster] = useState(null);
  const [expandedOrder, setExpandedOrder] = useState(null);
  const [expandedGroup, setExpandedGroup] = useState(null);
  const [modal, setModal] = useState(null);
  const [confirmState, setConfirmState] = useState(null); // { msg, onYes }
  const [toast, setToast] = useState(null); // string
  const [, force] = useState(0);

  const askConfirm = (msg, onYes) => { hapticNotify('warning'); setConfirmState({ msg, onYes }); };
  const showToast = (msg) => { setToast(msg); setTimeout(() => setToast(null), 2200); };

  useEffect(() => { const t = setInterval(() => force(x => x + 1), 60000); return () => clearInterval(t); }, []);

  // Telegram BackButton: goes through layers — close confirm > close form modal > leave archive view
  useEffect(() => {
    const bb = tg()?.BackButton;
    if (!bb) return;
    let handler;
    if (confirmState) {
      handler = () => setConfirmState(null);
    } else if (modal) {
      handler = () => setModal(null);
    } else if (view === 'archive') {
      handler = () => { setView('main'); setExpandedMaster(null); setExpandedOrder(null); setExpandedGroup(null); };
    }
    if (handler) {
      bb.show();
      bb.onClick(handler);
      return () => { bb.offClick(handler); bb.hide(); };
    } else {
      bb.hide();
    }
  }, [modal, confirmState, view]);

  useEffect(() => {
    let m = true;
    (async () => {
      try {
        const r = await storage.get(STORAGE_KEY);
        if (m && r?.value) setMasters(normalizeSettledAt(JSON.parse(r.value)));
      } catch (e) {}
      if (m) setLoading(false);
    })();
    return () => { m = false; };
  }, []);

  const persist = async (next) => {
    const normalized = normalizeSettledAt(next);
    setMasters(normalized);
    try { await storage.set(STORAGE_KEY, JSON.stringify(normalized)); } catch (e) {}
  };

  const addMaster = (data) => {
    const m = { id: newId(), masterId: data.masterId, note: data.note || '', orders: [] };
    persist([m, ...masters]);
    setExpandedMaster(m.id);
  };
  const updateMaster = (id, patch) => persist(masters.map(m => m.id === id ? { ...m, ...patch } : m));
  const deleteMaster = (id) => askConfirm('删除该群主及其所有订单?', () => persist(masters.filter(m => m.id !== id)));

  const addOrder = (masterId, data) => {
    const o = {
      id: newId(), amount: data.amount, currency: data.currency || '元',
      payeeType: data.payeeType, payeeName: data.payeeName || '',
      payeeBank: data.payeeBank || '', payeeAccount: data.payeeAccount || '',
      note: data.note || '', urgency: 'normal', createdAt: Date.now(), groups: [],
    };
    persist(masters.map(m => m.id === masterId ? { ...m, orders: [o, ...m.orders] } : m));
    setExpandedOrder(o.id);
  };
  const updateOrder = (masterId, oid, patch) => persist(masters.map(m => m.id === masterId ? { ...m, orders: m.orders.map(o => o.id === oid ? { ...o, ...patch } : o) } : m));
  const deleteOrder = (masterId, oid) => askConfirm('删除该订单及全部分组?', () => persist(masters.map(m => m.id === masterId ? { ...m, orders: m.orders.filter(o => o.id !== oid) } : m)));

  const addGroup = (masterId, oid, data) => {
    const g = { id: newId(), groupId: data.groupId, assigned: data.assigned, note: data.note || '', payments: [] };
    persist(masters.map(m => m.id === masterId ? { ...m, orders: m.orders.map(o => o.id === oid ? { ...o, groups: [...o.groups, g] } : o) } : m));
  };
  const updateGroup = (masterId, oid, gid, patch) => persist(masters.map(m => m.id === masterId ? { ...m, orders: m.orders.map(o => o.id === oid ? { ...o, groups: o.groups.map(g => g.id === gid ? { ...g, ...patch } : g) } : o) } : m));
  const deleteGroup = (masterId, oid, gid) => askConfirm('删除该分组?', () => persist(masters.map(m => m.id === masterId ? { ...m, orders: m.orders.map(o => o.id === oid ? { ...o, groups: o.groups.filter(g => g.id !== gid) } : o) } : m)));

  const addPayment = (masterId, oid, gid, amount, note) => persist(masters.map(m => m.id === masterId ? { ...m, orders: m.orders.map(o => o.id === oid ? { ...o, groups: o.groups.map(g => g.id === gid ? { ...g, payments: [...(g.payments || []), { id: newId(), amount, note: note || '', t: Date.now() }] } : g) } : o) } : m));
  const deletePayment = (masterId, oid, gid, pid) => askConfirm('删除这条到账记录?', () => persist(masters.map(m => m.id === masterId ? { ...m, orders: m.orders.map(o => o.id === oid ? { ...o, groups: o.groups.map(g => g.id === gid ? { ...g, payments: g.payments.filter(p => p.id !== pid) } : g) } : o) } : m)));

  const evenSplit = (masterId, oid, n) => {
    const m = masters.find(x => x.id === masterId);
    const o = m?.orders.find(x => x.id === oid);
    if (!o) return;
    const ids = [];
    const startNum = parseInt(m.masterId.replace(/\D/g, '')) || 1000;
    for (let i = 1; i <= n; i++) ids.push(String(startNum + i));
    const each = Math.round((o.amount / n) * 100) / 100;
    const remainder = Math.round((o.amount - each * (n - 1)) * 100) / 100;
    const groups = ids.map((id, i) => ({ id: newId(), groupId: id, assigned: i === n - 1 ? remainder : each, note: '', payments: [] }));
    persist(masters.map(mm => mm.id === masterId ? { ...mm, orders: mm.orders.map(oo => oo.id === oid ? { ...oo, groups: [...oo.groups, ...groups] } : oo) } : mm));
  };

  const masterStats = (m) => {
    let total = 0, paid = 0, owed = 0, openOrders = 0;
    m.orders.forEach(o => {
      total += o.amount;
      const p = o.groups.reduce((s, g) => s + sumPaid(g), 0);
      paid += p;
      const d = o.groups.reduce((s, g) => s + Math.max(0, g.assigned - sumPaid(g)), 0);
      const unassigned = Math.max(0, o.amount - o.groups.reduce((s, g) => s + g.assigned, 0));
      owed += d + unassigned;
      if (d + unassigned > 0) openOrders++;
    });
    return { total, paid, owed, openOrders, totalOrders: m.orders.length };
  };

  if (loading) return <div style={{ minHeight: '100vh', background: T.bg, color: T.text2, display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: 'Fraunces, serif' }}>载入账本…</div>;

  // Filter orders per view; for main view keep masters even if empty so user can add orders
  const filterFor = (vw) => masters.map(m => ({
    ...m,
    orders: m.orders.filter(o => vw === 'archive' ? isArchived(o) : !isArchived(o)),
  }));
  const mainMasters = filterFor('main');
  const archiveMasters = filterFor('archive').filter(m => m.orders.length > 0);
  const visibleMasters = view === 'main' ? mainMasters : archiveMasters;

  const activeOrderCount = mainMasters.reduce((s, m) => s + m.orders.length, 0);
  const archiveOrderCount = archiveMasters.reduce((s, m) => s + m.orders.length, 0);

  // Dashboard totals — based on currently visible orders
  const dash = visibleMasters.reduce((acc, m) => {
    const s = masterStats(m);
    acc.total += s.total; acc.paid += s.paid; acc.owed += s.owed; acc.openOrders += s.openOrders;
    return acc;
  }, { total: 0, paid: 0, owed: 0, openOrders: 0 });

  return (
    <>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,300;9..144,400;9..144,500;9..144,600;9..144,700&family=JetBrains+Mono:wght@400;500;600&display=swap');
        * { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
        body, html { margin: 0; padding: 0; background: ${T.bg}; }
        input:focus, textarea:focus { border-color: ${T.accent} !important; }
        button:active { transform: scale(0.98); }
        @keyframes slideUp { from { transform: translateY(100%); } to { transform: translateY(0); } }
        @keyframes fadeIn { from { opacity: 0; } to { opacity: 1; } }
        @keyframes fadeInUp { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: translateY(0); } }
        @keyframes expand { from { opacity: 0; max-height: 0; } to { opacity: 1; max-height: 4000px; } }
        .sheet { animation: slideUp 0.28s cubic-bezier(0.32, 0.72, 0, 1); }
        .scrim { animation: fadeIn 0.2s ease-out; }
        .bubble { animation: fadeInUp 0.3s ease-out backwards; }
        .branch { animation: expand 0.35s ease-out; overflow: hidden; }
      `}</style>

      <div style={{ minHeight: '100vh', background: `radial-gradient(ellipse 100% 60% at 50% 0%, #1a1410 0%, ${T.bg} 55%)`, color: T.text, fontFamily: 'Fraunces, serif', paddingBottom: 100 }}>
        <div style={{ maxWidth: 540, margin: '0 auto', padding: '22px 16px 0' }}>

          <div style={{ marginBottom: 14, paddingBottom: 14, borderBottom: `1px solid ${T.border}` }}>
            <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between' }}>
              <div>
                <div style={{ fontSize: 10, letterSpacing: '0.3em', color: T.accent, textTransform: 'uppercase', fontFamily: 'JetBrains Mono, monospace' }}>Ledger</div>
                <h1 style={{ margin: '2px 0 0', fontSize: 34, fontWeight: 400, letterSpacing: '-0.02em', fontStyle: 'italic' }}>分账</h1>
              </div>
              <div style={{ textAlign: 'right', fontFamily: 'JetBrains Mono, monospace', fontSize: 11, color: T.text3 }}>
                <div>{visibleMasters.length} 群主 · {dash.openOrders} 待结</div>
                <div style={{ color: dash.owed > 0 ? T.danger : T.success, marginTop: 2, fontSize: 13 }}>欠 {fmt(dash.owed)}</div>
              </div>
            </div>
          </div>

          {/* View switcher */}
          <div style={{ display: 'flex', gap: 4, padding: 3, background: T.surface, border: `1px solid ${T.border}`, borderRadius: 8, marginBottom: 14 }}>
            <button onClick={() => { setView('main'); setExpandedMaster(null); setExpandedOrder(null); setExpandedGroup(null); }} style={{
              flex: 1, padding: '9px', borderRadius: 6, border: 'none', cursor: 'pointer',
              background: view === 'main' ? T.surface3 : 'transparent',
              color: view === 'main' ? T.accent : T.text3,
              fontFamily: 'Fraunces, serif', fontSize: 13, fontWeight: 500,
              transition: 'all 0.15s',
            }}>进行中 <span style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: 11, opacity: 0.7, marginLeft: 4 }}>{activeOrderCount}</span></button>
            <button onClick={() => { setView('archive'); setExpandedMaster(null); setExpandedOrder(null); setExpandedGroup(null); }} style={{
              flex: 1, padding: '9px', borderRadius: 6, border: 'none', cursor: 'pointer',
              background: view === 'archive' ? T.surface3 : 'transparent',
              color: view === 'archive' ? T.accent : T.text3,
              fontFamily: 'Fraunces, serif', fontSize: 13, fontWeight: 500,
              transition: 'all 0.15s',
            }}>归档 <span style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: 11, opacity: 0.7, marginLeft: 4 }}>{archiveOrderCount}</span></button>
          </div>

          {visibleMasters.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '70px 20px', color: T.text3 }}>
              <UserIcon size={36} style={{ opacity: 0.4, marginBottom: 14 }} />
              <div style={{ fontSize: 20, fontStyle: 'italic', marginBottom: 6, color: T.text2 }}>
                {view === 'archive' ? '归档为空' : '账本尚是空白'}
              </div>
              <div style={{ fontSize: 13 }}>
                {view === 'archive' ? '已结清并满 24 小时的订单会自动归档至此' : '点右下角 + 添加群主'}
              </div>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {visibleMasters.map((m, i) => {
                const s = masterStats(m);
                const isOpen = expandedMaster === m.id;
                return (
                  <MasterNode key={m.id} master={m} stats={s} isOpen={isOpen} delay={i * 0.04}
                    onToggle={() => { setExpandedMaster(isOpen ? null : m.id); setExpandedOrder(null); setExpandedGroup(null); }}
                    onEdit={() => setModal({ type: 'editMaster', master: m })}
                    onDelete={() => deleteMaster(m.id)}
                    onAddOrder={() => setModal({ type: 'newOrder', masterId: m.id })}
                    expandedOrder={expandedOrder} setExpandedOrder={setExpandedOrder}
                    expandedGroup={expandedGroup} setExpandedGroup={setExpandedGroup}
                    onEditOrder={(o) => setModal({ type: 'editOrder', masterId: m.id, order: o })}
                    onDeleteOrder={(oid) => deleteOrder(m.id, oid)}
                    onSetUrgency={(oid, urgency) => updateOrder(m.id, oid, { urgency })}
                    onAddGroup={(oid) => setModal({ type: 'newGroup', masterId: m.id, oid })}
                    onEvenSplit={(o) => setModal({ type: 'evenSplit', masterId: m.id, order: o })}
                    onEditGroup={(oid, g) => setModal({ type: 'editGroup', masterId: m.id, oid, group: g })}
                    onDeleteGroup={(oid, gid) => deleteGroup(m.id, oid, gid)}
                    onAddPayment={(oid, g) => setModal({ type: 'newPayment', masterId: m.id, oid, group: g })}
                    onDeletePayment={(oid, gid, pid) => deletePayment(m.id, oid, gid, pid)}
                  />
                );
              })}
            </div>
          )}
        </div>

        {view === 'main' && (
          <button onClick={() => setModal({ type: 'newMaster' })} style={{ position: 'fixed', bottom: 28, right: 28, width: 60, height: 60, borderRadius: '50%', background: T.accent, color: T.ink, border: 'none', cursor: 'pointer', boxShadow: '0 12px 32px -4px rgba(212,165,83,0.4), 0 0 0 1px rgba(212,165,83,0.3)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><Plus size={26} strokeWidth={2.2} /></button>
        )}

        {modal && (
          <Modal onClose={() => setModal(null)}>
            {modal.type === 'newMaster' && <MasterForm onSave={(d) => { addMaster(d); setModal(null); }} />}
            {modal.type === 'editMaster' && <MasterForm initial={modal.master} onSave={(d) => { updateMaster(modal.master.id, d); setModal(null); }} />}
            {modal.type === 'newOrder' && <OrderForm onSave={(d) => { addOrder(modal.masterId, d); setModal(null); }} />}
            {modal.type === 'editOrder' && <OrderForm initial={modal.order} onSave={(d) => { updateOrder(modal.masterId, modal.order.id, d); setModal(null); }} />}
            {modal.type === 'newGroup' && <GroupForm onSave={(d) => { addGroup(modal.masterId, modal.oid, d); setModal(null); }} />}
            {modal.type === 'editGroup' && <GroupForm initial={modal.group} onSave={(d) => { updateGroup(modal.masterId, modal.oid, modal.group.id, d); setModal(null); }} />}
            {modal.type === 'newPayment' && <PaymentForm group={modal.group} onSave={(amt, note) => { addPayment(modal.masterId, modal.oid, modal.group.id, amt, note); setModal(null); }} />}
            {modal.type === 'evenSplit' && <EvenSplitForm onSave={(n) => { evenSplit(modal.masterId, modal.order.id, n); setModal(null); }} />}
          </Modal>
        )}

        {confirmState && (
          <Modal onClose={() => setConfirmState(null)}>
            <div style={{ textAlign: 'center', padding: '8px 4px 0' }}>
              <div style={{ fontSize: 22, fontStyle: 'italic', fontWeight: 500, marginBottom: 10, color: T.text }}>确认操作</div>
              <div style={{ fontSize: 15, color: T.text2, marginBottom: 24, lineHeight: 1.5 }}>{confirmState.msg}</div>
              <div style={{ display: 'flex', gap: 8 }}>
                <Btn variant="ghost" onClick={() => setConfirmState(null)} style={{ flex: 1, padding: '14px' }}>取消</Btn>
                <Btn variant="primary" onClick={() => { const fn = confirmState.onYes; setConfirmState(null); haptic('medium'); fn && fn(); }} style={{ flex: 1, padding: '14px', background: T.danger, color: T.text }}>确认删除</Btn>
              </div>
            </div>
          </Modal>
        )}

        {toast && (
          <div style={{
            position: 'fixed', bottom: 100, left: '50%', transform: 'translateX(-50%)',
            background: T.surface2, border: `1px solid ${T.borderStrong}`, color: T.text,
            padding: '12px 20px', borderRadius: 8, fontSize: 14, zIndex: 100,
            boxShadow: '0 8px 24px -4px rgba(0,0,0,0.5)', fontFamily: 'Fraunces, serif',
            animation: 'fadeIn 0.2s ease-out',
          }}>{toast}</div>
        )}
      </div>
    </>
  );
}

function MasterNode({ master, stats, isOpen, delay, onToggle, onEdit, onDelete, onAddOrder, expandedOrder, setExpandedOrder, expandedGroup, setExpandedGroup, onEditOrder, onDeleteOrder, onSetUrgency, onAddGroup, onEvenSplit, onEditGroup, onDeleteGroup, onAddPayment, onDeletePayment }) {
  return (
    <div className="bubble" style={{ animationDelay: `${delay}s` }}>
      <div onClick={onToggle} style={{
        background: `linear-gradient(135deg, ${T.surface2} 0%, ${T.surface} 100%)`,
        border: `1px solid ${isOpen ? T.borderStrong : T.border}`,
        borderRadius: 14, padding: '14px 16px', cursor: 'pointer', transition: 'all 0.2s',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, flex: 1, minWidth: 0 }}>
            <div style={{ width: 38, height: 38, borderRadius: '50%', background: T.ink, border: `1px solid ${T.borderStrong}`, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
              <UserIcon size={16} color={T.accent} />
            </div>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: 16, color: T.accent, fontWeight: 500 }}>{master.masterId}</div>
              <div style={{ fontSize: 11, color: T.text3, fontFamily: 'JetBrains Mono, monospace', marginTop: 2 }}>{stats.totalOrders} 单 · {stats.openOrders} 待结</div>
            </div>
          </div>
          <div style={{ textAlign: 'right', display: 'flex', alignItems: 'center', gap: 10 }}>
            <div>
              <div style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: 15, color: stats.owed > 0 ? T.danger : T.success, fontWeight: 500 }}>{stats.owed > 0 ? `欠 ${fmt(stats.owed)}` : '✓ 已结'}</div>
              {stats.totalOrders > 0 && <div style={{ fontSize: 10, color: T.text3, fontFamily: 'JetBrains Mono, monospace', marginTop: 2 }}>收 {fmt(stats.paid)} / {fmt(stats.total)}</div>}
            </div>
            <ChevronRight size={18} color={T.text3} style={{ transform: isOpen ? 'rotate(90deg)' : 'none', transition: 'transform 0.2s' }} />
          </div>
        </div>
        {master.note && <div style={{ fontSize: 12, color: T.text3, fontStyle: 'italic', marginTop: 8, paddingLeft: 50 }}>{master.note}</div>}
      </div>

      {isOpen && (
        <div className="branch" style={{ marginLeft: 18, paddingLeft: 14, borderLeft: `1px solid ${T.border}`, marginTop: 6, paddingTop: 6 }}>
          <div style={{ display: 'flex', gap: 6, marginBottom: 10 }}>
            <Btn variant="quiet" onClick={onAddOrder} style={{ padding: '6px 10px', fontSize: 12 }}><Plus size={12} style={{ verticalAlign: -2 }} /> 新订单</Btn>
            <Btn variant="ghost" onClick={onEdit} style={{ padding: '6px 10px', fontSize: 12 }}><Edit3 size={12} /></Btn>
            <Btn variant="danger" onClick={onDelete} style={{ padding: '6px 10px', fontSize: 12 }}><Trash2 size={12} /></Btn>
          </div>
          {master.orders.length === 0 ? (
            <div style={{ fontSize: 12, color: T.text3, padding: '14px 8px', fontStyle: 'italic' }}>该群主尚无订单</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {master.orders.map((o, i) => (
                <OrderNode key={o.id} order={o} isOpen={expandedOrder === o.id} delay={i * 0.03}
                  onToggle={() => { setExpandedOrder(expandedOrder === o.id ? null : o.id); setExpandedGroup(null); }}
                  onEdit={() => onEditOrder(o)} onDelete={() => onDeleteOrder(o.id)}
                  onSetUrgency={(u) => onSetUrgency(o.id, u)}
                  onAddGroup={() => onAddGroup(o.id)} onEvenSplit={() => onEvenSplit(o)}
                  expandedGroup={expandedGroup} setExpandedGroup={setExpandedGroup}
                  onEditGroup={(g) => onEditGroup(o.id, g)} onDeleteGroup={(gid) => onDeleteGroup(o.id, gid)}
                  onAddPayment={(g) => onAddPayment(o.id, g)} onDeletePayment={(gid, pid) => onDeletePayment(o.id, gid, pid)}
                />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function OrderNode({ order, isOpen, delay, onToggle, onEdit, onDelete, onSetUrgency, onAddGroup, onEvenSplit, expandedGroup, setExpandedGroup, onEditGroup, onDeleteGroup, onAddPayment, onDeletePayment }) {
  const age = ageColor(order.createdAt);
  const assigned = order.groups.reduce((s, g) => s + g.assigned, 0);
  const paid = order.groups.reduce((s, g) => s + sumPaid(g), 0);
  const owed = order.groups.reduce((s, g) => s + Math.max(0, g.assigned - sumPaid(g)), 0);
  const unassigned = order.amount - assigned;
  const settled = order.groups.length > 0 && owed === 0 && unassigned === 0;
  const progress = order.amount ? Math.min(100, (paid / order.amount) * 100) : 0;

  let borderColor = T.border, borderWidth = 1;
  if (order.urgency === 'chase') { borderColor = T.chase; borderWidth = 2; }
  else if (order.urgency === 'urgent') { borderColor = T.urgent; borderWidth = 2; }
  else if (age.tint) { borderColor = age.tint; borderWidth = 1; }

  return (
    <div className="bubble" style={{ animationDelay: `${delay}s` }}>
      <div onClick={onToggle} style={{
        background: T.surface, border: `${borderWidth}px solid ${borderColor}`,
        borderRadius: 12, padding: 14, cursor: 'pointer',
        boxShadow: order.urgency === 'chase' ? `0 0 0 1px ${T.chase}33, 0 4px 16px -4px ${T.chase}55` : order.urgency === 'urgent' ? `0 0 0 1px ${T.urgent}33` : 'none',
        transition: 'all 0.2s',
      }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 10 }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 6, flexWrap: 'wrap' }}>
              <span style={{ fontSize: 22, fontFamily: 'JetBrains Mono, monospace', fontWeight: 500, color: T.text }}>{fmt(order.amount)}</span>
              <span style={{ fontSize: 12, color: T.text3 }}>{order.currency}</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 6, flexWrap: 'wrap' }}>
              {order.payeeType === 'qr' ? (
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '2px 7px', background: T.surface3, border: `1px solid ${T.borderStrong}`, borderRadius: 4, fontSize: 11, color: T.text2 }}>
                  <QrCode size={11} /> 二维码收款
                </span>
              ) : (
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '2px 7px', background: T.surface3, border: `1px solid ${T.borderStrong}`, borderRadius: 4, fontSize: 11, color: T.text2, fontFamily: 'JetBrains Mono, monospace' }}>
                  <Building2 size={11} /> {(order.payeeName || order.payeeBank || order.payeeAccount) ? '···' : '银行'}
                </span>
              )}
            </div>
          </div>
          <div style={{ textAlign: 'right', display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4 }}>
            {order.urgency === 'urgent' && <Badge color={T.urgent} icon={<Zap size={10} />}>加急</Badge>}
            {order.urgency === 'chase' && <Badge color={T.chase} icon={<Bell size={10} />}>催单</Badge>}
            {settled && <Badge color={T.success} icon={<Check size={10} />}>已结</Badge>}
            <div style={{ display: 'flex', alignItems: 'center', gap: 3, fontSize: 10, color: age.tint || T.text3, fontFamily: 'JetBrains Mono, monospace' }}>
              <Clock size={9} /> {age.label}
            </div>
          </div>
        </div>

        {unassigned > 0 && (
          <div style={{
            display: 'flex', alignItems: 'center', justifyContent: 'space-between',
            padding: '7px 11px', marginBottom: order.groups.length > 0 ? 8 : 0,
            background: `linear-gradient(90deg, ${T.warn}22 0%, ${T.warn}11 100%)`,
            border: `1px solid ${T.warn}55`, borderRadius: 6,
          }}>
            <span style={{ fontSize: 11, color: T.warn, letterSpacing: '0.1em', textTransform: 'uppercase', fontFamily: 'JetBrains Mono, monospace', fontWeight: 600 }}>
              ⚠ 未安排
            </span>
            <span style={{ fontSize: 14, color: T.warn, fontFamily: 'JetBrains Mono, monospace', fontWeight: 600 }}>
              {fmt(unassigned)}
            </span>
          </div>
        )}
        {order.groups.length > 0 && (
          <>
            <div style={{ height: 3, background: T.ink, borderRadius: 2, overflow: 'hidden', marginBottom: 6 }}>
              <div style={{ height: '100%', width: `${progress}%`, background: settled ? T.success : T.accent, transition: 'width 0.3s' }} />
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, fontFamily: 'JetBrains Mono, monospace', color: T.text3 }}>
              <span>{order.groups.length} 组 · 收 {fmt(paid)}</span>
              <span style={{ color: owed > 0 ? T.danger : T.success }}>
                {owed > 0 ? `欠 ${fmt(owed)}` : '已收齐'}
              </span>
            </div>
          </>
        )}
      </div>

      {isOpen && (
        <div className="branch" style={{ marginLeft: 16, paddingLeft: 12, borderLeft: `1px solid ${T.border}`, marginTop: 6, paddingTop: 6 }}>
          <div style={{ background: T.ink, border: `1px solid ${T.border}`, borderRadius: 8, padding: 12, marginBottom: 10 }}>
            <div style={{ fontSize: 10, color: T.text3, letterSpacing: '0.15em', textTransform: 'uppercase', marginBottom: 8, fontFamily: 'JetBrains Mono, monospace' }}>收款方式</div>
            {order.payeeType === 'qr' ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: T.text2, fontSize: 13 }}>
                <QrCode size={16} color={T.accent} /> 二维码收款 (扫码)
                {order.note && <span style={{ color: T.text3, fontStyle: 'italic' }}>· {order.note}</span>}
              </div>
            ) : (
              <div style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: 13, color: T.text, lineHeight: 1.7 }}>
                {order.payeeName && <div>姓名: <span style={{ color: T.text2 }}>{order.payeeName}</span></div>}
                {order.payeeBank && <div>银行: <span style={{ color: T.text2 }}>{order.payeeBank}</span></div>}
                {order.payeeAccount && <div style={{ wordBreak: 'break-all' }}>账号: <span style={{ color: T.accent }}>{order.payeeAccount}</span></div>}
                {!order.payeeName && !order.payeeBank && !order.payeeAccount && <div style={{ color: T.text3, fontStyle: 'italic', fontFamily: 'Fraunces, serif' }}>未填写</div>}
              </div>
            )}
            {order.note && order.payeeType !== 'qr' && (
              <div style={{ fontSize: 12, color: T.text3, fontStyle: 'italic', marginTop: 8, paddingTop: 8, borderTop: `1px dashed ${T.border}` }}>{order.note}</div>
            )}
          </div>

          <div style={{ display: 'flex', gap: 5, marginBottom: 10, flexWrap: 'wrap' }}>
            <Btn variant="quiet" onClick={onAddGroup} style={{ padding: '6px 9px', fontSize: 11 }}><Plus size={11} style={{ verticalAlign: -2 }} /> 加组</Btn>
            {order.groups.length === 0 && <Btn variant="quiet" onClick={onEvenSplit} style={{ padding: '6px 9px', fontSize: 11 }}>平均分</Btn>}
            <Btn variant={order.urgency === 'urgent' ? 'primary' : 'ghost'} onClick={() => onSetUrgency(order.urgency === 'urgent' ? 'normal' : 'urgent')} style={{ padding: '6px 9px', fontSize: 11, ...(order.urgency === 'urgent' ? { background: T.urgent, color: T.ink } : {}) }}>
              <Zap size={11} style={{ verticalAlign: -2 }} /> 加急
            </Btn>
            <Btn variant={order.urgency === 'chase' ? 'primary' : 'ghost'} onClick={() => onSetUrgency(order.urgency === 'chase' ? 'normal' : 'chase')} style={{ padding: '6px 9px', fontSize: 11, ...(order.urgency === 'chase' ? { background: T.chase, color: T.text } : {}) }}>
              <Bell size={11} style={{ verticalAlign: -2 }} /> 催单
            </Btn>
            <Btn variant="ghost" onClick={onEdit} style={{ padding: '6px 9px', fontSize: 11 }}><Edit3 size={11} /></Btn>
            <Btn variant="danger" onClick={onDelete} style={{ padding: '6px 9px', fontSize: 11 }}><Trash2 size={11} /></Btn>
          </div>

          {order.groups.length === 0 ? (
            <div style={{ fontSize: 12, color: T.text3, padding: '14px 8px', fontStyle: 'italic' }}>尚未分组</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {order.groups.map((g, i) => (
                <GroupNode key={g.id} group={g} isOpen={expandedGroup === g.id} delay={i * 0.02}
                  onToggle={() => setExpandedGroup(expandedGroup === g.id ? null : g.id)}
                  onEdit={() => onEditGroup(g)} onDelete={() => onDeleteGroup(g.id)}
                  onAddPayment={() => onAddPayment(g)} onDeletePayment={(pid) => onDeletePayment(g.id, pid)}
                />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function GroupNode({ group, isOpen, delay, onToggle, onEdit, onDelete, onAddPayment, onDeletePayment }) {
  const paid = sumPaid(group);
  const remain = group.assigned - paid;
  const settled = remain <= 0 && group.assigned > 0;
  const progress = group.assigned ? Math.min(100, (paid / group.assigned) * 100) : 0;

  return (
    <div className="bubble" style={{ animationDelay: `${delay}s` }}>
      <div onClick={onToggle} style={{ background: T.surface, border: `1px solid ${settled ? T.success + '55' : T.border}`, borderRadius: 8, padding: '11px 13px', cursor: 'pointer' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <div style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: 14, color: T.text, fontWeight: 500 }}>{group.groupId}</div>
            {settled && <Check size={12} color={T.success} />}
          </div>
          <div style={{ textAlign: 'right' }}>
            <div style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: 13, color: remain > 0 ? T.danger : T.success, fontWeight: 500 }}>{remain > 0 ? `欠 ${fmt(remain)}` : '✓'}</div>
            <div style={{ fontSize: 10, color: T.text3, fontFamily: 'JetBrains Mono, monospace', marginTop: 1 }}>{fmt(paid)} / {fmt(group.assigned)}</div>
          </div>
        </div>
        <div style={{ height: 2, background: T.ink, borderRadius: 1, overflow: 'hidden' }}>
          <div style={{ height: '100%', width: `${progress}%`, background: settled ? T.success : T.accent, transition: 'width 0.3s' }} />
        </div>
        {group.note && <div style={{ fontSize: 11, color: T.text3, marginTop: 6, fontStyle: 'italic' }}>{group.note}</div>}
      </div>

      {isOpen && (
        <div className="branch" style={{ background: T.ink, borderRadius: 8, padding: 10, marginTop: 4, marginLeft: 8, border: `1px solid ${T.border}` }}>
          {(group.payments || []).length === 0 ? (
            <div style={{ fontSize: 11, color: T.text3, textAlign: 'center', padding: 6, fontStyle: 'italic' }}>尚无到账记录</div>
          ) : (
            <div style={{ marginBottom: 8 }}>
              {(group.payments || []).map(p => (
                <div key={p.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '6px 0', borderBottom: `1px solid ${T.border}` }}>
                  <div>
                    <div style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: 13, color: T.success }}>+{fmt(p.amount)}</div>
                    {p.note && <div style={{ fontSize: 10, color: T.text3, marginTop: 1 }}>{p.note}</div>}
                    <div style={{ fontSize: 9, color: T.text3, fontFamily: 'JetBrains Mono, monospace', marginTop: 1 }}>
                      {new Date(p.t).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })}
                    </div>
                  </div>
                  <button onClick={(e) => { e.stopPropagation(); onDeletePayment(p.id); }} style={{ background: 'transparent', border: 'none', color: T.text3, cursor: 'pointer', padding: 4 }}><X size={13} /></button>
                </div>
              ))}
            </div>
          )}
          <div style={{ display: 'flex', gap: 5 }}>
            <Btn variant="primary" onClick={(e) => { e.stopPropagation(); onAddPayment(); }} style={{ flex: 1, padding: '9px', fontSize: 12 }}>+ 记到账</Btn>
            <Btn variant="ghost" onClick={(e) => { e.stopPropagation(); onEdit(); }} style={{ padding: '9px 11px', fontSize: 12 }}><Edit3 size={12} /></Btn>
            <Btn variant="danger" onClick={(e) => { e.stopPropagation(); onDelete(); }} style={{ padding: '9px 11px', fontSize: 12 }}><Trash2 size={12} /></Btn>
          </div>
        </div>
      )}
    </div>
  );
}

function Modal({ children, onClose }) {
  return (
    <div className="scrim" onClick={onClose} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(4px)', zIndex: 50, display: 'flex', alignItems: 'flex-end', justifyContent: 'center' }}>
      <div className="sheet" onClick={(e) => e.stopPropagation()} style={{ width: '100%', maxWidth: 540, background: T.surface, borderTop: `1px solid ${T.borderStrong}`, borderTopLeftRadius: 16, borderTopRightRadius: 16, padding: 22, paddingBottom: 32, maxHeight: '90vh', overflowY: 'auto' }}>
        <div style={{ width: 36, height: 4, background: T.border, borderRadius: 2, margin: '0 auto 18px' }} />
        {children}
      </div>
    </div>
  );
}

function MasterForm({ initial, onSave }) {
  const [masterId, setMasterId] = useState(initial?.masterId || '');
  const [note, setNote] = useState(initial?.note || '');
  const [err, setErr] = useState('');
  return (
    <div>
      <h2 style={{ margin: '0 0 18px', fontSize: 22, fontStyle: 'italic', fontWeight: 500 }}>{initial ? '修改群主' : '新群主 (发起人)'}</h2>
      <Field label="群主 ID">
        <input style={inputStyle} value={masterId} onChange={(e) => { setMasterId(e.target.value); setErr(''); }} placeholder="A1001" autoFocus />
      </Field>
      <Field label="备注 (可选)">
        <textarea style={{ ...inputStyle, fontFamily: 'Fraunces, serif', minHeight: 60, resize: 'vertical' }} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
      {err && <div style={{ color: T.danger, fontSize: 13, marginBottom: 10, fontStyle: 'italic' }}>⚠ {err}</div>}
      <Btn variant="primary" onClick={() => {
        if (!masterId.trim()) { setErr('请填群主 ID'); return; }
        onSave({ masterId: masterId.trim(), note: note.trim() });
      }} style={{ width: '100%', padding: '14px', fontSize: 15 }}>{initial ? '保存' : '建立'}</Btn>
    </div>
  );
}

function OrderForm({ initial, onSave }) {
  const [amountStr, setAmountStr] = useState(initial ? fmt(initial.amount) : '');
  const [currency, setCurrency] = useState(initial?.currency || '元');
  const [payeeType, setPayeeType] = useState(initial?.payeeType || 'bank');
  const [payeeName, setPayeeName] = useState(initial?.payeeName || '');
  const [payeeBank, setPayeeBank] = useState(initial?.payeeBank || '');
  const [payeeAccount, setPayeeAccount] = useState(initial?.payeeAccount || '');
  const [note, setNote] = useState(initial?.note || '');
  const [err, setErr] = useState('');
  const amount = parseAmount(amountStr);
  return (
    <div>
      <h2 style={{ margin: '0 0 18px', fontSize: 22, fontStyle: 'italic', fontWeight: 500 }}>{initial ? '修改订单' : '新订单'}</h2>
      <Field label="金额" hint={amount ? `= ${fmt(amount)} ${currency}` : '可输 99.99万 / 1.5亿 / 50k'}>
        <input style={inputStyle} value={amountStr} onChange={(e) => setAmountStr(e.target.value)} placeholder="" inputMode="decimal" autoFocus />
      </Field>
      <Field label="货币 / 单位">
        <input style={inputStyle} value={currency} onChange={(e) => setCurrency(e.target.value)} placeholder="元 / RMB / 金币" />
      </Field>
      <Field label="收款方式">
        <div style={{ display: 'flex', gap: 6 }}>
          <button onClick={() => setPayeeType('bank')} style={{ flex: 1, padding: '11px', borderRadius: 6, cursor: 'pointer', background: payeeType === 'bank' ? T.accent : 'transparent', color: payeeType === 'bank' ? T.ink : T.text2, border: `1px solid ${payeeType === 'bank' ? T.accent : T.border}`, fontFamily: 'Fraunces, serif', fontSize: 14, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}><Building2 size={14} /> 银行 / 账号</button>
          <button onClick={() => setPayeeType('qr')} style={{ flex: 1, padding: '11px', borderRadius: 6, cursor: 'pointer', background: payeeType === 'qr' ? T.accent : 'transparent', color: payeeType === 'qr' ? T.ink : T.text2, border: `1px solid ${payeeType === 'qr' ? T.accent : T.border}`, fontFamily: 'Fraunces, serif', fontSize: 14, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}><QrCode size={14} /> 二维码</button>
        </div>
      </Field>
      {payeeType === 'bank' ? (
        <>
          <Field label="姓名 (可选)"><input style={inputStyle} value={payeeName} onChange={(e) => setPayeeName(e.target.value)} placeholder="…" /></Field>
          <Field label="银行 (可选)"><input style={inputStyle} value={payeeBank} onChange={(e) => setPayeeBank(e.target.value)} placeholder="…" /></Field>
          <Field label="账号 (可只填几位号码)"><input style={inputStyle} value={payeeAccount} onChange={(e) => setPayeeAccount(e.target.value)} placeholder="" /></Field>
        </>
      ) : (
        <div style={{ padding: 14, background: T.ink, border: `1px dashed ${T.border}`, borderRadius: 8, textAlign: 'center', color: T.text3, marginBottom: 16, fontSize: 13 }}>
          <QrCode size={32} style={{ opacity: 0.6, marginBottom: 6 }} />
          <div>使用二维码扫码收款</div>
          <div style={{ fontSize: 11, marginTop: 4, fontStyle: 'italic' }}>(无需填写账号信息)</div>
        </div>
      )}
      <Field label="备注 (可选)"><textarea style={{ ...inputStyle, fontFamily: 'Fraunces, serif', minHeight: 50, resize: 'vertical' }} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      {err && <div style={{ color: T.danger, fontSize: 13, marginBottom: 10, fontStyle: 'italic' }}>⚠ {err}</div>}
      <Btn variant="primary" onClick={() => {
        if (!amount) { setErr('请填金额'); return; }
        onSave({ amount, currency: currency.trim() || '元', payeeType, payeeName: payeeName.trim(), payeeBank: payeeBank.trim(), payeeAccount: payeeAccount.trim(), note: note.trim() });
      }} style={{ width: '100%', padding: '14px', fontSize: 15 }}>{initial ? '保存' : '建立订单'}</Btn>
    </div>
  );
}

function GroupForm({ initial, onSave }) {
  const [groupId, setGroupId] = useState(initial?.groupId || '');
  const [amountStr, setAmountStr] = useState(initial ? fmt(initial.assigned) : '');
  const [note, setNote] = useState(initial?.note || '');
  const [err, setErr] = useState('');
  const amount = parseAmount(amountStr);
  return (
    <div>
      <h2 style={{ margin: '0 0 18px', fontSize: 22, fontStyle: 'italic', fontWeight: 500 }}>{initial ? '修改分组' : '新分组'}</h2>
      <Field label="分组 ID"><input style={inputStyle} value={groupId} onChange={(e) => { setGroupId(e.target.value); setErr(''); }} placeholder="1002" autoFocus /></Field>
      <Field label="分配金额" hint={amount ? `= ${fmt(amount)}` : '可输 22.22万'}>
        <input style={inputStyle} value={amountStr} onChange={(e) => { setAmountStr(e.target.value); setErr(''); }} placeholder="" inputMode="decimal" />
      </Field>
      <Field label="备注 (可选)"><input style={inputStyle} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      {err && <div style={{ color: T.danger, fontSize: 13, marginBottom: 10, fontStyle: 'italic' }}>⚠ {err}</div>}
      <Btn variant="primary" onClick={() => {
        if (!groupId.trim() || !amount) { setErr('请填分组 ID 和金额'); return; }
        onSave({ groupId: groupId.trim(), assigned: amount, note: note.trim() });
      }} style={{ width: '100%', padding: '14px', fontSize: 15 }}>{initial ? '保存' : '加入'}</Btn>
    </div>
  );
}

function PaymentForm({ group, onSave }) {
  const [amountStr, setAmountStr] = useState('');
  const [note, setNote] = useState('');
  const [err, setErr] = useState('');
  const amount = parseAmount(amountStr);
  const owed = group.assigned - sumPaid(group);
  return (
    <div>
      <h2 style={{ margin: '0 0 6px', fontSize: 22, fontStyle: 'italic', fontWeight: 500 }}>记一笔到账</h2>
      <div style={{ fontSize: 13, color: T.text2, marginBottom: 18, fontFamily: 'JetBrains Mono, monospace' }}>
        来自 <span style={{ color: T.accent }}>{group.groupId}</span> · 还欠 <span style={{ color: T.danger }}>{fmt(owed)}</span>
      </div>
      <Field label="到账金额" hint={amount ? `= ${fmt(amount)}` : '可输 5千 / 5k'}>
        <input style={inputStyle} value={amountStr} onChange={(e) => { setAmountStr(e.target.value); setErr(''); }} placeholder="" inputMode="decimal" autoFocus />
      </Field>
      <div style={{ display: 'flex', gap: 6, marginBottom: 16, flexWrap: 'wrap' }}>
        {[owed * 0.25, owed * 0.5, owed].filter(v => v > 0).map((v, i) => (
          <button key={i} onClick={() => setAmountStr(String(Math.round(v * 100) / 100))} style={{ background: T.surface3, border: `1px solid ${T.border}`, color: T.text2, padding: '6px 10px', borderRadius: 4, fontSize: 11, fontFamily: 'JetBrains Mono, monospace', cursor: 'pointer' }}>
            {['¼', '½', '全'][i]} {fmt(Math.round(v * 100) / 100)}
          </button>
        ))}
      </div>
      <Field label="备注 (可选)"><input style={inputStyle} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      {err && <div style={{ color: T.danger, fontSize: 13, marginBottom: 10, fontStyle: 'italic' }}>⚠ {err}</div>}
      <Btn variant="primary" onClick={() => {
        if (!amount) { setErr('请填金额'); return; }
        onSave(amount, note.trim());
      }} style={{ width: '100%', padding: '14px', fontSize: 15 }}>记录</Btn>
    </div>
  );
}

function EvenSplitForm({ onSave }) {
  const [n, setN] = useState(3);
  return (
    <div>
      <h2 style={{ margin: '0 0 6px', fontSize: 22, fontStyle: 'italic', fontWeight: 500 }}>平均分配</h2>
      <div style={{ fontSize: 13, color: T.text2, marginBottom: 18 }}>按群主 ID 顺位生成 (1001 → 1002, 1003…)</div>
      <Field label="分组数量">
        <input style={inputStyle} type="number" min="2" max="20" value={n} onChange={(e) => setN(parseInt(e.target.value) || 2)} autoFocus />
      </Field>
      <Btn variant="primary" onClick={() => onSave(n)} style={{ width: '100%', padding: '14px', fontSize: 15 }}>生成 {n} 组</Btn>
    </div>
  );
}
