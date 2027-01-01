import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import pageCss from '../../ProjetoSuperMarket/relatorios/style.css?inline';
import sidebarCss from '../../ProjetoSuperMarket/sidebar.css?inline';
import Sidebar from '../Sidebar.jsx';
import { authorizedFetch } from '../auth.js';

const SALES_PAGE_SIZE = 200;
const PRODUCTS_PAGE_SIZE = 500;
const DAY_MS = 24 * 60 * 60 * 1000;

const paymentMethods = [
  { value: 'pix', label: 'PIX', color: '' },
  { value: 'credit', label: 'Cartão de crédito', color: 'blue' },
  { value: 'debit', label: 'Cartão de débito', color: 'purple' },
  { value: 'money', label: 'Dinheiro', color: 'orange' },
  { value: 'elo_meal', label: 'Elo Refeição', color: 'blue' },
  { value: 'elo_food', label: 'Elo Alimentação', color: 'purple' }
];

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
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const endExclusive = new Date(today);
  endExclusive.setDate(endExclusive.getDate() + 1);
  let currentStart;
  let previousStart;
  let previousEndExclusive;
  let periodLabel;
  let comparisonLabel;

  if (period === '7d' || period === '30d') {
    const days = period === '7d' ? 7 : 30;
    currentStart = new Date(today);
    currentStart.setDate(currentStart.getDate() - days + 1);
    previousEndExclusive = new Date(currentStart);
    previousStart = new Date(previousEndExclusive);
    previousStart.setDate(previousStart.getDate() - days);
    periodLabel = period === '7d' ? 'Últimos 7 dias' : 'Últimos 30 dias';
    comparisonLabel = 'período anterior';
  } else {
    currentStart = period === 'quarter'
      ? new Date(today.getFullYear(), Math.floor(today.getMonth() / 3) * 3, 1)
      : new Date(today.getFullYear(), 0, 1);
    previousStart = new Date(currentStart);
    previousStart.setFullYear(previousStart.getFullYear() - 1);
    previousEndExclusive = new Date(endExclusive);
    previousEndExclusive.setFullYear(previousEndExclusive.getFullYear() - 1);
    periodLabel = period === 'quarter' ? 'Este trimestre até hoje' : 'Este ano até hoje';
    comparisonLabel = 'mesmo período do ano anterior';
  }

  const periodDays = Math.round((endExclusive.getTime() - currentStart.getTime()) / DAY_MS);
  return { currentStart, endExclusive, previousStart, previousEndExclusive, periodDays, periodLabel, comparisonLabel };
}

async function fetchPage(url) {
  const response = await authorizedFetch(url);
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'Não foi possível carregar o relatório.');
  return Array.isArray(result.data) ? result.data : [];
}

async function fetchSales(from) {
  const sales = [];
  let offset = 0;
  while (true) {
    const query = new URLSearchParams({ from: from.toISOString(), offset: String(offset) });
    const page = await fetchPage(`/api/pdv/sales?${query}`);
    sales.push(...page);
    if (page.length < SALES_PAGE_SIZE) return sales;
    offset += SALES_PAGE_SIZE;
  }
}

async function fetchProducts() {
  const products = [];
  let offset = 0;
  while (true) {
    const page = await fetchPage(`/api/products?active=all&offset=${offset}`);
    products.push(...page);
    if (page.length < PRODUCTS_PAGE_SIZE) return products;
    offset += PRODUCTS_PAGE_SIZE;
  }
}

function comparison(current, previous, comparisonLabel) {
  if (previous === 0) {
    return {
      label: current > 0 ? 'Novo neste período' : `Sem vendas no ${comparisonLabel}`,
      className: ''
    };
  }
  const change = ((current - previous) / previous) * 100;
  const direction = change > 0 ? '↑' : change < 0 ? '↓' : '→';
  return {
    label: `${direction} ${Math.abs(change).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}% vs. ${comparisonLabel}`,
    className: change < 0 ? 'down' : ''
  };
}

function calendarDayOffset(date, start) {
  const dateUtc = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  const startUtc = Date.UTC(start.getFullYear(), start.getMonth(), start.getDate());
  return Math.round((dateUtc - startUtc) / DAY_MS);
}

function getBucketIndex(date, start, period, periodDays, bucketCount) {
  if (period === 'quarter' || period === 'year') {
    return (date.getFullYear() - start.getFullYear()) * 12 + date.getMonth() - start.getMonth();
  }
  const dayOffset = calendarDayOffset(date, start);
  const bucketSize = periodDays / bucketCount;
  return Math.floor(dayOffset / bucketSize);
}

function getBucketLabels(period, dates, bucketCount) {
  return Array.from({ length: bucketCount }, (_, index) => {
    if (period === '7d') {
      const date = new Date(dates.currentStart);
      date.setDate(date.getDate() + index);
      return date.toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '');
    }
    if (period === '30d') {
      const firstDay = Math.floor(index * dates.periodDays / bucketCount) + 1;
      const lastDay = Math.floor((index + 1) * dates.periodDays / bucketCount);
      return `${firstDay}–${lastDay}`;
    }
    const date = new Date(dates.currentStart.getFullYear(), dates.currentStart.getMonth() + index, 1);
    return date.toLocaleDateString('pt-BR', { month: 'short' }).replace('.', '');
  });
}

export default function relatoriosScreen() {
  const [period, setPeriod] = useState('30d');
  const [sales, setSales] = useState([]);
  const [products, setProducts] = useState([]);
  const [loadedPeriod, setLoadedPeriod] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [updatedAt, setUpdatedAt] = useState(null);
  const requestId = useRef(0);
  const dates = useMemo(() => getPeriodDates(period), [period]);
  const dataReady = loadedPeriod === period;

  const loadReport = useCallback(async () => {
    const activeRequest = ++requestId.current;
    setLoading(true);
    setError('');
    try {
      const [loadedSales, loadedProducts] = await Promise.all([
        fetchSales(dates.previousStart),
        fetchProducts()
      ]);
      if (activeRequest !== requestId.current) return;
      setSales(loadedSales);
      setProducts(loadedProducts);
      setLoadedPeriod(period);
      setUpdatedAt(new Date());
    } catch (failure) {
      if (activeRequest !== requestId.current) return;
      setError(failure.message || 'Não foi possível carregar o relatório.');
    } finally {
      if (activeRequest === requestId.current) setLoading(false);
    }
  }, [dates, period]);

  useEffect(() => {
    void loadReport();
    return () => { requestId.current += 1; };
  }, [loadReport]);

  const completedSales = useMemo(
    () => sales.filter((sale) => sale.status === 'completed'),
    [sales]
  );
  const currentSales = useMemo(() => completedSales.filter((sale) => {
    const createdAt = new Date(sale.created_at);
    return createdAt >= dates.currentStart && createdAt < dates.endExclusive;
  }), [completedSales, dates]);
  const previousSales = useMemo(() => completedSales.filter((sale) => {
    const createdAt = new Date(sale.created_at);
    return createdAt >= dates.previousStart && createdAt < dates.previousEndExclusive;
  }), [completedSales, dates]);

  const revenue = currentSales.reduce((sum, sale) => sum + Number(sale.total || 0), 0);
  const previousRevenue = previousSales.reduce((sum, sale) => sum + Number(sale.total || 0), 0);
  const averageTicket = currentSales.length ? revenue / currentSales.length : 0;
  const previousAverageTicket = previousSales.length ? previousRevenue / previousSales.length : 0;
  const itemsSold = currentSales.reduce((sum, sale) => sum + (sale.pdv_sale_items || []).reduce(
    (itemSum, item) => itemSum + Number(item.quantity || 0),
    0
  ), 0);

  const productCategoryById = useMemo(
    () => new Map(products.map((product) => [String(product.id), product.categoria || 'Sem categoria'])),
    [products]
  );
  const topProducts = useMemo(() => {
    const totals = new Map();
    currentSales.forEach((sale) => (sale.pdv_sale_items || []).forEach((item) => {
      const key = String(item.product_id);
      const product = totals.get(key) || {
        id: key,
        name: item.product_name,
        category: productCategoryById.get(key) || 'Sem categoria',
        quantity: 0,
        revenue: 0
      };
      product.quantity += Number(item.quantity || 0);
      product.revenue += Number(item.line_total || 0);
      totals.set(key, product);
    }));
    return [...totals.values()].sort((left, right) => right.quantity - left.quantity).slice(0, 5);
  }, [currentSales, productCategoryById]);

  const paymentRows = useMemo(() => {
    const totals = new Map(paymentMethods.map((method) => [method.value, 0]));
    currentSales.forEach((sale) => {
      totals.set(sale.payment_method, (totals.get(sale.payment_method) || 0) + Number(sale.total || 0));
    });
    return paymentMethods
      .map((method) => ({ ...method, amount: totals.get(method.value) || 0 }))
      .filter((method) => method.amount > 0)
      .sort((left, right) => right.amount - left.amount);
  }, [currentSales]);

  const bucketCount = period === '7d' ? 7
    : period === '30d' ? 5
      : period === 'quarter' ? 3
        : new Date().getMonth() + 1;
  const chartBuckets = useMemo(() => {
    const currentTotals = Array(bucketCount).fill(0);
    const previousTotals = Array(bucketCount).fill(0);
    const addToBuckets = (rows, start, totals) => rows.forEach((sale) => {
      const index = getBucketIndex(new Date(sale.created_at), start, period, dates.periodDays, bucketCount);
      if (index >= 0 && index < totals.length) totals[index] += Number(sale.total || 0);
    });
    addToBuckets(currentSales, dates.currentStart, currentTotals);
    addToBuckets(previousSales, dates.previousStart, previousTotals);
    const labels = getBucketLabels(period, dates, bucketCount);
    return labels.map((label, index) => ({
      label,
      current: currentTotals[index],
      previous: previousTotals[index]
    }));
  }, [bucketCount, currentSales, dates, period, previousSales]);
  const chartMaximum = Math.max(1, ...chartBuckets.flatMap((bucket) => [bucket.current, bucket.previous]));
  const chartAxis = [1, 2 / 3, 1 / 3, 0].map((fraction) => compactCurrency(chartMaximum * fraction));

  const bestBucket = chartBuckets.reduce((best, bucket) =>
    !best || bucket.current > best.current ? bucket : best, null);
  const topPayment = paymentRows[0];
  const revenueComparison = comparison(revenue, previousRevenue, dates.comparisonLabel);
  const salesComparison = comparison(currentSales.length, previousSales.length, dates.comparisonLabel);
  const ticketComparison = comparison(averageTicket, previousAverageTicket, dates.comparisonLabel);

  return <><style>{pageCss}</style><style>{sidebarCss}</style><div className="legacy-screen report-screen">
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
            <h1 className="header-title">Relatórios de Vendas</h1>
          </div>
        </header>
        <section className="page-content">
          <div className="breadcrumb">
            <a href="/dashboard">Início</a><span>/</span><a href="/pdv">Vendas</a><span>/</span><span>Relatórios</span>
          </div>
          <div className="intro">
            <h2>Relatórios de vendas</h2>
            <p>Indicadores calculados a partir das vendas concluídas registradas no PDV.</p>
          </div>
          <div className="toolbar">
            <div className="field">
              <label htmlFor="reportPeriod">Período do relatório</label>
              <select id="reportPeriod" value={period} onChange={(event) => setPeriod(event.target.value)}>
                <option value="7d">Últimos 7 dias</option>
                <option value="30d">Últimos 30 dias</option>
                <option value="quarter">Este trimestre</option>
                <option value="year">Este ano</option>
              </select>
            </div>
            <span className="report-source">Fonte: vendas registradas no PDV</span>
            <button className="button" type="button" onClick={() => void loadReport()} disabled={loading}>
              {loading ? 'Carregando…' : 'Atualizar relatório'}
            </button>
            <button className="button secondary" type="button" onClick={() => window.print()} disabled={!dataReady || loading}>
              Exportar PDF
            </button>
          </div>
          {updatedAt && <p className="report-updated">Atualizado às {updatedAt.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</p>}
          {error && <div className="report-error" role="alert">{error}</div>}
          <div className="stats">
            <div className="stat">
              <div className="stat-label">Faturamento bruto</div>
              <div className="stat-value">{dataReady ? currency(revenue) : '—'}</div>
              <div className={`stat-meta ${revenueComparison.className}`}>{dataReady ? revenueComparison.label : loading ? 'Carregando dados…' : 'Dados indisponíveis'}</div>
            </div>
            <div className="stat">
              <div className="stat-label">Total de vendas</div>
              <div className="stat-value">{dataReady ? currentSales.length.toLocaleString('pt-BR') : '—'}</div>
              <div className={`stat-meta ${salesComparison.className}`}>{dataReady ? salesComparison.label : loading ? 'Carregando dados…' : 'Dados indisponíveis'}</div>
            </div>
            <div className="stat">
              <div className="stat-label">Ticket médio</div>
              <div className="stat-value">{dataReady ? currency(averageTicket) : '—'}</div>
              <div className={`stat-meta ${ticketComparison.className}`}>{dataReady ? ticketComparison.label : loading ? 'Carregando dados…' : 'Dados indisponíveis'}</div>
            </div>
            <div className="stat">
              <div className="stat-label">Itens vendidos</div>
              <div className="stat-value">{dataReady ? itemsSold.toLocaleString('pt-BR', { maximumFractionDigits: 3 }) : '—'}</div>
              <div className="stat-meta">Quantidade nas vendas concluídas</div>
            </div>
          </div>
          <div className="dashboard">
            <div className="panel">
              <div className="panel-head">
                <div>
                  <div className="panel-title">Evolução do faturamento</div>
                  <div className="panel-caption">{dates.periodLabel} · comparação com {dates.comparisonLabel}</div>
                </div>
                <div className="legend">
                  <span><i></i>Atual</span><span><i className="purple"></i>Comparação</span>
                </div>
              </div>
              {dataReady ? <>
                <div className="chart report-chart" aria-label="Comparação de faturamento por intervalo">
                  {chartBuckets.map((bucket, index) => (
                    <div className="chart-day" key={`${bucket.label}-${index}`}>
                      <div
                        className={`bar${bucket.current === 0 ? ' is-zero' : ''}`}
                        style={{ height: `${bucket.current ? Math.max(3, (bucket.current / chartMaximum) * 100) : 0}%` }}
                        title={`Atual: ${currency(bucket.current)}`}
                      ></div>
                      <div
                        className={`bar alt${bucket.previous === 0 ? ' is-zero' : ''}`}
                        style={{ height: `${bucket.previous ? Math.max(3, (bucket.previous / chartMaximum) * 100) : 0}%` }}
                        title={`Comparação: ${currency(bucket.previous)}`}
                      ></div>
                      <span className="chart-label">{bucket.label}</span>
                    </div>
                  ))}
                </div>
                <div className="chart-axis">{chartAxis.map((label, index) => <span key={index}>{label}</span>)}</div>
              </> : <p className="report-empty">{loading ? 'Carregando faturamento…' : 'Gráfico indisponível.'}</p>}
            </div>
            <div className="panel">
              <div className="panel-head">
                <div>
                  <div className="panel-title">Formas de pagamento</div>
                  <div className="panel-caption">Participação no faturamento do período</div>
                </div>
              </div>
              {dataReady && paymentRows.length ? <div className="payment-list">
                {paymentRows.map((method) => {
                  const share = revenue ? (method.amount / revenue) * 100 : 0;
                  return <div className="payment-row" key={method.value}>
                    <div className="payment-label">
                      <span>{method.label}</span><strong>{share.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}% · {currency(method.amount)}</strong>
                    </div>
                    <div className="track">
                      <div className={`fill ${method.color}`} style={{ width: `${share}%` }}></div>
                    </div>
                  </div>;
                })}
              </div> : <p className="report-empty">{dataReady ? 'Não há vendas concluídas no período.' : loading ? 'Carregando pagamentos…' : 'Dados indisponíveis.'}</p>}
            </div>
          </div>
          <div className="bottom">
            <div className="panel">
              <div className="panel-head">
                <div>
                  <div className="panel-title">Produtos mais vendidos</div>
                  <div className="panel-caption">Ranking por quantidade de itens vendidos</div>
                </div>
              </div>
              <table className="table">
                <thead>
                  <tr><th>Produto</th><th>Categoria</th><th>Qtd.</th><th>Faturamento</th></tr>
                </thead>
                <tbody>
                  {!dataReady ? <tr><td colSpan="4">{loading ? 'Carregando produtos…' : 'Dados indisponíveis.'}</td></tr>
                    : topProducts.length ? topProducts.map((product, index) => <tr key={product.id}>
                      <td><span className="rank">{index + 1}</span><strong>{product.name}</strong></td>
                      <td>{product.category}</td>
                      <td>{product.quantity.toLocaleString('pt-BR', { maximumFractionDigits: 3 })}</td>
                      <td><strong>{currency(product.revenue)}</strong></td>
                    </tr>)
                      : <tr><td colSpan="4">Não há itens vendidos no período.</td></tr>}
                </tbody>
              </table>
            </div>
            <div className="panel">
              <div className="panel-head">
                <div>
                  <div className="panel-title">Insights da operação</div>
                  <div className="panel-caption">Resumo baseado nos dados do período</div>
                </div>
              </div>
              {!dataReady ? <p className="report-empty">{loading ? 'Calculando insights…' : 'Insights indisponíveis.'}</p>
                : currentSales.length ? <>
                  {bestBucket && bestBucket.current > 0 && <div className="insight">
                    <div><strong>Maior faturamento</strong><p>A faixa {bestBucket.label} somou {currency(bestBucket.current)}.</p></div>
                  </div>}
                  {topPayment && <div className="insight">
                    <div><strong>Forma de pagamento principal</strong><p>{topPayment.label} representa {((topPayment.amount / revenue) * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}% do faturamento.</p></div>
                  </div>}
                  <div className="insight warn">
                    <div><strong>Ticket médio</strong><p>{ticketComparison.label}.</p></div>
                  </div>
                </> : <p className="report-empty">Não há vendas concluídas para gerar insights neste período.</p>}
            </div>
          </div>
        </section>
      </main>
    </div>
  </div></>;
}
