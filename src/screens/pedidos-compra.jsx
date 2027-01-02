import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import pageCss from '../../ProjetoSuperMarket/pedidos-compra/style.css?inline';
import sidebarCss from '../../ProjetoSuperMarket/sidebar.css?inline';
import Sidebar from '../Sidebar.jsx';
import { authorizedFetch } from '../auth.js';
import { supplierApi } from '../supplierApi.js';
import './pedidos-compra.css';

const currency = (value) => Number(value || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const date = (value) => value ? new Date(`${String(value).slice(0, 10)}T00:00:00`).toLocaleDateString('pt-BR') : '—';
const fileSize = (value) => value < 1024 * 1024
  ? `${Math.max(1, Math.round(value / 1024))} KB`
  : `${(value / (1024 * 1024)).toFixed(1)} MB`;
const statuses = { ordered: 'Em aberto', received: 'Recebido', cancelled: 'Cancelado' };

export default function PedidosCompraScreen() {
  const navigate = useNavigate();
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState(null);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [selected, setSelected] = useState(null);
  const [busy, setBusy] = useState(false);
  const [emailProvider, setEmailProvider] = useState('gmail');
  const [products, setProducts] = useState([]);
  const [editing, setEditing] = useState(false);
  const [editForm, setEditForm] = useState({ data_entrega: '', observacoes: '' });
  const [editItems, setEditItems] = useState([]);

  const loadOrders = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const result = await supplierApi('/purchase-orders');
      setOrders(result.data || []);
    } catch (loadError) {
      setError(loadError.message || 'Não foi possível carregar os pedidos.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadOrders(); }, [loadOrders]);

  const filtered = useMemo(() => {
    const term = search.trim().toLocaleLowerCase('pt-BR');
    return orders.filter((order) => {
      const matchesTerm = !term || [order.numero, order.fornecedor?.nome]
        .some((value) => String(value || '').toLocaleLowerCase('pt-BR').includes(term));
      return matchesTerm && (!status || order.status === status);
    });
  }, [orders, search, status]);

  const openOrders = orders.filter((order) => order.status === 'ordered');
  const failedEmails = orders.filter((order) => order.email_status !== 'sent');
  const showNotice = (text, type = 'success') => {
    setNotice({ text, type });
    window.setTimeout(() => setNotice(null), 5000);
  };

  const showOrder = async (order) => {
    setSelected(order);
    setEditing(false);
    setEmailProvider(order.email_provider || 'gmail');
    try {
      const result = await supplierApi(`/purchase-orders/${order.id}`);
      setSelected(result.data);
      setEmailProvider(result.data.email_provider || 'gmail');
    } catch (detailError) {
      showNotice(detailError.message || 'Não foi possível carregar o pedido.', 'error');
    }
  };

  const resend = async (order) => {
    setBusy(true);
    try {
      const result = await supplierApi(`/purchase-orders/${order.id}/send`, {
        method: 'POST',
        body: JSON.stringify({ email_provider: emailProvider })
      });
      await loadOrders();
      setSelected((current) => current ? { ...current, ...result.data } : current);
      showNotice(result.warning || 'Pedido enviado ao fornecedor.');
    } catch (sendError) {
      await loadOrders();
      showNotice(sendError.message || 'Não foi possível enviar o pedido.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const changeStatus = async (order, nextStatus) => {
    setBusy(true);
    try {
      const result = await supplierApi(`/purchase-orders/${order.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus })
      });
      setSelected((current) => current ? { ...current, ...result.data } : current);
      await loadOrders();
      showNotice(nextStatus === 'received' ? 'Pedido marcado como recebido.' : 'Pedido cancelado.');
    } catch (statusError) {
      showNotice(statusError.message || 'Não foi possível atualizar o pedido.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const deleteFailedOrder = async (order) => {
    const confirmed = window.confirm(
      `Excluir permanentemente o pedido ${order.numero}? A despesa vinculada também será removida.`
    );
    if (!confirmed) return;

    setBusy(true);
    try {
      const path = `/purchase-orders/${order.id}`;
      const removeOrder = (confirmPaidExpense) => supplierApi(path, {
        method: 'DELETE',
        body: JSON.stringify({ confirm_paid_expense: confirmPaidExpense })
      });
      try {
        await removeOrder(false);
      } catch (deleteError) {
        if (!deleteError.data?.confirm_paid_expense) throw deleteError;
        const confirmPaidExpense = window.confirm(
          'A despesa vinculada está marcada como paga. Você confirmou que nenhum pagamento aconteceu e que este registro de teste pode ser removido?'
        );
        if (!confirmPaidExpense) return;
        await removeOrder(true);
      }
      setOrders((current) => current.filter((item) => item.id !== order.id));
      setSelected(null);
      showNotice('Pedido com falha excluído.');
    } catch (deleteError) {
      showNotice(deleteError.message || 'Não foi possível excluir o pedido.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const startEditing = async (order) => {
    setBusy(true);
    try {
      const result = await supplierApi('/products');
      const availableProducts = result.data || [];
      setProducts(availableProducts);
      setEditForm({
        data_entrega: String(order.data_entrega || '').slice(0, 10),
        observacoes: order.observacoes || ''
      });
      setEditItems((order.itens || []).map((item) => {
        const product = availableProducts.find((candidate) =>
          Number(candidate.id) === Number(item.produto_id)
        ) || availableProducts.find((candidate) => (
          item.codigo &&
          (candidate.codigo === item.codigo || candidate.codigo_barras === item.codigo)
        ));
        return {
          produto_id: product ? String(product.id) : '',
          nome: product?.nome || item.nome || '',
          codigo: product?.codigo || product?.codigo_barras || item.codigo || '',
          unidade: product?.unidade || item.unidade || 'un',
          quantidade: String(item.quantidade ?? '1'),
          preco_unitario: String(item.preco_unitario ?? '0')
        };
      }));
      setEditing(true);
    } catch (loadError) {
      showNotice(loadError.message || 'Não foi possível carregar os produtos para edição.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const setEditItemField = (index, field, value) => {
    setEditItems((items) => items.map((item, itemIndex) =>
      itemIndex === index ? { ...item, [field]: value } : item
    ));
  };

  const selectEditProduct = (index, productId) => {
    const product = products.find((item) => String(item.id) === productId);
    setEditItems((items) => items.map((item, itemIndex) => (
      itemIndex === index
        ? product
          ? {
            ...item,
            produto_id: String(product.id),
            nome: product.nome,
            codigo: product.codigo || product.codigo_barras || '',
            unidade: product.unidade || 'un',
            preco_unitario: item.preco_unitario || String(product.preco_custo ?? '')
          }
          : { ...item, produto_id: '', nome: '', codigo: '', unidade: 'un' }
        : item
    )));
  };

  const editTotal = editItems.reduce((total, item) => (
    total + (Number(String(item.quantidade).replace(',', '.')) || 0) *
      (Number(String(item.preco_unitario).replace(',', '.')) || 0)
  ), 0);

  const saveOrderEdit = async (event) => {
    event.preventDefault();
    setBusy(true);
    try {
      const result = await supplierApi(`/purchase-orders/${selected.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          data_entrega: editForm.data_entrega || null,
          observacoes: editForm.observacoes,
          itens: editItems.map((item) => ({
            ...item,
            produto_id: Number(item.produto_id),
            quantidade: Number(String(item.quantidade).replace(',', '.')),
            preco_unitario: Number(String(item.preco_unitario).replace(',', '.'))
          }))
        })
      });
      const updatedOrder = { ...selected, ...result.data };
      setSelected(updatedOrder);
      setOrders((current) => current.map((item) => (
        item.id === updatedOrder.id ? { ...item, ...updatedOrder } : item
      )));
      setEditing(false);
      showNotice('Pedido atualizado. Reenvie o e-mail quando estiver pronto.');
    } catch (saveError) {
      showNotice(saveError.message || 'Não foi possível atualizar o pedido.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const uploadInvoice = async (event) => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file || !selected) return;
    if (file.size > 5 * 1024 * 1024) {
      showNotice('Cada nota fiscal deve ter no máximo 5 MB.', 'error');
      input.value = '';
      return;
    }

    setBusy(true);
    try {
      const dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          if (typeof reader.result !== 'string') {
            reject(new Error('Não foi possível ler o arquivo selecionado.'));
            return;
          }
          resolve(reader.result);
        };
        reader.onerror = () => reject(new Error('Não foi possível ler o arquivo selecionado.'));
        reader.readAsDataURL(file);
      });
      const result = await supplierApi(`/purchase-orders/${selected.id}/invoices`, {
        method: 'POST',
        body: JSON.stringify({ filename: file.name, data_url: dataUrl })
      });
      setSelected((current) => current
        ? { ...current, notas_fiscais: [result.data, ...(current.notas_fiscais || [])] }
        : current);
      showNotice('Nota fiscal anexada ao pedido.');
    } catch (uploadError) {
      showNotice(uploadError.message || 'Não foi possível anexar a nota fiscal.', 'error');
    } finally {
      setBusy(false);
      input.value = '';
    }
  };

  const downloadInvoice = async (invoice) => {
    setBusy(true);
    try {
      const response = await authorizedFetch(
        `/api/purchase-orders/${selected.id}/invoices/${invoice.id}/download`
      );
      if (!response.ok) {
        const result = await response.json().catch(() => ({}));
        throw new Error(result.error || 'Não foi possível baixar a nota fiscal.');
      }
      const objectUrl = URL.createObjectURL(await response.blob());
      const link = document.createElement('a');
      link.href = objectUrl;
      link.download = invoice.original_filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    } catch (downloadError) {
      showNotice(downloadError.message || 'Não foi possível baixar a nota fiscal.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const removeInvoice = async (invoice) => {
    if (!window.confirm(`Remover o anexo "${invoice.original_filename}" deste pedido?`)) return;
    setBusy(true);
    try {
      await supplierApi(`/purchase-orders/${selected.id}/invoices/${invoice.id}`, {
        method: 'DELETE'
      });
      setSelected((current) => current
        ? {
          ...current,
          notas_fiscais: (current.notas_fiscais || []).filter((item) => item.id !== invoice.id)
        }
        : current);
      showNotice('Anexo removido do pedido.');
    } catch (removeError) {
      showNotice(removeError.message || 'Não foi possível remover o anexo.', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <style>{pageCss}</style><style>{sidebarCss}</style>
      <div className="legacy-screen purchase-screen">
        <Sidebar />
        <div className="mobile-overlay" id="overlay" />
        <main className="main" id="main">
          <header className="header"><div className="header-left">
            <button className="menu-toggle" data-legacy-action="toggleSidebar()" aria-label="Abrir menu"><svg viewBox="0 0 24 24"><path d="M3 18h18v-2H3v2zm0-5h18v-2H3v2zm0-7v2h18V6H3z" /></svg></button>
            <h1 className="header-title">Pedidos de Compra</h1>
          </div></header>
          <section className="page-content">
            <div className="breadcrumb"><a href="/dashboard">Início</a><span>/</span><a href="/fornecedores">Fornecedores</a><span>/</span><span>Pedidos de compra</span></div>
            <div className="purchase-intro"><div><span className="supplier-eyebrow">COMPRAS E ABASTECIMENTO</span><h2>Pedidos de compra</h2><p>Acompanhe solicitações, entregas e o envio de cada pedido ao fornecedor.</p></div><button type="button" className="button" onClick={() => navigate('/fornecedores')}>＋ Novo pedido</button></div>
            {notice && <div className={`purchase-alert ${notice.type}`} role="status"><span>{notice.text}</span><button type="button" onClick={() => setNotice(null)} aria-label="Fechar aviso">×</button></div>}
            {error && <div className="purchase-alert error" role="alert"><span>{error}</span><button type="button" onClick={loadOrders}>Tentar novamente</button></div>}
            <div className="purchase-stats">
              <article><span className="purchase-stat-icon indigo">▤</span><div><span>Pedidos registrados</span><strong>{orders.length}</strong></div></article>
              <article><span className="purchase-stat-icon amber">◷</span><div><span>Em aberto</span><strong>{openOrders.length}</strong></div></article>
              <article><span className="purchase-stat-icon green">✓</span><div><span>Recebidos</span><strong>{orders.filter((order) => order.status === 'received').length}</strong></div></article>
              <article><span className="purchase-stat-icon rose">✉</span><div><span>Aguardando envio</span><strong>{failedEmails.length}</strong></div></article>
            </div>
            <section className="panel purchase-panel">
              <div className="purchase-toolbar">
                <label className="purchase-search"><span>⌕</span><input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Buscar por pedido ou fornecedor" aria-label="Buscar pedido" /></label>
                <select aria-label="Filtrar por status" value={status} onChange={(event) => setStatus(event.target.value)}><option value="">Todos os status</option><option value="ordered">Em aberto</option><option value="received">Recebidos</option><option value="cancelled">Cancelados</option></select>
                <span>{filtered.length} pedido{filtered.length === 1 ? '' : 's'}</span>
              </div>
              <div className="table-wrap">
                <table className="purchase-table">
                  <thead><tr><th>Pedido</th><th>Fornecedor</th><th>Emissão</th><th>Previsão</th><th>Itens</th><th>Total</th><th>Status</th><th>E-mail</th><th><span className="sr-only">Ações</span></th></tr></thead>
                  <tbody>{filtered.map((order) => <tr key={order.id}>
                    <td><strong>{order.numero}</strong></td>
                    <td><strong>{order.fornecedor?.nome || 'Fornecedor removido'}</strong><small>{order.fornecedor?.email || 'E-mail não cadastrado'}</small></td>
                    <td>{date(order.created_at)}</td>
                    <td>{date(order.data_entrega)}</td>
                    <td>{order.itens?.length || 0}</td>
                    <td><strong>{currency(order.total)}</strong></td>
                    <td><span className={`purchase-status ${order.status}`}>{statuses[order.status] || order.status}</span></td>
                    <td><span className={`purchase-mail-status ${order.email_status}`}>{order.email_status === 'sent' ? 'Enviado' : order.email_status === 'failed' ? 'Falhou' : 'Pendente'}</span></td>
                    <td><button type="button" className="purchase-view-button" onClick={() => showOrder(order)} aria-label={`Ver pedido ${order.numero}`}>↗</button></td>
                  </tr>)}</tbody>
                </table>
                {!loading && !filtered.length && <div className="purchase-empty"><strong>{orders.length ? 'Nenhum pedido encontrado' : 'Ainda não há pedidos de compra'}</strong><p>{orders.length ? 'Altere os filtros e tente novamente.' : 'Crie um pedido na tela de Fornecedores para começar.'}</p>{!orders.length && <button type="button" className="button" onClick={() => navigate('/fornecedores')}>Ir para fornecedores</button>}</div>}
                {loading && <div className="purchase-empty" role="status">Carregando pedidos…</div>}
              </div>
            </section>
          </section>
        </main>
      </div>

      {selected && <div className="purchase-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) setSelected(null); }}>
        <section className="purchase-modal" role="dialog" aria-modal="true" aria-labelledby="purchaseDetailTitle">
          <header className="purchase-modal-head"><div><span className="supplier-eyebrow">DETALHES DO PEDIDO</span><h2 id="purchaseDetailTitle">{selected.numero}</h2></div><button type="button" className="purchase-close" onClick={() => setSelected(null)} aria-label="Fechar">×</button></header>
          <div className="purchase-detail-meta">
            <div><span>Fornecedor</span><strong>{selected.fornecedor?.nome || '—'}</strong><small>{selected.fornecedor?.email || 'E-mail não cadastrado'}</small></div>
            <div><span>Emissão</span><strong>{date(selected.created_at)}</strong></div>
            <div><span>Previsão de entrega</span><strong>{date(selected.data_entrega)}</strong></div>
            <div><span>Status</span><strong><span className={`purchase-status ${selected.status}`}>{statuses[selected.status] || selected.status}</span></strong></div>
          </div>
          {editing ? (
            <form id="purchase-edit-form" className="purchase-edit-form" onSubmit={saveOrderEdit}>
              <div className="purchase-edit-grid">
                <label className="purchase-edit-field"><span>Previsão de entrega</span><input type="date" value={editForm.data_entrega} onChange={(event) => setEditForm((current) => ({ ...current, data_entrega: event.target.value }))} /></label>
                <div className="purchase-edit-field"><span>Fornecedor</span><strong>{selected.fornecedor?.nome || '—'}</strong></div>
              </div>
              <div className="purchase-edit-items-head"><strong>Itens do pedido</strong><button type="button" className="purchase-edit-add" onClick={() => setEditItems((items) => [...items, { produto_id: '', nome: '', codigo: '', unidade: 'un', quantidade: '1', preco_unitario: '' }])}>+ Adicionar item</button></div>
              <div className="purchase-edit-items">
                {editItems.map((item, index) => (
                  <div className="purchase-edit-line" key={index}>
                    <label className="purchase-edit-field purchase-edit-product"><span>Produto</span><select required value={item.produto_id} onChange={(event) => selectEditProduct(index, event.target.value)}><option value="">Selecione um produto</option>{products.map((product) => <option key={product.id} value={product.id}>{product.nome} · {product.codigo || product.codigo_barras || 'sem código'}</option>)}</select></label>
                    <label className="purchase-edit-field"><span>Quantidade</span><input required type="number" min="0.01" step="0.01" value={item.quantidade} onChange={(event) => setEditItemField(index, 'quantidade', event.target.value)} /></label>
                    <label className="purchase-edit-field"><span>Unitário (R$)</span><input required type="number" min="0" step="0.01" value={item.preco_unitario} onChange={(event) => setEditItemField(index, 'preco_unitario', event.target.value)} /></label>
                    <button type="button" className="purchase-edit-remove" onClick={() => setEditItems((items) => items.filter((_, itemIndex) => itemIndex !== index))} disabled={editItems.length === 1} aria-label={`Remover item ${index + 1}`}>×</button>
                    <small className="purchase-edit-item-meta">{item.codigo || 'Sem código'} · {item.unidade.toUpperCase()}</small>
                  </div>
                ))}
              </div>
              <label className="purchase-edit-field"><span>Observações para o fornecedor</span><textarea rows="3" maxLength="2000" value={editForm.observacoes} onChange={(event) => setEditForm((current) => ({ ...current, observacoes: event.target.value }))} /></label>
              <div className="purchase-detail-total"><span>Total do pedido</span><strong>{currency(editTotal)}</strong></div>
              <p className="purchase-edit-hint">Salvar altera o pedido e a despesa pendente vinculada. O e-mail não será enviado até você clicar em “Reenviar e-mail”.</p>
            </form>
          ) : (
            <>
              <div className="purchase-item-table-wrap"><table className="purchase-item-table"><thead><tr><th>Produto</th><th>Código</th><th>Quantidade</th><th>Unitário</th><th>Subtotal</th></tr></thead><tbody>{(selected.itens || []).map((item, index) => <tr key={`${item.codigo || item.nome}-${index}`}><td><strong>{item.nome}</strong></td><td>{item.codigo || '—'}</td><td>{item.quantidade} {item.unidade || ''}</td><td>{currency(item.preco_unitario)}</td><td><strong>{currency(item.subtotal)}</strong></td></tr>)}</tbody></table></div>
              <div className="purchase-detail-total"><span>Total do pedido</span><strong>{currency(selected.total)}</strong></div>
              {selected.observacoes && <div className="purchase-notes"><span>Observações</span><p>{selected.observacoes}</p></div>}
              {selected.email_status !== 'sent' && selected.status !== 'cancelled' && <label className="purchase-provider-field"><span>Enviar pelo</span><select value={emailProvider} onChange={(event) => setEmailProvider(event.target.value)} disabled={busy}><option value="gmail">Gmail</option><option value="outlook">Outlook / Hotmail</option></select></label>}
            </>
          )}
          <div className={`purchase-mail-note ${selected.email_status}`}><span>{selected.email_status === 'sent' ? '✓' : '!'}</span><div><strong>{selected.email_status === 'sent' ? 'Pedido enviado por e-mail' : selected.email_status === 'failed' ? 'O envio do e-mail falhou' : 'Envio de e-mail pendente'}</strong><small>{selected.email_sent_at ? `Enviado em ${new Date(selected.email_sent_at).toLocaleString('pt-BR')}` : selected.email_error || 'Configure o SMTP para enviar ou reenviar este pedido.'}</small></div></div>
          <section className="purchase-invoices" aria-labelledby="purchaseInvoicesTitle">
            <div className="purchase-invoices-head">
              <div><strong id="purchaseInvoicesTitle">Notas fiscais</strong><small>Anexe os arquivos recebidos por e-mail. PDF ou XML, até 5 MB cada.</small></div>
              <label className={`purchase-invoice-upload${busy ? ' disabled' : ''}`}>
                {busy ? 'Aguarde…' : 'Anexar nota'}
                <input type="file" accept=".pdf,.xml,application/pdf,application/xml,text/xml" disabled={busy} onChange={uploadInvoice} />
              </label>
            </div>
            {selected.notas_fiscais?.length ? (
              <ul className="purchase-invoice-list">
                {selected.notas_fiscais.map((invoice) => (
                  <li key={invoice.id}>
                    <div><strong>{invoice.original_filename}</strong><small>{date(invoice.created_at)} · {fileSize(invoice.size_bytes)}</small></div>
                    <div className="purchase-invoice-actions">
                      <button type="button" disabled={busy} onClick={() => downloadInvoice(invoice)}>Baixar</button>
                      <button type="button" disabled={busy} onClick={() => removeInvoice(invoice)}>Remover</button>
                    </div>
                  </li>
                ))}
              </ul>
            ) : <p className="purchase-invoice-empty">Nenhuma nota fiscal anexada. Peça ao fornecedor o XML e o DANFE em PDF.</p>}
          </section>
          <footer className="purchase-modal-actions">
            {editing ? (
              <>
                <button type="button" className="button secondary" disabled={busy} onClick={() => setEditing(false)}>Cancelar edição</button>
                <button type="submit" className="button" form="purchase-edit-form" disabled={busy || !editItems.length}>{busy ? 'Salvando…' : 'Salvar alterações'}</button>
              </>
            ) : (
              <>
                {selected.email_status === 'failed' && selected.status === 'ordered' && <button type="button" className="button secondary" disabled={busy} onClick={() => startEditing(selected)}>Editar pedido</button>}
                {selected.email_status !== 'sent' && selected.status !== 'cancelled' && <button type="button" className="button secondary" disabled={busy || !selected.fornecedor?.email} onClick={() => resend(selected)}>{busy ? 'Enviando…' : 'Reenviar e-mail'}</button>}
                {selected.email_status === 'failed' && selected.status !== 'received' && <button type="button" className="purchase-delete-button" disabled={busy || Boolean(selected.notas_fiscais?.length)} title={selected.notas_fiscais?.length ? 'Remova os anexos da nota fiscal antes de excluir.' : undefined} onClick={() => deleteFailedOrder(selected)}>{selected.notas_fiscais?.length ? 'Remova os anexos para excluir' : 'Excluir pedido'}</button>}
                {selected.status === 'ordered' && <><button type="button" className="purchase-cancel-button" disabled={busy} onClick={() => changeStatus(selected, 'cancelled')}>Cancelar pedido</button><button type="button" className="button" disabled={busy} onClick={() => changeStatus(selected, 'received')}>Marcar recebido</button></>}
              </>
            )}
          </footer>
        </section>
      </div>}
    </>
  );
}
