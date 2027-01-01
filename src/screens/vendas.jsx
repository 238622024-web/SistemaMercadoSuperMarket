import { useCallback, useContext, useEffect, useMemo, useState } from 'react';
import pageCss from '../../ProjetoSuperMarket/vendas/style.css?inline';
import salesCss from './vendas.css?inline';
import sidebarCss from "../../ProjetoSuperMarket/sidebar.css?inline";
import Sidebar from "../Sidebar.jsx";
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
const currency = (value) => Number(value || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const formatSaleDate = (value) => new Date(value).toLocaleString('pt-BR');
const saleStatusLabels = {
  pending_payment: 'Aguardando Pix',
  completed: 'Concluída',
  cancelled: 'Cancelada',
  returned: 'Devolvida'
};

function getReversal(sale) {
  const reversal = sale.pdv_sale_reversals;
  return Array.isArray(reversal) ? reversal[0] || null : reversal || null;
}

export default function vendasScreen() {
  const { userProfile } = useContext(AuthContext);
  const [sales, setSales] = useState([]);
  const [search, setSearch] = useState('');
  const [payment, setPayment] = useState('');
  const [period, setPeriod] = useState('7d');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [reversalForm, setReversalForm] = useState(null);
  const [reversalError, setReversalError] = useState('');
  const [savingReversal, setSavingReversal] = useState(false);
  const [confirmingRefundId, setConfirmingRefundId] = useState(null);
  const isAdmin = userProfile?.role === 'admin';

  const loadSales = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await authorizedFetch('/api/pdv/sales');
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Não foi possível carregar o histórico de vendas.');
      setSales(Array.isArray(result.data) ? result.data : []);
    } catch (failure) {
      setError(failure.message || 'Não foi possível carregar o histórico de vendas.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSales();
  }, [loadSales]);

  const filteredSales = useMemo(() => {
    const now = new Date();
    let startDate = null;
    if (period === 'today') startDate = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    if (period === '7d') startDate = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    if (period === '30d') startDate = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    if (period === 'month') startDate = new Date(now.getFullYear(), now.getMonth(), 1);
    const term = search.trim().toLocaleLowerCase('pt-BR');

    return sales.filter((sale) => {
      const matchesPeriod = !startDate || new Date(sale.created_at) >= startDate;
      const matchesPayment = !payment || sale.payment_method === payment;
      const matchesSearch = !term || `${sale.sale_number} ${sale.operator_name} ${paymentLabels[sale.payment_method] || sale.payment_method}`
        .toLocaleLowerCase('pt-BR').includes(term);
      return matchesPeriod && matchesPayment && matchesSearch;
    });
  }, [payment, period, sales, search]);

  const completedSales = filteredSales.filter((sale) => sale.status === 'completed');
  const completedTotal = completedSales.reduce((sum, sale) => sum + Number(sale.total || 0), 0);
  const average = completedSales.length ? completedTotal / completedSales.length : 0;
  const soldUnits = completedSales.reduce((sum, sale) =>
    sum + (sale.pdv_sale_items || []).reduce((itemSum, item) => itemSum + Number(item.quantity || 0), 0), 0);
  const openReversalForm = (sale, operation) => {
    setReversalError('');
    setReversalForm({ sale, operation });
  };

  const submitReversal = async (event) => {
    event.preventDefault();
    if (!reversalForm || savingReversal) return;
    const reason = String(new FormData(event.currentTarget).get('reason') || '').trim();
    setSavingReversal(true);
    setReversalError('');
    try {
      const response = await authorizedFetch(`/api/pdv/sales/${reversalForm.sale.id}/reverse`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ operation: reversalForm.operation, reason })
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || 'Não foi possível registrar a operação.');
      setReversalForm(null);
      const operationLabel = reversalForm.operation === 'cancelled' ? 'Venda cancelada.' : 'Devolução total registrada.';
      setNotice(Number(reversalForm.sale.total) > 0
        ? `${operationLabel} O estoque foi reposto e o reembolso ficou pendente.`
        : `${operationLabel} O estoque foi reposto; não há valor a reembolsar.`);
      await loadSales();
    } catch (failure) {
      setReversalError(failure.message || 'Não foi possível registrar a operação.');
    } finally {
      setSavingReversal(false);
    }
  };

  const confirmRefund = async (sale, reversal) => {
    if (!window.confirm(`Confirma que o reembolso de ${currency(reversal.refund_amount)} foi feito fora do sistema ao cliente?`)) return;
    setConfirmingRefundId(sale.id);
    setNotice('');
    try {
      const response = await authorizedFetch(`/api/pdv/sales/${sale.id}/refund`, { method: 'PATCH' });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || 'Não foi possível confirmar o reembolso.');
      setNotice('Reembolso marcado como concluído.');
      await loadSales();
    } catch (failure) {
      setError(failure.message || 'Não foi possível confirmar o reembolso.');
    } finally {
      setConfirmingRefundId(null);
    }
  };

  return <><style>{pageCss}</style><style>{salesCss}</style><style>{sidebarCss}</style><div className="legacy-screen">
    <div className="app">
      <Sidebar />
      <div className="mobile-overlay" id="overlay"></div>
      <main className="main" id="main">
        <header className="header">
          <div className="header-left">
            <button className="menu-toggle" data-legacy-action="toggleSidebar()" aria-label="Abrir menu">
              <svg viewBox="0 0 24 24">
                <path d="M3 18h18v-2H3v2zm0-5h18v-2H3v2zm0-7v2h18V6H3z"></path>
              </svg>
            </button>
            <h1 className="header-title">Histórico de Vendas</h1>
          </div>
        </header>
        <section className="page-content">
          <div className="breadcrumb">
            <a href="/dashboard">Início</a><span>/</span><a href="/pdv">Vendas</a><span>/</span><span>Histórico</span>
          </div>
          <div className="page-intro">
            <h2>Histórico de vendas</h2>
            <p>
              Consulte, filtre e acompanhe todas as vendas realizadas no
              sistema.
            </p>
          </div>
          <div className="toolbar">
            <div className="field">
              <label htmlFor="period">Período</label><select id="period" value={period} onChange={(event) => setPeriod(event.target.value)}>
                <option value="today">Hoje</option>
                <option value="7d">Últimos 7 dias</option>
                <option value="30d">Últimos 30 dias</option>
                <option value="month">Este mês</option>
                <option value="all">Todo o período</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="search">Buscar venda</label><input id="search" type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Código ou operador" />
            </div>
            <div className="field">
              <label htmlFor="payment">Pagamento</label><select id="payment" value={payment} onChange={(event) => setPayment(event.target.value)}>
                <option value="">Todos</option>
                {Object.entries(paymentLabels).map(([value, label]) => <option value={value} key={value}>{label}</option>)}
              </select>
            </div>
            <button className="button" type="button" onClick={() => void loadSales()} disabled={loading}>
              <svg viewBox="0 0 24 24">
                <path d="M9.5 3a6.5 6.5 0 0 0 0 13c1.61 0 3.09-.59 4.23-1.57L19.29 20 20.7 18.59l-5.98-5.98A6.47 6.47 0 0 0 16 9.5 6.5 6.5 0 0 0 9.5 3zm0 2a4.5 4.5 0 1 1 0 9 4.5 4.5 0 0 1 0-9z"></path></svg>Atualizar</button><button className="button secondary" type="button" data-legacy-action="window.print()">
              Exportar
            </button>
          </div>
          {notice && <p className="sales-action-notice" role="status">{notice}</p>}
          <div className="stats">
            <div className="stat">
              <div className="stat-label">Vendas concluídas</div>
              <div className="stat-value" id="salesCount">{loading ? '—' : completedSales.length}</div>
              <div className="stat-meta">Não inclui cancelamentos nem devoluções</div>
            </div>
            <div className="stat">
              <div className="stat-label">Faturamento</div>
              <div className="stat-value">{loading ? '—' : currency(completedTotal)}</div>
              <div className="stat-meta">Total das vendas concluídas</div>
            </div>
            <div className="stat">
              <div className="stat-label">Ticket médio</div>
              <div className="stat-value">{loading ? '—' : currency(average)}</div>
              <div className="stat-meta neutral">Média por venda</div>
            </div>
            <div className="stat">
              <div className="stat-label">Itens vendidos</div>
              <div className="stat-value">{loading ? '—' : soldUnits.toLocaleString('pt-BR', { maximumFractionDigits: 3 })}</div>
              <div className="stat-meta neutral">Quantidade total no período</div>
            </div>
          </div>
          <div className="panel">
            <div className="panel-head">
              <div>
                <div className="panel-title">Vendas realizadas</div>
                <div className="panel-caption">
                  {loading ? 'Carregando vendas...' : `${filteredSales.length} registros encontrados`}
                </div>
              </div>
              <button className="button secondary" type="button" onClick={() => void loadSales()} disabled={loading}>Atualizar lista</button>
            </div>
            {error && <p className="sales-load-error" role="alert">{error}</p>}
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Venda</th>
                    <th>Data e hora</th>
                    <th>Operador / Caixa</th>
                    <th>Pagamento</th>
                    <th>Valor</th>
                    <th>Status</th>
                    <th>Detalhes / ações</th>
                  </tr>
                </thead>
                <tbody id="salesTable">
                  {loading ? <tr><td colSpan="7" role="status">Carregando vendas...</td></tr> :
                    filteredSales.length ? filteredSales.map((sale) => (
                      <tr key={sale.id}>
                        <td><strong>#{sale.sale_number}</strong></td>
                        <td>{formatSaleDate(sale.created_at)}</td>
                        <td>{sale.operator_name} · Caixa {sale.register_number}</td>
                        <td className="payment">{paymentLabels[sale.payment_method] || sale.payment_method}</td>
                        <td><strong>{currency(sale.total)}</strong></td>
                        <td>
                          <span className={`status sale-status sale-status-${sale.status}`}>{saleStatusLabels[sale.status] || sale.status}</span>
                          {getReversal(sale)?.refund_amount > 0 && <span className={`sale-refund-status ${getReversal(sale).refund_status}`}>
                            Reembolso {getReversal(sale).refund_status === 'completed' ? 'concluído' : 'pendente'}
                          </span>}
                          {getReversal(sale)?.reason && <span className="sale-reversal-reason">Motivo: {getReversal(sale).reason}</span>}
                        </td>
                        <td className="sale-row-actions">
                          <details className="sale-items-details">
                            <summary aria-label={`Ver itens da venda ${sale.sale_number}`}>›</summary>
                            <ul>{(sale.pdv_sale_items || []).map((item) => <li key={item.id}>{item.product_name} — {Number(item.quantity).toLocaleString('pt-BR', { maximumFractionDigits: 3 })} × {currency(item.unit_price)}</li>)}</ul>
                          </details>
                          {isAdmin && sale.status === 'completed' && <div className="sale-reversal-actions">
                            <button type="button" onClick={() => openReversalForm(sale, 'cancelled')}>Cancelar venda</button>
                            <button type="button" onClick={() => openReversalForm(sale, 'returned')}>Devolução total</button>
                          </div>}
                          {isAdmin && getReversal(sale)?.refund_status === 'pending' && <button
                            className="sale-confirm-refund"
                            type="button"
                            onClick={() => void confirmRefund(sale, getReversal(sale))}
                            disabled={confirmingRefundId !== null}
                          >
                            {confirmingRefundId === sale.id ? 'Confirmando…' : `Confirmar reembolso (${currency(getReversal(sale).refund_amount)})`}
                          </button>}
                        </td>
                      </tr>
                    )) : <tr><td colSpan="7">Nenhuma venda registrada para os filtros selecionados.</td></tr>}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      </main>
    </div>
    {reversalForm && <div className="sale-reversal-overlay" onMouseDown={(event) => {
      if (event.target === event.currentTarget && !savingReversal) setReversalForm(null);
    }}>
      <section className="sale-reversal-dialog" role="dialog" aria-modal="true" aria-labelledby="saleReversalTitle">
        <h2 id="saleReversalTitle">{reversalForm.operation === 'cancelled' ? 'Cancelar venda' : 'Registrar devolução total'}</h2>
        <p>Venda <strong>#{reversalForm.sale.sale_number}</strong> · {currency(reversalForm.sale.total)}</p>
        <p>O estoque dos itens será reposto. {Number(reversalForm.sale.total) > 0
          ? `O reembolso de ${currency(reversalForm.sale.total)} não é enviado automaticamente: faça-o fora do sistema pelo meio original (${paymentLabels[reversalForm.sale.payment_method]}) e depois confirme no histórico.`
          : 'Esta venda tem valor zero, então não há reembolso a fazer.'}</p>
        <form onSubmit={submitReversal}>
          <label htmlFor="saleReversalReason">Motivo *</label>
          <textarea id="saleReversalReason" name="reason" minLength="3" maxLength="500" required placeholder="Descreva o motivo do cancelamento ou devolução" />
          {reversalError && <p className="sales-load-error" role="alert">{reversalError}</p>}
          <div className="sale-reversal-dialog-actions">
            <button type="button" className="button secondary" onClick={() => setReversalForm(null)} disabled={savingReversal}>Voltar</button>
            <button type="submit" className="button sale-reversal-submit" disabled={savingReversal}>
              {savingReversal ? 'Salvando…' : 'Confirmar operação'}
            </button>
          </div>
        </form>
      </section>
    </div>}
  </div></>;
}
