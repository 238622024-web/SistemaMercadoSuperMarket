import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import pageCss from '../../ProjetoSuperMarket/caixa/style.css?inline';
import sidebarCss from '../../ProjetoSuperMarket/sidebar.css?inline';
import cashCss from './caixa.css?inline';
import Sidebar from '../Sidebar.jsx';
import { authorizedFetch } from '../auth.js';
import { AuthContext } from '../authContext.js';

const paymentLabels = {
  money: 'Dinheiro',
  debit: 'Cartão de débito',
  credit: 'Cartão de crédito',
  pix: 'PIX',
  elo_meal: 'Elo Refeição',
  elo_food: 'Elo Alimentação'
};

const currency = (value) => Number(value || 0).toLocaleString('pt-BR', {
  style: 'currency',
  currency: 'BRL'
});

const localToday = () => {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};

const formatDateTime = (value) => new Date(value).toLocaleString('pt-BR', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit'
});

function getShiftTotals(shift) {
  const completedSales = (shift.pdv_sales || []).filter((sale) => sale.status === 'completed');
  const cashSales = completedSales
    .filter((sale) => sale.payment_method === 'money')
    .reduce((sum, sale) => sum + Number(sale.total || 0), 0);
  const otherSales = completedSales
    .filter((sale) => sale.payment_method !== 'money')
    .reduce((sum, sale) => sum + Number(sale.total || 0), 0);
  const cashIn = (shift.pdv_cash_movements || [])
    .filter((movement) => movement.movement_type === 'in')
    .reduce((sum, movement) => sum + Number(movement.amount || 0), 0);
  const cashOut = (shift.pdv_cash_movements || [])
    .filter((movement) => movement.movement_type === 'out')
    .reduce((sum, movement) => sum + Number(movement.amount || 0), 0);
  const expectedCash = Number(shift.opening_cash || 0) + cashSales + cashIn - cashOut;
  const countedCash = shift.closed_at ? Number(shift.closing_cash || 0) : null;

  return {
    completedSales,
    cashSales,
    otherSales,
    cashIn,
    cashOut,
    expectedCash,
    countedCash,
    difference: countedCash === null ? null : countedCash - expectedCash
  };
}

function getShiftEvents(shift) {
  const events = [
    {
      id: `${shift.id}-opening`,
      created_at: shift.opened_at,
      label: 'Fundo inicial',
      detail: 'Abertura do turno',
      amount: Number(shift.opening_cash || 0),
      kind: 'in',
      cash: true
    },
    ...(shift.pdv_sales || [])
      .filter((sale) => sale.status === 'completed')
      .map((sale) => ({
        id: `sale-${sale.id}`,
        created_at: sale.created_at,
        label: `Venda ${sale.sale_number || `#${sale.id}`}`,
        detail: paymentLabels[sale.payment_method] || sale.payment_method,
        amount: Number(sale.total || 0),
        kind: 'in',
        cash: sale.payment_method === 'money'
      })),
    ...(shift.pdv_cash_movements || []).map((movement) => ({
      id: `movement-${movement.id}`,
      created_at: movement.created_at,
      label: movement.movement_type === 'in' ? 'Entrada manual' : 'Sangria',
      detail: movement.description,
      amount: Number(movement.amount || 0),
      kind: movement.movement_type,
      cash: true
    }))
  ];
  return events.sort((left, right) => new Date(left.created_at) - new Date(right.created_at));
}

export default function CaixaScreen() {
  const { userProfile } = useContext(AuthContext);
  const isAdmin = userProfile?.role === 'admin';
  const [date, setDate] = useState(localToday);
  const [operator, setOperator] = useState('');
  const [shifts, setShifts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [activeAction, setActiveAction] = useState(null);
  const [actionError, setActionError] = useState('');
  const [saving, setSaving] = useState(false);
  const requestId = useRef(0);

  const loadShifts = useCallback(async () => {
    const activeRequest = ++requestId.current;
    setLoading(true);
    setError('');
    try {
      const query = new URLSearchParams({ date });
      const response = await authorizedFetch(`/api/pdv/cash-control?${query}`);
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Não foi possível carregar o controle de caixa.');
      if (activeRequest === requestId.current) setShifts(Array.isArray(result.data) ? result.data : []);
    } catch (failure) {
      if (activeRequest === requestId.current) {
        setShifts([]);
        setError(failure.message || 'Não foi possível carregar o controle de caixa.');
      }
    } finally {
      if (activeRequest === requestId.current) setLoading(false);
    }
  }, [date]);

  useEffect(() => {
    void loadShifts();
    return () => { requestId.current += 1; };
  }, [loadShifts]);

  const operators = useMemo(() => [...new Map(shifts.map((shift) => [
    shift.operator_id,
    { id: shift.operator_id, name: shift.operator_name }
  ])).values()], [shifts]);
  const filteredShifts = useMemo(
    () => shifts.filter((shift) => !operator || shift.operator_id === operator),
    [operator, shifts]
  );
  const summaries = useMemo(
    () => filteredShifts.map((shift) => ({ shift, totals: getShiftTotals(shift) })),
    [filteredShifts]
  );
  const openingTotal = summaries.reduce((sum, item) => sum + Number(item.shift.opening_cash || 0), 0);
  const cashSalesTotal = summaries.reduce((sum, item) => sum + item.totals.cashSales, 0);
  const cashOutTotal = summaries.reduce((sum, item) => sum + item.totals.cashOut, 0);
  const expectedCashTotal = summaries.reduce((sum, item) => sum + item.totals.expectedCash, 0);
  const closedSummaries = summaries.filter((item) => item.totals.countedCash !== null);
  const closingDifference = closedSummaries.reduce((sum, item) => sum + item.totals.difference, 0);

  const openAction = (type, shift) => {
    setActionError('');
    setActiveAction({ type, shift });
  };

  const submitAction = async (event) => {
    event.preventDefault();
    if (!activeAction || saving) return;
    const formData = new FormData(event.currentTarget);
    const amount = Number(formData.get('amount'));
    setSaving(true);
    setActionError('');
    try {
      const isMovement = activeAction.type === 'movement';
      const response = await authorizedFetch(
        isMovement
          ? `/api/pdv/shifts/${activeAction.shift.id}/movements`
          : `/api/pdv/shifts/${activeAction.shift.id}/close`,
        {
          method: isMovement ? 'POST' : 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(isMovement
            ? {
              movement_type: formData.get('movement_type'),
              amount,
              description: formData.get('description')
            }
            : { closingCash: amount })
        }
      );
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || 'Não foi possível registrar a operação.');
      setActiveAction(null);
      setNotice(isMovement ? 'Movimentação registrada no turno.' : 'Caixa fechado e valor contado registrado.');
      await loadShifts();
    } catch (failure) {
      setActionError(failure.message || 'Não foi possível registrar a operação.');
    } finally {
      setSaving(false);
    }
  };

  return <><style>{pageCss}</style><style>{sidebarCss}</style><style>{cashCss}</style><div className="legacy-screen cash-control-screen">
    <Sidebar />
    <div className="overlay" id="overlay"></div>
    <main className="main" id="main">
      <header className="header">
        <div className="header-left">
          <button className="menu" data-legacy-action="toggleSidebar()" aria-label="Abrir menu">
            <svg viewBox="0 0 24 24"><path d="M3 18h18v-2H3v2zm0-5h18v-2H3v2zm0-7v2h18V6H3z"></path></svg>
          </button>
          <h1>Controle de Caixa</h1>
        </div>
      </header>
      <section className="content">
        <div className="crumb"><a href="/dashboard">Início</a><span>/</span><span>Financeiro</span><span>/</span><span>Controle de Caixa</span></div>
        <div className="intro">
          <h2>Controle de caixa</h2>
          <p>Consulte turnos do PDV, confira o dinheiro esperado e registre entradas e sangrias.</p>
        </div>
        <div className="toolbar">
          <div className="field">
            <label htmlFor="cashDate">Data de abertura</label>
            <input id="cashDate" type="date" value={date} onChange={(event) => setDate(event.target.value)} />
          </div>
          {isAdmin && <div className="field">
            <label htmlFor="cashOperator">Operador</label>
            <select id="cashOperator" value={operator} onChange={(event) => setOperator(event.target.value)}>
              <option value="">Todos os operadores</option>
              {operators.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}
            </select>
          </div>}
          <button className="button" type="button" onClick={() => void loadShifts()} disabled={loading}>
            {loading ? 'Carregando…' : 'Atualizar'}
          </button>
          <button className="button secondary" type="button" onClick={() => window.print()} disabled={!filteredShifts.length}>
            Exportar
          </button>
        </div>
        {notice && <div className="cash-notice" role="status">{notice}</div>}
        {error && <div className="cash-error" role="alert">{error}</div>}
        <div className="stats">
          <div className="stat"><div className="label">Fundo inicial</div><div className="value">{loading ? '—' : currency(openingTotal)}</div><div className="meta">{filteredShifts.length} turno{filteredShifts.length === 1 ? '' : 's'} no dia</div></div>
          <div className="stat"><div className="label">Vendas em dinheiro</div><div className="value">{loading ? '—' : currency(cashSalesTotal)}</div><div className="meta">Somente vendas concluídas em dinheiro</div></div>
          <div className="stat"><div className="label">Sangrias</div><div className="value">{loading ? '—' : currency(cashOutTotal)}</div><div className="meta red">Saídas manuais registradas</div></div>
          <div className="stat"><div className="label">Dinheiro esperado</div><div className="value">{loading ? '—' : currency(expectedCashTotal)}</div><div className="meta">Fundos + vendas em dinheiro + entradas − sangrias</div></div>
        </div>
        <div className="panel cash-shifts-panel">
          <div className="cash-panel-heading">
            <div><h3>Turnos e conferência</h3><p>Diferença = valor contado no fechamento menos dinheiro esperado.</p></div>
            <strong>{loading ? 'Carregando…' : `${filteredShifts.length} turno${filteredShifts.length === 1 ? '' : 's'}`}</strong>
          </div>
          {closedSummaries.length > 0 && <div className={`cash-reconciliation${Math.abs(closingDifference) > 0.009 ? ' mismatch' : ''}`}>
            Diferença total dos caixas fechados: <strong>{currency(closingDifference)}</strong>
          </div>}
          {loading ? <div className="cash-empty" role="status">Carregando turnos…</div>
            : filteredShifts.length ? <div className="cash-shift-list">
              {summaries.map(({ shift, totals }) => <article className="cash-shift-card" key={shift.id}>
                <header className="cash-shift-head">
                  <div>
                    <h4>Caixa {shift.register_number} · {shift.operator_name}</h4>
                    <p>Aberto em {formatDateTime(shift.opened_at)}{shift.closed_at ? ` · Fechado em ${formatDateTime(shift.closed_at)}` : ''}</p>
                  </div>
                  <span className={`cash-shift-status${shift.closed_at ? ' closed' : ''}`}>{shift.closed_at ? 'Fechado' : 'Aberto'}</span>
                </header>
                <div className="cash-shift-metrics">
                  <div><span>Fundo inicial</span><strong>{currency(shift.opening_cash)}</strong></div>
                  <div><span>Vendas em dinheiro</span><strong>{currency(totals.cashSales)}</strong></div>
                  <div><span>Outras formas</span><strong>{currency(totals.otherSales)}</strong></div>
                  <div><span>Entradas manuais</span><strong>{currency(totals.cashIn)}</strong></div>
                  <div><span>Sangrias</span><strong>{currency(totals.cashOut)}</strong></div>
                  <div><span>Dinheiro esperado</span><strong>{currency(totals.expectedCash)}</strong></div>
                  {shift.closed_at && <div><span>Contado no fechamento</span><strong>{currency(totals.countedCash)}</strong></div>}
                  {shift.closed_at && <div className={Math.abs(totals.difference) > 0.009 ? 'difference mismatch' : 'difference'}>
                    <span>Diferença</span><strong>{currency(totals.difference)}</strong>
                  </div>}
                </div>
                <details className="cash-shift-details">
                  <summary>Ver movimentações ({totals.completedSales.length + (shift.pdv_cash_movements || []).length + 1})</summary>
                  <div className="cash-event-list">
                    {getShiftEvents(shift).map((event) => <div className="cash-event" key={event.id}>
                      <time>{formatDateTime(event.created_at)}</time>
                      <div><strong>{event.label}</strong><span>{event.detail}{event.cash ? ' · afeta o dinheiro físico' : ' · não compõe o dinheiro físico'}</span></div>
                      <strong className={event.kind === 'out' ? 'out' : event.cash ? 'in' : ''}>
                        {event.kind === 'out' ? '− ' : '+ '}{currency(event.amount)}
                      </strong>
                    </div>)}
                    {!totals.completedSales.length && !(shift.pdv_cash_movements || []).length && <p className="cash-empty">Sem vendas ou movimentações manuais além do fundo inicial.</p>}
                  </div>
                </details>
                {!shift.closed_at && shift.can_manage && <footer className="cash-shift-actions">
                  <button type="button" className="button secondary" onClick={() => openAction('movement', shift)}>+ Entrada ou sangria</button>
                  <button type="button" className="button" onClick={() => openAction('close', shift)}>Fechar caixa</button>
                </footer>}
              </article>)}
            </div> : <div className="cash-empty">
              <strong>Nenhum turno encontrado para esta data.</strong>
              <p>Abra um caixa no PDV para começar a registrar vendas e conferências.</p>
              <a className="button" href="/pdv">Abrir PDV</a>
            </div>}
        </div>
        {!loading && filteredShifts.length > 0 && <p className="cash-method-note">
          Vendas em PIX e cartão aparecem no resumo, mas não entram no dinheiro físico esperado. O PDV não registra o valor recebido em espécie nem o troco; o esperado considera o total da venda em dinheiro. A conferência usa o valor contado no fechamento.
        </p>}
      </section>
    </main>
    {activeAction && <div className="cash-modal-backdrop" onMouseDown={(event) => {
      if (event.target === event.currentTarget && !saving) setActiveAction(null);
    }}>
      <section className="cash-modal" role="dialog" aria-modal="true" aria-labelledby="cashActionTitle">
        <header><div>
          <span className="cash-eyebrow">CAIXA {activeAction.shift.register_number}</span>
          <h2 id="cashActionTitle">{activeAction.type === 'movement' ? 'Registrar movimentação' : 'Fechar caixa'}</h2>
        </div><button type="button" onClick={() => setActiveAction(null)} disabled={saving} aria-label="Fechar">×</button></header>
        <p>Operador: {activeAction.shift.operator_name}</p>
        {activeAction.type === 'close' && <p>Dinheiro esperado neste turno: <strong>{currency(getShiftTotals(activeAction.shift).expectedCash)}</strong>. Conte o dinheiro físico antes de informar o valor.</p>}
        <form onSubmit={submitAction}>
          {activeAction.type === 'movement' ? <>
            <label htmlFor="cashMovementType">Tipo</label>
            <select id="cashMovementType" name="movement_type" required defaultValue="out">
              <option value="out">Sangria / saída</option>
              <option value="in">Entrada de dinheiro</option>
            </select>
            <label htmlFor="cashMovementDescription">Descrição</label>
            <input id="cashMovementDescription" name="description" required minLength="3" maxLength="200" placeholder="Ex.: retirada para depósito" />
          </> : <label htmlFor="closingCash">Valor contado no fechamento (R$)</label>}
          <input id={activeAction.type === 'movement' ? 'cashMovementAmount' : 'closingCash'} name="amount" type="number" min={activeAction.type === 'movement' ? '0.01' : '0'} step="0.01" required />
          {actionError && <p className="cash-error" role="alert">{actionError}</p>}
          <footer>
            <button type="button" className="button secondary" onClick={() => setActiveAction(null)} disabled={saving}>Cancelar</button>
            <button type="submit" className="button" disabled={saving}>{saving ? 'Salvando…' : activeAction.type === 'movement' ? 'Registrar' : 'Confirmar fechamento'}</button>
          </footer>
        </form>
      </section>
    </div>}
  </div></>;
}
