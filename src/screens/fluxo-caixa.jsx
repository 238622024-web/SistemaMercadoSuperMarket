import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import pageCss from '../../ProjetoSuperMarket/fluxo-caixa/style.css?inline';
import sidebarCss from '../../ProjetoSuperMarket/sidebar.css?inline';
import flowCss from './fluxo-caixa.css?inline';
import Sidebar from '../Sidebar.jsx';
import { authorizedFetch } from '../auth.js';
import { AuthContext } from '../authContext.js';
import { supplierApi } from '../supplierApi.js';

const SALES_PAGE_SIZE = 200;
const DAY_MS = 24 * 60 * 60 * 1000;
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

const compactCurrency = (value) => Number(value || 0).toLocaleString('pt-BR', {
  style: 'currency',
  currency: 'BRL',
  notation: 'compact',
  maximumFractionDigits: 1
});

function getPeriodDates(period) {
  const endExclusive = new Date();
  endExclusive.setHours(0, 0, 0, 0);
  endExclusive.setDate(endExclusive.getDate() + 1);
  const currentStart = new Date(endExclusive);
  currentStart.setDate(currentStart.getDate() - period);
  return { currentStart, endExclusive, periodDays: period };
}

function parseLocalDate(value) {
  if (!value) return null;
  const [year, month, day] = String(value).slice(0, 10).split('-').map(Number);
  if (!year || !month || !day) return null;
  const parsed = new Date(year, month - 1, day);
  return parsed.getFullYear() === year && parsed.getMonth() === month - 1 && parsed.getDate() === day
    ? parsed
    : null;
}

async function fetchSales(from) {
  const sales = [];
  let offset = 0;
  while (true) {
    const query = new URLSearchParams({ from: from.toISOString(), offset: String(offset) });
    const response = await authorizedFetch(`/api/pdv/sales?${query}`);
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Não foi possível carregar as vendas do período.');
    const page = Array.isArray(result.data) ? result.data : [];
    sales.push(...page);
    if (page.length < SALES_PAGE_SIZE) return sales;
    offset += SALES_PAGE_SIZE;
  }
}

function calendarDayOffset(date, start) {
  return Math.round((
    Date.UTC(date.getFullYear(), date.getMonth(), date.getDate())
    - Date.UTC(start.getFullYear(), start.getMonth(), start.getDate())
  ) / DAY_MS);
}

function getBucketIndex(date, start, periodDays, bucketCount) {
  const bucketSize = periodDays / bucketCount;
  return Math.floor(calendarDayOffset(date, start) / bucketSize);
}

function getBucketLabels(period, bucketCount, start) {
  return Array.from({ length: bucketCount }, (_, index) => {
    if (period === 7) {
      const date = new Date(start);
      date.setDate(date.getDate() + index);
      return date.toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '');
    }
    const firstDay = Math.floor(index * period / bucketCount) + 1;
    const lastDay = Math.floor((index + 1) * period / bucketCount);
    return period === 30 ? `${firstDay}–${lastDay}` : `Sem. ${index + 1}`;
  });
}

export default function fluxo_caixaScreen() {
  const { userProfile } = useContext(AuthContext);
  const isAdmin = userProfile?.role === 'admin';
  const [period, setPeriod] = useState(30);
  const [sales, setSales] = useState([]);
  const [expenses, setExpenses] = useState([]);
  const [loadedPeriod, setLoadedPeriod] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [updatedAt, setUpdatedAt] = useState(null);
  const requestId = useRef(0);
  const dates = useMemo(() => getPeriodDates(period), [period]);
  const dataReady = loadedPeriod === period;

  const loadFlow = useCallback(async () => {
    const activeRequest = ++requestId.current;
    setLoading(true);
    setError('');
    setLoadedPeriod(null);
    if (!isAdmin) {
      setLoading(false);
      setError('A consulta do fluxo financeiro está disponível somente para administradores.');
      return;
    }
    try {
      const [loadedSales, expenseResult] = await Promise.all([
        fetchSales(dates.currentStart),
        supplierApi('/financial-expenses')
      ]);
      if (activeRequest !== requestId.current) return;
      setSales(loadedSales);
      setExpenses(Array.isArray(expenseResult.data) ? expenseResult.data : []);
      setLoadedPeriod(period);
      setUpdatedAt(new Date());
    } catch (failure) {
      if (activeRequest !== requestId.current) return;
      setError(failure.message || 'Não foi possível carregar o fluxo financeiro.');
    } finally {
      if (activeRequest === requestId.current) setLoading(false);
    }
  }, [dates, isAdmin, period]);

  useEffect(() => {
    void loadFlow();
    return () => { requestId.current += 1; };
  }, [loadFlow]);

  const completedSales = useMemo(() => sales.filter((sale) => sale.status === 'completed'), [sales]);
  const periodSales = useMemo(() => completedSales.filter((sale) => {
    const createdAt = new Date(sale.created_at);
    return createdAt >= dates.currentStart && createdAt < dates.endExclusive;
  }), [completedSales, dates]);
  const paidExpenses = useMemo(() => expenses.filter((expense) => {
    if (expense.status !== 'paid' || !expense.paid_at) return false;
    const paidAt = new Date(expense.paid_at);
    return paidAt >= dates.currentStart && paidAt < dates.endExclusive;
  }), [dates, expenses]);
  const salesTotal = periodSales.reduce((sum, sale) => sum + Number(sale.total || 0), 0);
  const paidTotal = paidExpenses.reduce((sum, expense) => sum + Number(expense.valor || 0), 0);
  const netRecorded = salesTotal - paidTotal;

  const dueWindow = useMemo(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const end = new Date(today);
    end.setDate(end.getDate() + period);
    return { today, end };
  }, [period, updatedAt]);
  const pendingExpenses = useMemo(() => expenses.filter((expense) => expense.status === 'pending'), [expenses]);
  const overdueExpenses = useMemo(() => pendingExpenses.filter((expense) => {
    const dueDate = parseLocalDate(expense.data_vencimento);
    return dueDate && dueDate < dueWindow.today;
  }), [dueWindow, pendingExpenses]);
  const upcomingExpenses = useMemo(() => pendingExpenses
    .filter((expense) => {
      const dueDate = parseLocalDate(expense.data_vencimento);
      return dueDate && dueDate >= dueWindow.today && dueDate < dueWindow.end;
    })
    .sort((left, right) => String(left.data_vencimento).localeCompare(String(right.data_vencimento))),
  [dueWindow, pendingExpenses]);
  const upcomingTotal = upcomingExpenses.reduce((sum, expense) => sum + Number(expense.valor || 0), 0);
  const overdueTotal = overdueExpenses.reduce((sum, expense) => sum + Number(expense.valor || 0), 0);

  const bucketCount = period === 7 ? 7 : period === 30 ? 5 : 13;
  const chartBuckets = useMemo(() => {
    const salesByBucket = Array(bucketCount).fill(0);
    const expensesByBucket = Array(bucketCount).fill(0);
    periodSales.forEach((sale) => {
      const index = getBucketIndex(new Date(sale.created_at), dates.currentStart, period, bucketCount);
      if (index >= 0 && index < salesByBucket.length) salesByBucket[index] += Number(sale.total || 0);
    });
    paidExpenses.forEach((expense) => {
      const index = getBucketIndex(new Date(expense.paid_at), dates.currentStart, period, bucketCount);
      if (index >= 0 && index < expensesByBucket.length) expensesByBucket[index] += Number(expense.valor || 0);
    });
    const labels = getBucketLabels(period, bucketCount, dates.currentStart);
    return labels.map((label, index) => ({
      label,
      sales: salesByBucket[index],
      expenses: expensesByBucket[index]
    }));
  }, [bucketCount, dates.currentStart, paidExpenses, period, periodSales]);
  const chartMaximum = Math.max(1, ...chartBuckets.flatMap((bucket) => [bucket.sales, bucket.expenses]));
  const chartAxis = [1, 2 / 3, 1 / 3, 0].map((fraction) => compactCurrency(chartMaximum * fraction));

  const activityRows = useMemo(() => [
    ...periodSales.map((sale) => ({
      id: `sale-${sale.id}`,
      date: new Date(sale.created_at),
      description: `Venda ${sale.sale_number || `#${sale.id}`}`,
      category: 'Venda registrada no PDV',
      method: paymentLabels[sale.payment_method] || sale.payment_method,
      amount: Number(sale.total || 0),
      type: 'in'
    })),
    ...paidExpenses.map((expense) => ({
      id: `expense-${expense.id}`,
      date: new Date(expense.paid_at),
      description: expense.descricao,
      category: expense.categoria,
      method: expense.fornecedor || 'Despesa',
      amount: Number(expense.valor || 0),
      type: 'out'
    }))
  ].sort((left, right) => right.date - left.date), [paidExpenses, periodSales]);
  const shownActivity = activityRows.slice(0, 100);
  const upcomingList = upcomingExpenses.slice(0, 8);

  return <><style>{pageCss}</style><style>{sidebarCss}</style><style>{flowCss}</style><div className="legacy-screen cash-flow-screen">
    <Sidebar />
    <div className="overlay" id="overlay"></div>
    <main className="main" id="main">
      <header className="header">
        <div className="header-left">
          <button className="menu" data-legacy-action="toggleSidebar()" aria-label="Abrir menu">
            <svg viewBox="0 0 24 24"><path d="M3 18h18v-2H3v2zm0-5h18v-2H3v2zm0-7v2h18V6H3z"></path></svg>
          </button>
          <h1>Fluxo de Caixa</h1>
        </div>
      </header>
      <section className="content">
        <div className="crumb"><a href="/dashboard">Início</a><span>/</span><span>Financeiro</span><span>/</span><span>Fluxo de Caixa</span></div>
        <div className="intro">
          <h2>Fluxo de caixa registrado</h2>
          <p>Vendas concluídas no PDV e despesas marcadas como pagas. Não é um saldo bancário nem uma previsão de vendas.</p>
        </div>
        <div className="toolbar">
          <div className="field">
            <label htmlFor="flowPeriod">Período</label>
            <select id="flowPeriod" value={period} onChange={(event) => setPeriod(Number(event.target.value))}>
              <option value="7">Últimos 7 dias</option>
              <option value="30">Últimos 30 dias</option>
              <option value="90">Últimos 90 dias</option>
            </select>
          </div>
          <button className="button" type="button" onClick={() => void loadFlow()} disabled={loading}>
            {loading ? 'Carregando…' : 'Atualizar fluxo'}
          </button>
          <button className="button secondary" type="button" onClick={() => window.print()} disabled={!dataReady || loading}>
            Exportar
          </button>
        </div>
        {updatedAt && <p className="flow-updated">Atualizado às {updatedAt.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</p>}
        {error && <div className="flow-error" role="alert">{error}</div>}
        <div className="stats">
          <div className="stat"><div className="label">Vendas registradas</div><div className="value">{dataReady ? currency(salesTotal) : '—'}</div><div className="meta">{dataReady ? `${periodSales.length} vendas concluídas no PDV` : loading ? 'Carregando…' : 'Dados indisponíveis'}</div></div>
          <div className="stat"><div className="label">Despesas marcadas pagas</div><div className="value">{dataReady ? currency(paidTotal) : '—'}</div><div className="meta">{dataReady ? `${paidExpenses.length} pagamentos registrados` : loading ? 'Carregando…' : 'Dados indisponíveis'}</div></div>
          <div className="stat"><div className="label">Movimentação líquida registrada</div><div className={`value${netRecorded < 0 ? ' negative' : ''}`}>{dataReady ? currency(netRecorded) : '—'}</div><div className="meta">Vendas registradas menos despesas pagas</div></div>
          <div className="stat"><div className="label">Contas a vencer</div><div className="value">{dataReady ? currency(upcomingTotal) : '—'}</div><div className="meta">Próximos {period} dias · {upcomingExpenses.length} pendentes</div></div>
        </div>
        {dataReady && overdueExpenses.length > 0 && <div className="flow-overdue" role="status">
          Há {overdueExpenses.length} despesa{overdueExpenses.length === 1 ? '' : 's'} vencida{overdueExpenses.length === 1 ? '' : 's'}, totalizando {currency(overdueTotal)}.
        </div>}
        <div className="grid">
          <div className="panel">
            <h3>Vendas registradas e despesas pagas</h3>
            <div className="caption">Por dia ou faixa do período · valores registrados no sistema</div>
            <div className="legend"><span><i></i>Vendas no PDV</span><span><i className="red"></i>Despesas pagas</span></div>
            {dataReady ? <>
              <div className="chart flow-chart" aria-label="Vendas registradas comparadas com despesas pagas">
                {chartBuckets.map((bucket, index) => (
                  <div className="bar-group" key={`${bucket.label}-${index}`}>
                    <div className={`bar${bucket.sales === 0 ? ' is-zero' : ''}`} style={{ height: `${bucket.sales ? Math.max(3, (bucket.sales / chartMaximum) * 100) : 0}%` }} title={`Vendas: ${currency(bucket.sales)}`}></div>
                    <div className={`bar out${bucket.expenses === 0 ? ' is-zero' : ''}`} style={{ height: `${bucket.expenses ? Math.max(3, (bucket.expenses / chartMaximum) * 100) : 0}%` }} title={`Despesas: ${currency(bucket.expenses)}`}></div>
                    <span className="day">{bucket.label}</span>
                  </div>
                ))}
              </div>
              <div className="axis">{chartAxis.map((label, index) => <span key={index}>{label}</span>)}</div>
            </> : <div className="flow-empty">{loading ? 'Carregando movimentações…' : 'Gráfico indisponível.'}</div>}
          </div>
          <div className="panel">
            <h3>Despesas pendentes</h3>
            <div className="caption">Vencimentos nos próximos {period} dias</div>
            {!dataReady ? <div className="flow-empty">{loading ? 'Carregando despesas…' : 'Dados indisponíveis.'}</div>
              : upcomingList.length ? <div className="flow-expense-list">
                {upcomingList.map((expense) => <div className="flow-expense" key={expense.id}>
                  <div><strong>{expense.descricao}</strong><span>{expense.fornecedor || expense.categoria} · vence {new Date(`${expense.data_vencimento}T00:00:00`).toLocaleDateString('pt-BR')}</span></div>
                  <strong>{currency(expense.valor)}</strong>
                </div>)}
                {upcomingExpenses.length > upcomingList.length && <p className="flow-more">Mais {upcomingExpenses.length - upcomingList.length} despesas não exibidas.</p>}
              </div> : <div className="flow-empty">Nenhuma despesa pendente vence nesse período.</div>}
          </div>
        </div>
        <div className="panel flow-activity-panel">
          <div className="flow-activity-heading">
            <div><h3>Movimentações registradas</h3><div className="caption">{dataReady ? `${activityRows.length} registros no período` : 'Vendas e despesas pagas'}</div></div>
          </div>
          <div className="table-wrap">
            <table className="flow-activity-table">
              <thead><tr><th>Data</th><th>Descrição</th><th>Categoria</th><th>Meio / fornecedor</th><th>Valor</th></tr></thead>
              <tbody>
                {!dataReady ? <tr><td colSpan="5">{loading ? 'Carregando movimentações…' : 'Dados indisponíveis.'}</td></tr>
                  : shownActivity.length ? shownActivity.map((item) => <tr key={item.id}>
                    <td>{item.date.toLocaleString('pt-BR')}</td>
                    <td><strong>{item.description}</strong></td>
                    <td>{item.category}</td>
                    <td>{item.method}</td>
                    <td className={item.type === 'in' ? 'flow-in' : 'flow-out'}>{item.type === 'in' ? '+ ' : '− '}{currency(item.amount)}</td>
                  </tr>)
                    : <tr><td colSpan="5">Nenhuma venda ou despesa paga no período selecionado.</td></tr>}
              </tbody>
            </table>
          </div>
          {dataReady && activityRows.length > shownActivity.length && <p className="flow-more">Exibindo 100 de {activityRows.length} registros.</p>}
        </div>
        <p className="flow-disclaimer">
          O valor de uma venda é o que foi registrado no PDV; esta tela não confirma liquidação de PIX/cartão nem consulta banco. “Paga” é o status marcado no sistema para uma despesa. O resultado líquido não inclui saldo inicial nem representa saldo bancário.
        </p>
      </section>
    </main>
  </div></>;
}
