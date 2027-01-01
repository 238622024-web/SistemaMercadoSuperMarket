import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { authorizedFetch } from '../auth.js';
import pageCss from '../../ProjetoSuperMarket/adicionar-cliente/style.css?inline';
import sidebarCss from '../../ProjetoSuperMarket/sidebar.css?inline';
import customersCss from './customers.css?inline';
import Sidebar from '../Sidebar.jsx';

export default function adicionar_clienteScreen() {
  const navigate = useNavigate();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const saveCustomer = async (event) => {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setError('');

    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form));
    try {
      const response = await authorizedFetch('/api/customers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(values)
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || 'Não foi possível salvar o cliente.');
      navigate('/clientes', { state: { success: 'Cliente cadastrado com sucesso.' } });
    } catch (failure) {
      setError(failure.message || 'Não foi possível salvar o cliente.');
    } finally {
      setSaving(false);
    }
  };

  return <><style>{pageCss}</style><style>{sidebarCss}</style><style>{customersCss}</style><div className="legacy-screen customer-form-screen">
    <div className="app">
      <Sidebar />
      <main className="main">
        <header>
          <button className="menu" id="menu" type="button" aria-label="Abrir menu">
            <svg viewBox="0 0 24 24"><path d="M3 18h18v-2H3v2zm0-5h18v-2H3v2zm0-7v2h18V6H3z" /></svg>
          </button>
          <h1>Cadastrar Cliente</h1>
        </header>
        <section className="content">
          <div className="breadcrumb">
            Gerenciamento / Clientes /
            <strong style={{ color: '#667eea' }}>Cadastrar Cliente</strong>
          </div>
          <p className="subtitle">Preencha os dados para cadastrar um novo cliente.</p>
          <div className="card">
            <h2>Dados do cliente</h2>
            <form id="clientForm" onSubmit={saveCustomer}>
              <div className="form-grid">
                <div className="field full">
                  <label htmlFor="customerName">Nome completo *</label>
                  <input id="customerName" name="nome" required minLength="2" maxLength="120" placeholder="Digite o nome do cliente" autoComplete="name" />
                </div>
                <div className="field">
                  <label htmlFor="customerDocument">CPF/CNPJ</label>
                  <input id="customerDocument" name="documento" inputMode="numeric" maxLength="18" placeholder="000.000.000-00" />
                </div>
                <div className="field">
                  <label htmlFor="customerPhone">Telefone</label>
                  <input id="customerPhone" name="telefone" type="tel" inputMode="tel" maxLength="30" placeholder="(00) 00000-0000" autoComplete="tel" />
                </div>
                <div className="field">
                  <label htmlFor="customerEmail">E-mail</label>
                  <input id="customerEmail" name="email" type="email" maxLength="254" placeholder="cliente@email.com" autoComplete="email" />
                </div>
                <div className="field">
                  <label htmlFor="customerStatus">Status</label>
                  <select id="customerStatus" name="status" defaultValue="active">
                    <option value="active">Ativo</option>
                    <option value="inactive">Inativo</option>
                  </select>
                </div>
                <div className="field full">
                  <label htmlFor="customerAddress">Endereço</label>
                  <input id="customerAddress" name="endereco" maxLength="300" placeholder="Rua, número, bairro e cidade" autoComplete="street-address" />
                </div>
              </div>
              {error && <p className="customer-notice error" role="alert">{error}</p>}
              <div className="actions">
                <a className="button cancel" href="/clientes">Cancelar</a>
                <button className="primary" type="submit" disabled={saving}>{saving ? 'Salvando…' : 'Salvar cliente'}</button>
              </div>
            </form>
          </div>
        </section>
      </main>
    </div>
  </div></>;
}
