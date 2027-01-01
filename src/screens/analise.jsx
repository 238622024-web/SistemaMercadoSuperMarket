import pageCss from '../../ProjetoSuperMarket/analise/style.css?inline';
import sidebarCss from '../../ProjetoSuperMarket/sidebar.css?inline';
import Sidebar from '../Sidebar.jsx';

export default function analiseScreen(props) {
  const metricValue = (value) => props.ready ? value : '—';
  const metricDetail = (value) => props.ready
    ? value
    : props.isLoading ? 'Carregando dados…' : 'Dados indisponíveis';
  const trendClass = (value) => `stat-meta${value.startsWith('↓') ? ' neutral' : ''}`;

  return <><style>{pageCss}</style><style>{sidebarCss}</style><div className="legacy-screen">
    <div className="app-container">
      <Sidebar />

      <main className="main-content" id="mainContent">
        <header className="header">
          <div className="header-left">
            <button className="menu-toggle" data-legacy-action="toggleSidebar()" aria-label="Abrir menu">
              <svg viewBox="0 0 24 24" fill="currentColor">
                <path d="M3 18h18v-2H3v2zm0-5h18v-2H3v2zm0-7v2h18V6H3z"></path>
              </svg>
            </button>
            <h1 className="header-title">Análise</h1>
          </div>
        </header>

        <div className="page-content">
          <div className="page-header">
            <div className="page-breadcrumb">
              <a href="/dashboard" className="breadcrumb-link">Início</a>
              <span>/</span>
              <span>Análise</span>
            </div>
            <p className="page-subtitle">
              Acompanhe os resultados reais de vendas e o estoque no período selecionado.
            </p>
          </div>

          <div className="dashboard-toolbar">
            <div>
              <h2>Visão geral do negócio</h2>
              <p>{props.updatedAt
                ? `Atualizado às ${props.updatedAt.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`
                : 'Indicadores calculados a partir das vendas registradas.'}</p>
            </div>
            <div className="toolbar-actions">
              <select className="period-select" id="periodSelect" aria-label="Período da análise" value={props.period} onChange={props.onPeriodChange}>
                <option value="7">Últimos 7 dias</option>
                <option value="30">Últimos 30 dias</option>
                <option value="90">Últimos 90 dias</option>
              </select>
              <button className="analysis-refresh-button" type="button" onClick={props.onRefresh} disabled={props.isLoading}>
                {props.isLoading ? 'Carregando…' : 'Atualizar'}
              </button>
              <button className="export-button" id="exportButton" type="button" onClick={props.onExport} disabled={!props.ready || props.isLoading}>
                <svg viewBox="0 0 24 24" fill="currentColor">
                  <path d="M5 20h14v-2H5v2zM19 9h-4V3H9v6H5l7 7 7-7z"></path>
                </svg>
                Exportar
              </button>
            </div>
          </div>

          {props.error && <div className="analysis-error" role="alert">{props.error}</div>}

          <div className="stats-grid">
            <article className="stat-card">
              <div className="stat-label">Faturamento</div>
              <div className="stat-value" id="revenueValue">{metricValue(props.revenue)}</div>
              <div className={trendClass(props.revenueMeta)}>{metricDetail(props.revenueMeta)}</div>
            </article>
            <article className="stat-card">
              <div className="stat-label">Vendas realizadas</div>
              <div className="stat-value" id="salesValue">{metricValue(props.sales)}</div>
              <div className={trendClass(props.salesMeta)}>{metricDetail(props.salesMeta)}</div>
            </article>
            <article className="stat-card">
              <div className="stat-label">Ticket médio</div>
              <div className="stat-value" id="ticketValue">{metricValue(props.ticket)}</div>
              <div className={trendClass(props.ticketMeta)}>{metricDetail(props.ticketMeta)}</div>
            </article>
            <article className="stat-card">
              <div className="stat-label">Itens vendidos</div>
              <div className="stat-value" id="itemsValue">{metricValue(props.items)}</div>
              <div className={trendClass(props.itemsMeta)}>{metricDetail(props.itemsMeta)}</div>
            </article>
          </div>

          <div className="analysis-grid">
            <section className="panel">
              <div className="panel-header">
                <div>
                  <div className="panel-title">Faturamento ao longo do período</div>
                  <div className="panel-caption">Faturamento diário · {props.periodLabel}</div>
                </div>
                {props.ready && <span className="analysis-live-badge">Dados do sistema</span>}
              </div>
              <div className="chart-wrap">
                {props.ready
                  ? <canvas id="salesChart" ref={props.chartRef} aria-label="Gráfico de faturamento por dia"></canvas>
                  : <p className="analysis-empty">{props.isLoading ? 'Carregando gráfico…' : 'Gráfico indisponível.'}</p>}
              </div>
            </section>

            <section className="panel">
              <div className="panel-header">
                <div>
                  <div className="panel-title">Vendas por categoria</div>
                  <div className="panel-caption">Participação no faturamento</div>
                </div>
              </div>
              <div className="category-list" id="categoryList">{props.categories}</div>
            </section>
          </div>

          <div className="bottom-grid">
            <section className="panel">
              <div className="panel-header">
                <div>
                  <div className="panel-title">Produtos mais vendidos</div>
                  <div className="panel-caption">Itens com maior saída · {props.periodLabel}</div>
                </div>
                <a className="panel-link" href="/produtos">Ver produtos</a>
              </div>
              <div className="product-list" id="productList">{props.topProducts}</div>
            </section>

            <section className="panel">
              <div className="panel-header">
                <div>
                  <div className="panel-title">Atenção necessária</div>
                  <div className="panel-caption">Alertas baseados no estoque atual</div>
                </div>
                <a className="panel-link" href="/estoque">Estoque</a>
              </div>
              <div className="alert-list">
                {!props.ready
                  ? <p className="analysis-empty">{props.isLoading ? 'Carregando estoque…' : 'Alertas indisponíveis.'}</p>
                  : props.alerts.length
                    ? props.alerts.map((alert, index) => <div className={`alert-item${alert.critical ? ' critical' : ''}`} key={`${alert.name}-${alert.title}-${index}`}>
                      <span className="alert-icon" aria-hidden="true">!</span>
                      <div>
                        <div className="alert-name">{alert.title}: {alert.name}</div>
                        <div className="alert-detail">{alert.detail}</div>
                      </div>
                    </div>)
                    : <p className="analysis-empty">Nenhum alerta de estoque no momento.</p>}
              </div>
            </section>
          </div>
        </div>
      </main>
    </div>

    <div className="sidebar-overlay" id="sidebarOverlay"></div>
  </div></>;
}
