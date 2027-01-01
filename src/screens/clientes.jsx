import { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { authorizedFetch } from '../auth.js';
import pageCss from '../../ProjetoSuperMarket/clientes/style.css?inline';
import sidebarCss from '../../ProjetoSuperMarket/sidebar.css?inline';
import customersCss from './customers.css?inline';
import Sidebar from '../Sidebar.jsx';

const PAGE_SIZE = 500;

async function fetchPage(offset) {
  const response = await authorizedFetch(`/api/customers?offset=${offset}`);
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || 'Não foi possível carregar os clientes.');
  return result.data || [];
}

function formatDocument(value) {
  const digits = String(value || '').replace(/\D/g, '');
  if (digits.length === 11) return digits.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4');
  if (digits.length === 14) return digits.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, '$1.$2.$3/$4-$5');
  return value || '—';
}

export default function clientesScreen() {
  const [customers, setCustomers] = useState([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState(null);
  const [updatingId, setUpdatingId] = useState(null);
  const location = useLocation();
  const navigate = useNavigate();

  const loadCustomers = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const allCustomers = [];
      let offset = 0;
      while (true) {
        const page = await fetchPage(offset);
        allCustomers.push(...page);
        if (page.length < PAGE_SIZE) break;
        offset += PAGE_SIZE;
      }
      setCustomers(allCustomers);
      setLoaded(true);
    } catch (failure) {
      setError(failure.message || 'Não foi possível carregar os clientes.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCustomers();
  }, [loadCustomers]);

  useEffect(() => {
    if (!location.state?.success) return;
    setNotice({ type: 'success', text: location.state.success });
    navigate(location.pathname, { replace: true, state: null });
  }, [location.pathname, location.state, navigate]);

  const filteredCustomers = useMemo(() => {
    const term = search.trim().toLocaleLowerCase('pt-BR');
    const digits = term.replace(/\D/g, '');
    if (!term) return customers;
    return customers.filter((customer) => {
      const searchable = [
        customer.nome,
        customer.documento,
        customer.telefone,
        customer.email
      ].join(' ').toLocaleLowerCase('pt-BR');
      return searchable.includes(term) || (digits && String(customer.documento || '').includes(digits));
    });
  }, [customers, search]);

  const monthStart = new Date();
  monthStart.setDate(1);
  monthStart.setHours(0, 0, 0, 0);
  const activeCount = customers.filter((customer) => customer.status === 'active').length;
  const newThisMonth = customers.filter((customer) => new Date(customer.created_at) >= monthStart).length;

  const changeStatus = async (customer) => {
    const status = customer.status === 'active' ? 'inactive' : 'active';
    setUpdatingId(customer.id);
    setNotice(null);
    try {
      const response = await authorizedFetch(`/api/customers/${customer.id}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status })
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || 'Não foi possível atualizar o cliente.');
      setCustomers((current) => current.map((item) => item.id === customer.id ? result.data : item));
      setNotice({ type: 'success', text: `Cliente ${status === 'active' ? 'ativado' : 'inativado'}.` });
    } catch (failure) {
      setNotice({ type: 'error', text: failure.message || 'Não foi possível atualizar o cliente.' });
    } finally {
      setUpdatingId(null);
    }
  };

  return <><style>{pageCss}</style><style>{sidebarCss}</style><style>{customersCss}</style><div className="legacy-screen customer-list-screen">
    <div className="app">
      <Sidebar />
      <main className="main">
        <header>
          <div className="header-left">
            <button className="menu" id="menu" type="button" aria-label="Abrir menu">
              <svg viewBox="0 0 24 24"><path d="M3 18h18v-2H3v2zm0-5h18v-2H3v2zm0-7v2h18V6H3z" /></svg>
            </button>
            <h1>Lista de Clientes</h1>
          </div>
          <span className="muted">Gerenciamento de clientes</span>
        </header>

        <section className="content">
          <div className="breadcrumb">
            Gerenciamento / Clientes /
            <strong style={{ color: '#667eea' }}>Lista de Clientes</strong>
          </div>
          <p className="subtitle">Consulte e gerencie os clientes cadastrados no sistema.</p>

          {error && <p className="customer-notice error" role="alert">{error}</p>}
          {notice && <p className={`customer-notice ${notice.type}`} role="status">{notice.text}</p>}

          <div className="stats">
            <div className="card">
              <span className="stat-number">{loading || !loaded ? '—' : customers.length.toLocaleString('pt-BR')}</span>
              <span className="muted">Total de clientes</span>
            </div>
            <div className="card">
              <span className="stat-number">{loading || !loaded ? '—' : activeCount.toLocaleString('pt-BR')}</span>
              <span className="muted">Clientes ativos</span>
            </div>
            <div className="card">
              <span className="stat-number">{loading || !loaded ? '—' : newThisMonth.toLocaleString('pt-BR')}</span>
              <span className="muted">Novos este mês</span>
            </div>
          </div>

          <div className="card">
            <div className="toolbar">
              <input
                className="search"
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Buscar por nome, CPF ou telefone"
                aria-label="Buscar clientes"
              />
              <div className="customer-page-actions">
                <button type="button" onClick={() => void loadCustomers()} disabled={loading}>
                  {loading ? 'Carregando…' : 'Atualizar'}
                </button>
                <a className="button primary" href="/adicionar-cliente">+ Cadastrar cliente</a>
              </div>
            </div>

            <div className="table-wrap">
              <table>
                <thead>
                  <tr><th>Nome</th><th>CPF/CNPJ</th><th>Telefone</th><th>Status</th><th>Ações</th></tr>
                </thead>
                <tbody>
                  {loading && <tr><td className="customer-load-state" colSpan="5">Carregando clientes…</td></tr>}
                  {!loading && loaded && filteredCustomers.map((customer) => (
                    <tr key={customer.id}>
                      <td>{customer.nome}</td>
                      <td>{formatDocument(customer.documento)}</td>
                      <td>{customer.telefone || '—'}</td>
                      <td>{customer.status === 'active'
                        ? <span className="status">Ativo</span>
                        : <span className="customer-status-inactive">Inativo</span>}</td>
                      <td>
                        <button
                          className="customer-status-toggle customer-row-action"
                          type="button"
                          onClick={() => void changeStatus(customer)}
                          disabled={updatingId !== null}
                          aria-label={`${customer.status === 'active' ? 'Inativar' : 'Ativar'} ${customer.nome}`}
                        >
                          {updatingId === customer.id ? 'Salvando…' : customer.status === 'active' ? 'Inativar' : 'Ativar'}
                        </button>
                      </td>
                    </tr>
                  ))}
                  {!loading && loaded && filteredCustomers.length === 0 && (
                    <tr><td className="customer-load-state" colSpan="5">
                      {customers.length ? 'Nenhum cliente corresponde à busca.' : 'Nenhum cliente cadastrado.'}
                    </td></tr>
                  )}
                  {!loading && !loaded && error && <tr><td className="customer-load-state" colSpan="5">Não foi possível carregar os clientes.</td></tr>}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      </main>
    </div>
  </div></>;
}
