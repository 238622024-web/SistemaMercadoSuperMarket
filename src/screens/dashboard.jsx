import { useCallback, useEffect, useMemo, useState } from 'react';
import { authorizedFetch } from '../auth.js';
import pageCss from '../../ProjetoSuperMarket/dashboard/style.css?inline';
import dashboardCss from './dashboard.css?inline';
import sidebarCss from '../../ProjetoSuperMarket/sidebar.css?inline';
import Sidebar from '../Sidebar.jsx';

const SALES_PAGE_SIZE = 200;
const PRODUCTS_PAGE_SIZE = 500;

const paymentLabels = {
  money: 'Dinheiro',
  debit: 'Débito',
  credit: 'Crédito',
  pix: 'PIX',
  elo_meal: 'Elo Refeição',
  elo_food: 'Elo Alimentação'
};
const saleStatusLabels = {
  completed: 'Concluída',
  cancelled: 'Cancelada',
  returned: 'Devolvida'
};

const currency = (value) => Number(value || 0).toLocaleString('pt-BR', {
  style: 'currency',
  currency: 'BRL'
});

const dateKey = (date) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

async function fetchPage(url) {
  const response = await authorizedFetch(url);
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'Não foi possível carregar os dados do dashboard.');
  return result.data || [];
}

async function fetchDashboardSales(from) {
  const sales = [];
  let offset = 0;
  while (true) {
    const query = new URLSearchParams({
      from: from.toISOString(),
      offset: String(offset)
    });
    const page = await fetchPage(`/api/pdv/sales?${query}`);
    sales.push(...page);
    if (page.length < SALES_PAGE_SIZE) return sales;
    offset += SALES_PAGE_SIZE;
  }
}

async function fetchDashboardProducts() {
  const products = [];
  let offset = 0;
  while (true) {
    const page = await fetchPage(`/api/products?offset=${offset}`);
    products.push(...page);
    if (page.length < PRODUCTS_PAGE_SIZE) return products;
    offset += PRODUCTS_PAGE_SIZE;
  }
}

function dashboardRange() {
  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const weekStart = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6);
  return new Date(Math.min(monthStart.getTime(), weekStart.getTime()));
}

export default function DashboardScreen() {
  const [sales, setSales] = useState([]);
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [updatedAt, setUpdatedAt] = useState(null);
  const dataReady = Boolean(updatedAt);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const from = dashboardRange();
      const [loadedSales, loadedProducts] = await Promise.all([
        fetchDashboardSales(from),
        fetchDashboardProducts()
      ]);
      setSales(loadedSales);
      setProducts(loadedProducts);
      setUpdatedAt(new Date());
    } catch (failure) {
      setError(failure.message || 'Não foi possível carregar o dashboard.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const now = new Date();
  const todayKey = dateKey(now);
  const monthKey = todayKey.slice(0, 7);
  const todaySales = useMemo(
    () => sales.filter((sale) => sale.status === 'completed' && dateKey(new Date(sale.created_at)) === todayKey),
    [sales, todayKey]
  );
  const monthSales = useMemo(
    () => sales.filter((sale) => sale.status === 'completed' && dateKey(new Date(sale.created_at)).startsWith(monthKey)),
    [sales, monthKey]
  );
  const weeklySales = useMemo(() => {
    const days = Array.from({ length: 7 }, (_, index) => {
      const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6 + index);
      return { key: dateKey(date), label: date.toLocaleDateString('pt-BR', { weekday: 'short' }), total: 0 };
    });
    const totalsByDate = new Map(days.map((day) => [day.key, day]));
    sales.forEach((sale) => {
      if (sale.status !== 'completed') return;
      const day = totalsByDate.get(dateKey(new Date(sale.created_at)));
      if (day) day.total += Number(sale.total || 0);
    });
    const maxTotal = Math.max(1, ...days.map((day) => day.total));
    return days.map((day, index) => ({
      ...day,
      x: 48 + (index * 624) / 6,
      y: 162 - (day.total / maxTotal) * 138
    }));
  }, [sales, todayKey]);
  const productTotals = useMemo(() => {
    const productsById = new Map(products.map((product) => [String(product.id), product]));
    const totals = new Map();
    monthSales.forEach((sale) => {
      (sale.pdv_sale_items || []).forEach((item) => {
        const key = String(item.product_id);
        const current = totals.get(key) || {
          name: item.product_name,
          category: productsById.get(key)?.categoria || 'Sem categoria',
          quantity: 0,
          revenue: 0
        };
        current.quantity += Number(item.quantity || 0);
        current.revenue += Number(item.line_total || 0);
        totals.set(key, current);
      });
    });
    return [...totals.values()].sort((left, right) => right.quantity - left.quantity).slice(0, 5);
  }, [monthSales, products]);
  const stockAlerts = useMemo(() => {
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const alerts = [];
    products.forEach((product) => {
      const stock = Number(product.estoque_atual || 0);
      const minimum = Number(product.estoque_minimo || 0);
      if (minimum > 0 && stock <= minimum) {
        alerts.push({
          type: stock <= 0 ? 'danger' : 'warning',
          title: stock <= 0 ? 'Estoque zerado' : 'Estoque baixo',
          product: product.nome,
          detail: `${stock.toLocaleString('pt-BR')} ${product.unidade || 'un.'} disponíveis`,
          priority: stock <= 0 ? 0 : 2
        });
      }

      if (stock > 0 && product.data_validade) {
        const expiry = new Date(`${product.data_validade}T00:00:00`);
        if (!Number.isNaN(expiry.getTime())) {
          const daysUntilExpiry = Math.ceil((expiry - today) / 86400000);
          if (daysUntilExpiry <= 30) {
            alerts.push({
              type: daysUntilExpiry <= 0 ? 'danger' : 'info',
              title: daysUntilExpiry <= 0 ? 'Produto vencido' : 'Validade próxima',
              product: product.nome,
              detail: daysUntilExpiry <= 0 ? 'Verifique o produto no estoque' : `Vence em ${daysUntilExpiry} dias`,
              priority: daysUntilExpiry <= 0 ? 1 : 3
            });
          }
        }
      }
    });
    return alerts.sort((left, right) => left.priority - right.priority).slice(0, 5);
  }, [products, todayKey]);

  const totalStock = products.reduce((sum, product) => sum + Number(product.estoque_atual || 0), 0);
  const todayRevenue = todaySales.reduce((sum, sale) => sum + Number(sale.total || 0), 0);
  const monthRevenue = monthSales.reduce((sum, sale) => sum + Number(sale.total || 0), 0);
  const weekRevenue = weeklySales.reduce((sum, day) => sum + day.total, 0);
  const chartMax = Math.max(1, ...weeklySales.map((day) => day.total));
  const chartLabels = [1, 0.66, 0.33, 0].map((fraction) => currency(chartMax * fraction));

  return <><style>{pageCss}</style><style>{dashboardCss}</style><style>{sidebarCss}</style><div className="legacy-screen dashboard-screen">
    <div className="app-container">
      <Sidebar />
      <div className="sidebar-overlay" id="sidebarOverlay" data-legacy-action="toggleMobileSidebar()"></div>
      <main className="main-content" id="mainContent">
        <header className="header">
          <div className="header-left">
            <button className="menu-toggle" data-legacy-action="toggleSidebar()" aria-label="Abrir menu">
              <svg viewBox="0 0 24 24" fill="currentColor"><path d="M3 18h18v-2H3v2zm0-5h18v-2H3v2zm0-7v2h18V6H3z" /></svg>
            </button>
            <h1 className="header-title">Dashboard</h1>
          </div>
          <div className="header-right">
            {updatedAt && <span className="dashboard-updated">Atualizado às {updatedAt.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</span>}
            <button className="dashboard-refresh" type="button" onClick={() => void loadDashboard()} disabled={loading}>
              {loading ? 'Carregando…' : 'Atualizar'}
            </button>
          </div>
        </header>

        <div className="page-content">
          <div className="page-header">
            <div className="page-breadcrumb"><span>Dashboard</span><span className="breadcrumb-separator">›</span><span>Início</span></div>
            <h2 className="header-title">Visão Geral</h2>
            <p className="page-subtitle">Acompanhe as vendas e o estoque cadastrados no sistema.</p>
          </div>

          {error && <div className="dashboard-error" role="alert">{error}</div>}

          <div className="stats-grid">
            <div className="stat-card">
              <div className="stat-header"><div className="stat-icon blue" aria-hidden="true">R$</div></div>
              <div className="stat-value">{loading || !dataReady ? '—' : currency(todayRevenue)}</div>
              <div className="stat-label">Vendas de hoje</div>
              <div className="stat-detail">{loading ? 'Carregando dados…' : dataReady ? `${todaySales.length} vendas concluídas` : 'Dados indisponíveis'}</div>
            </div>
            <div className="stat-card">
              <div className="stat-header"><div className="stat-icon green" aria-hidden="true">M</div></div>
              <div className="stat-value">{loading || !dataReady ? '—' : currency(monthRevenue)}</div>
              <div className="stat-label">Faturamento do mês</div>
              <div className="stat-detail">{loading ? 'Carregando dados…' : dataReady ? `${monthSales.length} vendas concluídas` : 'Dados indisponíveis'}</div>
            </div>
            <div className="stat-card">
              <div className="stat-header"><div className="stat-icon purple" aria-hidden="true">P</div></div>
              <div className="stat-value">{loading || !dataReady ? '—' : products.length.toLocaleString('pt-BR')}</div>
              <div className="stat-label">Produtos ativos</div>
              <div className="stat-detail">Cadastrados no sistema</div>
            </div>
            <div className="stat-card">
              <div className="stat-header"><div className="stat-icon orange" aria-hidden="true">E</div></div>
              <div className="stat-value">{loading || !dataReady ? '—' : totalStock.toLocaleString('pt-BR', { maximumFractionDigits: 3 })}</div>
              <div className="stat-label">Quantidade em estoque</div>
              <div className="stat-detail">Somatório do estoque atual</div>
            </div>
          </div>

          <section className="content-section sales-chart-section" aria-labelledby="sales-chart-title">
            <div className="section-header">
              <div>
                <h3 className="section-title" id="sales-chart-title">Faturamento dos últimos 7 dias</h3>
                <p className="chart-caption">Vendas concluídas por dia</p>
              </div>
              <div className="chart-total"><span>Total dos últimos 7 dias</span><strong>{loading || !dataReady ? '—' : currency(weekRevenue)}</strong></div>
            </div>
            {dataReady ? <div className="sales-chart">
              <div className="chart-y-labels" aria-hidden="true">{chartLabels.map((label, index) => <span key={index}>{label}</span>)}</div>
              <svg className="sales-chart-svg" viewBox="0 0 720 190" role="img" aria-label="Faturamento real dos últimos sete dias">
                <defs><linearGradient id="salesArea" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="#667eea" stopOpacity="0.22" /><stop offset="100%" stopColor="#667eea" stopOpacity="0.01" /></linearGradient></defs>
                {[24, 70, 116, 162].map((y) => <line className="chart-grid-line" key={y} x1="24" x2="696" y1={y} y2={y} />)}
                <path className="chart-area" d={`M ${weeklySales.map(({ x, y }) => `${x} ${y}`).join(' L ')} L 672 162 L 48 162 Z`} />
                <polyline className="chart-line" points={weeklySales.map(({ x, y }) => `${x},${y}`).join(' ')} />
                {weeklySales.map(({ key, x, y }) => <circle className="chart-point" key={key} cx={x} cy={y} r="4" />)}
              </svg>
              <div className="chart-x-labels" aria-hidden="true">{weeklySales.map(({ key, label }) => <span key={key}>{label}</span>)}</div>
            </div> : <p className="dashboard-empty">{loading ? 'Carregando faturamento…' : 'Gráfico indisponível até os dados serem carregados.'}</p>}
          </section>

          <div className="content-section">
            <div className="section-header">
              <h3 className="section-title">Últimas vendas</h3>
              <a className="section-action" href="/vendas">Ver todas</a>
            </div>
            <table className="data-table">
              <thead><tr><th>Venda</th><th>Produtos</th><th>Operador / Caixa</th><th>Horário</th><th>Valor</th><th>Pagamento</th><th>Status</th></tr></thead>
              <tbody>
                {loading ? <tr><td colSpan="7">Carregando vendas…</td></tr> : sales.slice(0, 4).map((sale) => {
                  const items = sale.pdv_sale_items || [];
                  const itemSummary = items.slice(0, 2).map((item) => item.product_name).join(', ');
                  return <tr key={sale.id}>
                    <td className="demo-cell-strong">#{sale.sale_number}</td>
                    <td>{itemSummary || '—'}{items.length > 2 ? ` e mais ${items.length - 2}` : ''}</td>
                    <td>{sale.operator_name} · Caixa {sale.register_number}</td>
                    <td>{new Date(sale.created_at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</td>
                    <td className="demo-cell-strong">{currency(sale.total)}</td>
                    <td>{paymentLabels[sale.payment_method] || sale.payment_method}</td>
                    <td><span className={`demo-status sale-status-${sale.status}`}>{saleStatusLabels[sale.status] || sale.status}</span></td>
                  </tr>;
                })}
                {!loading && dataReady && sales.length === 0 && <tr><td colSpan="7">Ainda não há vendas registradas neste período.</td></tr>}
                {!loading && !dataReady && <tr><td colSpan="7">Vendas indisponíveis.</td></tr>}
              </tbody>
            </table>
          </div>

          <div className="responsive-grid" style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 24, marginBottom: 24 }}>
            <div className="content-section">
              <div className="section-header"><h3 className="section-title">Produtos mais vendidos no mês</h3></div>
              <table className="data-table">
                <thead><tr><th>Produto</th><th>Categoria</th><th>Qtd. vendida</th><th>Faturamento</th></tr></thead>
                <tbody>
                  {loading ? <tr><td colSpan="4">Carregando produtos…</td></tr> : productTotals.map((product) => <tr key={product.name}>
                    <td className="demo-cell-strong">{product.name}</td>
                    <td>{product.category}</td>
                    <td>{product.quantity.toLocaleString('pt-BR', { maximumFractionDigits: 3 })}</td>
                    <td className="demo-cell-strong">{currency(product.revenue)}</td>
                  </tr>)}
                  {!loading && dataReady && productTotals.length === 0 && <tr><td colSpan="4">Ainda não há vendas de produtos neste mês.</td></tr>}
                  {!loading && !dataReady && <tr><td colSpan="4">Dados indisponíveis.</td></tr>}
                </tbody>
              </table>
            </div>

            <div className="content-section">
              <div className="section-header" style={{ borderBottom: 'none', paddingBottom: 0 }}><h3 className="section-title">Alertas de estoque</h3></div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                {loading ? <p className="dashboard-empty">Carregando estoque…</p> : stockAlerts.map((alert, index) => <div className={`inventory-alert inventory-alert-${alert.type}`} key={`${alert.product}-${alert.title}-${index}`}>
                  <div className="inventory-alert-title">{alert.title}</div>
                  <div className="inventory-alert-product">{alert.product}</div>
                  <div className="inventory-alert-detail">{alert.detail}</div>
                </div>)}
                {!loading && dataReady && stockAlerts.length === 0 && <p className="dashboard-empty">Nenhum alerta de estoque no momento.</p>}
                {!loading && !dataReady && <p className="dashboard-empty">Estoque indisponível.</p>}
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  </div></>;
}
