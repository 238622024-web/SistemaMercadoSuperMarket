import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { authorizedFetch } from '../auth.js';
import AnalysisMarkup from './analise.jsx';

const SALES_PAGE_SIZE = 200;
const PRODUCTS_PAGE_SIZE = 500;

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

const dayKey = (date) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

function getPeriodDates(period) {
  const end = new Date();
  end.setHours(0, 0, 0, 0);
  const endExclusive = new Date(end);
  endExclusive.setDate(endExclusive.getDate() + 1);
  const currentStart = new Date(end);
  currentStart.setDate(currentStart.getDate() - period + 1);
  const previousStart = new Date(currentStart);
  previousStart.setDate(previousStart.getDate() - period);
  return { currentStart, previousStart, endExclusive };
}

async function fetchPage(url) {
  const response = await authorizedFetch(url);
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'Não foi possível carregar os dados da análise.');
  return result.data || [];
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

function sumSales(sales) {
  return sales.reduce((total, sale) => total + Number(sale.total || 0), 0);
}

function sumItems(sales) {
  return sales.reduce((total, sale) => total + (sale.pdv_sale_items || []).reduce(
    (itemTotal, item) => itemTotal + Number(item.quantity || 0),
    0
  ), 0);
}

function comparison(current, previous) {
  if (previous === 0) return current > 0 ? 'Novo neste período' : 'Sem vendas no período anterior';
  const change = ((current - previous) / previous) * 100;
  const direction = change > 0 ? '↑' : change < 0 ? '↓' : '→';
  return `${direction} ${Math.abs(change).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}% vs. período anterior`;
}

function getStockAlerts(products) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const alerts = [];

  products.forEach((product) => {
    if (product.ativo !== true) return;
    const stock = Number(product.estoque_atual || 0);
    const minimum = Number(product.estoque_minimo || 0);
    if (minimum > 0 && stock <= minimum) {
      alerts.push({
        critical: stock <= 0,
        name: product.nome,
        detail: `${stock.toLocaleString('pt-BR')} ${product.unidade || 'un.'} disponíveis`,
        title: stock <= 0 ? 'Estoque zerado' : 'Estoque abaixo do mínimo',
        priority: stock <= 0 ? 0 : 2
      });
    }

    if (stock > 0 && product.data_validade) {
      const expiry = new Date(`${product.data_validade}T00:00:00`);
      if (!Number.isNaN(expiry.getTime())) {
        const days = Math.ceil((expiry - today) / 86400000);
        if (days <= 30) {
          alerts.push({
            critical: days <= 0,
            name: product.nome,
            detail: days <= 0 ? 'Verifique e retire o produto do estoque' : `Vence em ${days} dias`,
            title: days <= 0 ? 'Produto vencido' : 'Validade próxima',
            priority: days <= 0 ? 1 : 3
          });
        }
      }
    }
  });

  return alerts.sort((left, right) => left.priority - right.priority).slice(0, 4);
}

export default function AnalysisPage() {
  const [period, setPeriod] = useState(30);
  const [sales, setSales] = useState([]);
  const [products, setProducts] = useState([]);
  const [loadedPeriod, setLoadedPeriod] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [updatedAt, setUpdatedAt] = useState(null);
  const canvas = useRef(null);
  const requestId = useRef(0);
  const dates = useMemo(() => getPeriodDates(period), [period]);
  const dataReady = loadedPeriod === period;

  const loadData = useCallback(async () => {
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
      setError(failure.message || 'Não foi possível carregar os dados da análise.');
    } finally {
      if (activeRequest === requestId.current) setLoading(false);
    }
  }, [dates, period]);

  useEffect(() => {
    void loadData();
    return () => { requestId.current += 1; };
  }, [loadData]);

  const currentSales = useMemo(() => sales.filter((sale) => {
    const createdAt = new Date(sale.created_at);
    return sale.status === 'completed' && createdAt >= dates.currentStart && createdAt < dates.endExclusive;
  }), [dates, sales]);
  const previousSales = useMemo(() => sales.filter((sale) => {
    const createdAt = new Date(sale.created_at);
    return sale.status === 'completed' && createdAt >= dates.previousStart && createdAt < dates.currentStart;
  }), [dates, sales]);
  const revenue = sumSales(currentSales);
  const previousRevenue = sumSales(previousSales);
  const salesCount = currentSales.length;
  const previousSalesCount = previousSales.length;
  const ticket = salesCount ? revenue / salesCount : 0;
  const previousTicket = previousSalesCount ? previousRevenue / previousSalesCount : 0;
  const itemsSold = sumItems(currentSales);
  const previousItemsSold = sumItems(previousSales);

  const dailyRevenue = useMemo(() => {
    const daily = Array.from({ length: period }, (_, index) => {
      const date = new Date(dates.currentStart);
      date.setDate(date.getDate() + index);
      return { key: dayKey(date), date, total: 0 };
    });
    const dailyByKey = new Map(daily.map((item) => [item.key, item]));
    currentSales.forEach((sale) => {
      const key = dayKey(new Date(sale.created_at));
      const day = dailyByKey.get(key);
      if (day) day.total += Number(sale.total || 0);
    });
    return daily;
  }, [currentSales, dates.currentStart, period]);

  const productsById = useMemo(
    () => new Map(products.map((product) => [String(product.id), product])),
    [products]
  );
  const categoryTotals = useMemo(() => {
    const totals = new Map();
    currentSales.forEach((sale) => (sale.pdv_sale_items || []).forEach((item) => {
      const product = productsById.get(String(item.product_id));
      const name = product?.categoria || 'Sem categoria';
      totals.set(name, (totals.get(name) || 0) + Number(item.line_total || 0));
    }));
    const sorted = [...totals.entries()].sort((left, right) => right[1] - left[1]);
    if (sorted.length > 6) {
      const rest = sorted.splice(5);
      sorted.push(['Outras', rest.reduce((sum, [, value]) => sum + value, 0)]);
    }
    return sorted.map(([name, value]) => ({
      name,
      value: revenue > 0 ? (value / revenue) * 100 : 0
    }));
  }, [currentSales, productsById, revenue]);
  const bestSellers = useMemo(() => {
    const totals = new Map();
    currentSales.forEach((sale) => (sale.pdv_sale_items || []).forEach((item) => {
      const key = String(item.product_id);
      const current = totals.get(key) || { name: item.product_name, quantity: 0, revenue: 0 };
      current.quantity += Number(item.quantity || 0);
      current.revenue += Number(item.line_total || 0);
      totals.set(key, current);
    }));
    return [...totals.values()].sort((left, right) => right.quantity - left.quantity).slice(0, 5);
  }, [currentSales]);
  const alerts = useMemo(() => getStockAlerts(products), [products]);

  useEffect(() => {
    const element = canvas.current;
    if (!element) return undefined;
    const context = element.getContext('2d');
    if (!context) return undefined;

    const draw = () => {
      const width = element.clientWidth;
      const height = element.clientHeight;
      if (!width || !height) return;
      const ratio = window.devicePixelRatio || 1;
      element.width = width * ratio;
      element.height = height * ratio;
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      context.clearRect(0, 0, width, height);
      if (!dataReady) return;

      const padding = { top: 12, right: 10, bottom: 28, left: 52 };
      const plotWidth = width - padding.left - padding.right;
      const plotHeight = height - padding.top - padding.bottom;
      const maximum = Math.max(1, ...dailyRevenue.map((day) => day.total));

      context.font = '11px Inter, sans-serif';
      context.strokeStyle = '#e2e8f0';
      context.fillStyle = '#94a3b8';
      context.lineWidth = 1;
      for (let line = 0; line <= 3; line += 1) {
        const y = padding.top + (plotHeight / 3) * line;
        context.beginPath();
        context.moveTo(padding.left, y);
        context.lineTo(width - padding.right, y);
        context.stroke();
        context.textAlign = 'left';
        context.fillText(compactCurrency(maximum * (1 - line / 3)), 0, y + 4);
      }

      const points = dailyRevenue.map((day, index) => ({
        x: padding.left + (plotWidth / Math.max(dailyRevenue.length - 1, 1)) * index,
        y: padding.top + plotHeight - (day.total / maximum) * plotHeight
      }));
      const gradient = context.createLinearGradient(0, padding.top, 0, height);
      gradient.addColorStop(0, 'rgba(15, 118, 110, .24)');
      gradient.addColorStop(1, 'rgba(15, 118, 110, 0)');
      context.beginPath();
      context.moveTo(points[0].x, height - padding.bottom);
      points.forEach((point) => context.lineTo(point.x, point.y));
      context.lineTo(points.at(-1).x, height - padding.bottom);
      context.closePath();
      context.fillStyle = gradient;
      context.fill();
      context.beginPath();
      points.forEach((point, index) => {
        if (index === 0) context.moveTo(point.x, point.y);
        else context.lineTo(point.x, point.y);
      });
      context.strokeStyle = '#0f766e';
      context.lineWidth = 2.5;
      context.stroke();
      context.fillStyle = '#64748b';
      context.textAlign = 'center';
      [0, Math.floor((dailyRevenue.length - 1) / 2), dailyRevenue.length - 1].forEach((index) => {
        const date = dailyRevenue[index].date;
        context.fillText(date.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }), points[index].x, height - 8);
      });
      context.textAlign = 'start';
    };

    draw();
    window.addEventListener('resize', draw);
    return () => window.removeEventListener('resize', draw);
  }, [dailyRevenue, dataReady]);

  const categoryRows = !dataReady
    ? <p className="analysis-empty">{loading ? 'Carregando categorias…' : 'Categorias indisponíveis.'}</p>
    : categoryTotals.length
    ? categoryTotals.map((item, index) => (
      <div className="category-row" key={item.name}>
        <div className="category-label"><span>{item.name}</span><span>{item.value.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%</span></div>
        <div className="progress-track"><div className={`progress-value ${['', 'orange', 'blue', 'red'][index % 4]}`} style={{ width: `${Math.min(item.value, 100)}%` }} /></div>
      </div>
    ))
    : <p className="analysis-empty">Sem vendas por categoria neste período.</p>;

  const productRows = !dataReady
    ? <p className="analysis-empty">{loading ? 'Carregando produtos…' : 'Produtos indisponíveis.'}</p>
    : bestSellers.length
    ? bestSellers.map((product, index) => (
      <div className="product-row" key={product.name}>
        <span className="product-rank">{index + 1}</span>
        <div><div className="product-name">{product.name}</div><div className="product-detail">{product.quantity.toLocaleString('pt-BR', { maximumFractionDigits: 3 })} itens vendidos</div></div>
        <span className="product-total">{currency(product.revenue)}</span>
      </div>
    ))
    : <p className="analysis-empty">Sem produtos vendidos neste período.</p>;

  const exportReport = () => {
    const escapeCsv = (value) => `"${String(value).replace(/"/g, '""')}"`;
    const rows = [
      ['Indicador', 'Valor'],
      ['Período', `Últimos ${period} dias`],
      ['Faturamento', currency(revenue)],
      ['Vendas realizadas', salesCount],
      ['Ticket médio', currency(ticket)],
      ['Itens vendidos', itemsSold],
      [],
      ['Categoria', 'Participação do faturamento']
    ];
    categoryTotals.forEach((item) => rows.push([item.name, `${item.value.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`]));
    rows.push([], ['Produto', 'Quantidade vendida', 'Faturamento']);
    bestSellers.forEach((item) => rows.push([item.name, item.quantity, currency(item.revenue)]));
    const csv = `\uFEFF${rows.map((row) => row.map(escapeCsv).join(';')).join('\n')}`;
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'analise-mercado.csv';
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <AnalysisMarkup
      period={period}
      periodLabel={`Últimos ${period} dias`}
      onPeriodChange={(event) => setPeriod(Number(event.target.value))}
      onRefresh={() => void loadData()}
      isLoading={loading}
      ready={dataReady}
      error={error}
      updatedAt={updatedAt}
      chartRef={canvas}
      revenue={currency(revenue)}
      revenueMeta={comparison(revenue, previousRevenue)}
      sales={salesCount.toLocaleString('pt-BR')}
      salesMeta={comparison(salesCount, previousSalesCount)}
      ticket={currency(ticket)}
      ticketMeta={comparison(ticket, previousTicket)}
      items={itemsSold.toLocaleString('pt-BR', { maximumFractionDigits: 3 })}
      itemsMeta={comparison(itemsSold, previousItemsSold)}
      categories={categoryRows}
      topProducts={productRows}
      alerts={dataReady ? alerts : []}
      onExport={exportReport}
    />
  );
}
