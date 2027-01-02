# SistemaMercadoSuperMarket

## Desenvolvimento

Instale as dependências com `npm install` e execute `npm run dev`. Esse comando
inicia a API Express e o frontend React com Vite. O Vite fica disponível em
`http://localhost:5173` e encaminha as chamadas `/api` para o Express em
`http://localhost:3000`.

## Execução de produção

Execute `npm start`. O comando compila o frontend com Vite e inicia o Express,
que serve os arquivos gerados em `dist` e mantém as rotas `/api` existentes.
Se iniciar o servidor diretamente com `node server.js`, execute `npm run build`
antes para gerar o frontend.
As credenciais do Supabase continuam sendo lidas pelo backend a partir do
arquivo `.env`; nunca configure a chave secreta no frontend.

## Instalação como PWA

O sistema pode ser instalado como aplicativo pelo navegador quando servido por
HTTPS (ou em `localhost`). Para testar a versão de produção localmente, execute
`npm start` e abra `http://localhost:3000`. No Chrome ou Edge, use a opção
**Instalar Sistema SuperMarket** no menu do navegador.

O PWA exige conexão com o servidor e com o Supabase para operar; o modo offline
não está habilitado para vendas ou consultas. A tela offline informa quando não
houver conexão. Em desenvolvimento com `npm run dev`, o service worker não é
registrado para evitar interferência no recarregamento do Vite.

## Fornecedores e pedidos de compra

Antes de usar **Fornecedores** e **Contas a Pagar**, execute
[`suppliers-purchase-orders.sql`](./supabase/suppliers-purchase-orders.sql) no
SQL Editor do Supabase. Se já tinha aplicado uma versão anterior do script,
execute-o novamente para criar e preencher as despesas. A API exige uma
`SUPABASE_SERVICE_ROLE_KEY` válida no servidor e permite a gestão somente a
usuários administradores.

O mesmo script cria a tabela de despesas a pagar, transforma os pedidos de compra
existentes em despesas e instala o gatilho que cadastra automaticamente uma
despesa para cada novo pedido. O vencimento é calculado com o prazo de pagamento
do fornecedor; despesas manuais podem ser cadastradas e marcadas como pagas na
tela **Contas a Pagar**. Execute novamente o script para instalar a exclusão
protegida de pedidos com falha no envio de e-mail. A exclusão também remove a
despesa vinculada; pedidos recebidos não podem ser excluídos. Se a despesa
estiver marcada como paga, uma confirmação adicional exige que o administrador
verifique que o pagamento não aconteceu antes de remover o registro de teste. O
mesmo script instala a edição de pedidos em aberto com falha no envio; a
alteração atualiza também o valor da despesa pendente, mas não envia o e-mail
automaticamente. Despesas pagas não podem ser editadas.

O e-mail do pedido solicita ao fornecedor que responda com o XML da NF-e e o
DANFE em PDF. A resposta chega à caixa de entrada usada como remetente; um
administrador pode então anexar os arquivos aos detalhes do pedido. Execute o
script para criar o bucket privado de notas fiscais. O sistema aceita arquivos
PDF/XML de até 5 MB e não importa respostas de e-mail automaticamente.

Para outros provedores SMTP, configure `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`,
`SMTP_USER`, `SMTP_PASSWORD` e `SMTP_FROM` no `.env` (o modo padrão é
`SMTP_AUTH_TYPE=password`).

Ao criar ou reenviar um pedido, escolha Gmail ou Outlook/Hotmail como remetente.
O e-mail cadastrado para o fornecedor pode ser de qualquer provedor. Configure as
duas contas como variáveis privadas no ambiente do backend (por exemplo, em
**Render > Environment**); não coloque senhas ou tokens no frontend.

### Gmail

Para enviar usando uma conta Gmail, ative a verificação em duas etapas na conta
Google e crie uma senha de app nas configurações de segurança. Use a senha de
app (não a senha normal da conta) como `GMAIL_SMTP_PASSWORD`, e configure
`GMAIL_SMTP_USER` com o endereço remetente. Opcionalmente, defina `GMAIL_SMTP_FROM`
para personalizar o nome exibido. Reinicie o backend após salvar as variáveis.

### Outlook pessoal (Hotmail/Outlook/Live)

O envio por uma conta Microsoft pessoal usa OAuth2 e a API Microsoft Graph; não
use a senha normal da conta nem crie um segredo de cliente.

1. Em **Microsoft Entra > App registrations**, registre o aplicativo para contas
   pessoais da Microsoft. Em **Manifesto**, configure
   `signInAudience` como `PersonalMicrosoftAccount`, `isFallbackPublicClient`
   como `true` e `api.requestedAccessTokenVersion` como `2`.
2. Em **Permissões de APIs**, adicione **Microsoft Graph > Permissões delegadas >
   Mail.Send**. Habilite o fluxo de cliente público em **Authentication**.
3. Configure `OUTLOOK_SMTP_USER` com o endereço da conta e `OUTLOOK_CLIENT_ID`
   com o ID do aplicativo.
4. No terminal, na pasta do projeto, execute `npm run smtp:authorize`. Siga o
   link e o código exibidos e autorize o acesso à conta. O script salva
   `OUTLOOK_REFRESH_TOKEN` no `.env` sem mostrá-lo. Copie essa variável para o
   ambiente privado do Render; nunca a envie pelo chat.
5. Salve as variáveis no Render e publique o código atualizado.

Mantenha `.env` privado e nunca envie senha ou token por chat. Se a autorização
ou o SMTP falhar, o pedido continua salvo e pode ser reenviado em **Pedidos de
Compra** depois de corrigir a configuração. Evite reenviar um pedido já recebido,
a menos que queira enviar outra cópia ao fornecedor.

## Controle de estoque

Depois de executar `suppliers-purchase-orders.sql` e de já existir a tabela
`public.produtos`, execute [`stock-management.sql`](./supabase/stock-management.sql)
no SQL Editor do Supabase. A tela de estoque usa os produtos cadastrados e
registra cada ajuste no histórico. Ajustes e recebimentos são feitos no banco
em uma única transação e exigem `SUPABASE_SERVICE_ROLE_KEY` configurada somente
no servidor.

Novos pedidos de compra exigem selecionar produtos cadastrados. Ao marcar um
pedido como recebido, as quantidades dos itens são adicionadas ao estoque e
registradas no histórico antes de o pedido mudar de status. Pedidos antigos
sem vínculo por ID ainda podem ser recebidos quando o código do item coincide
exatamente com o código ou código de barras de um produto. Se não houver
correspondência, o recebimento é bloqueado sem alterar o pedido nem o estoque;
vincule o item ao produto correto antes de tentar novamente.

## PDV e dashboard

O histórico de vendas do PDV, o dashboard, a página Análise e os Relatórios de
Vendas dependem das tabelas `public.pdv_sales` e `public.pdv_sale_items`. No SQL
Editor do Supabase, aplique os scripts nesta ordem:

1. `suppliers-purchase-orders.sql`, necessário para as tabelas usadas pelo
   controle de estoque;
2. `stock-management.sql`, depois de existir `public.produtos`;
3. `pdv-shifts.sql`, que cria os turnos dos caixas;
4. `pdv-sales.sql`, que cria as vendas e a função transacional do PDV;
5. `pdv-cash-management.sql`, para registrar entradas e sangrias vinculadas a
   turnos abertos;
6. `pdv-sale-reversals.sql`, para permitir cancelamentos e devoluções totais;
7. `pdv-pix-payments.sql`, para gerar cobranças Pix do Mercado Pago e concluir a
   venda somente após a confirmação do pagamento.

Configure `SUPABASE_SERVICE_ROLE_KEY` no backend e confirme que `SUPABASE_URL`
aponta para o mesmo projeto Supabase onde os scripts foram executados. Depois,
reinicie o servidor e atualize o dashboard.

Somente administradores podem cancelar ou devolver uma venda inteira. O estoque
é reposto e o motivo fica registrado numa única transação. O sistema não envia
dinheiro ao cliente: o reembolso fica pendente até que o administrador o faça
fora do sistema, pelo meio original, e confirme a operação no histórico de vendas.

**Controle de Caixa** usa os turnos e vendas do PDV; entradas e sangrias exigem
`pdv-cash-management.sql`. O dinheiro esperado é calculado com o fundo inicial,
vendas em dinheiro e movimentações registradas. **Fluxo de Caixa** mostra vendas
registradas e despesas marcadas como pagas, sem prever vendas futuras nem mostrar
um saldo bancário. O Pix de QR integrado só entra como venda após a confirmação do
Mercado Pago; pagamentos registrados manualmente e pagamentos por cartão não têm
liquidação confirmada pelo sistema.

### Pix do PDV

O botão **Gerar QR Pix Mercado Pago** cria uma order dinâmica e mostra o QR e o
código copia e cola. O sistema consulta o status diretamente no Mercado Pago e
só conclui a venda após confirmar o status `processed`, a referência e o valor da
order. O estoque fica reservado enquanto o pagamento aguarda; se a cobrança
expirar ou for cancelada no provedor, o estoque é liberado. O caixa não pode ser
fechado enquanto houver Pix pendente.

Para bases já configuradas, execute [`pdv-third-register.sql`](./supabase/pdv-third-register.sql)
no SQL Editor do Supabase para permitir o número 3 nos turnos e nas vendas. O
script pode ser executado novamente sem recriar os dados.

Configure no backend (ou nas variáveis do Render) `MERCADOPAGO_ACCESS_TOKEN`,
`MERCADOPAGO_POS_ID_CAIXA_1`, `MERCADOPAGO_POS_ID_CAIXA_2` e
`MERCADOPAGO_POS_ID_CAIXA_3` para habilitar o Pix integrado nos respectivos
caixas. Comece com a credencial de teste, a loja e os PDVs de teste criados no
Mercado Pago; nunca coloque o token no frontend, no GitHub ou em mensagens.
Configure também a URL
HTTPS `https://SEU-DOMINIO/api/webhooks/mercadopago` como notificação do tópico
**Order** da aplicação Mercado Pago. O webhook não é usado como prova de
pagamento: o servidor consulta novamente a order na API autenticada antes de
alterar a venda. A tela do PDV também consulta o status enquanto aguarda.

O registro manual de pagamento Pix continua disponível para pagamentos
recebidos por fora do QR integrado e deve ser usado somente após conferir o
recebimento. A integração Cielo ainda não está habilitada nesta etapa.

## Cadastro de clientes

Antes de cadastrar ou listar clientes, execute
[`customers.sql`](./supabase/customers.sql) no SQL Editor do Supabase. O acesso
à tabela é feito pela API do servidor e restrito a administradores; mantenha
`SUPABASE_SERVICE_ROLE_KEY` somente no backend. CPF/CNPJ é armazenado somente
com dígitos e não pode se repetir.

## Imagens de produtos

Para permitir imagens no cadastro de produtos, execute
[`product-images.sql`](./supabase/product-images.sql) no SQL Editor do Supabase
e configure `SUPABASE_SERVICE_ROLE_KEY` somente no backend. O formulário aceita
uma imagem PNG, JPG ou WEBP de até 5 MB; ela é armazenada no bucket público
`product-images` e a URL fica registrada em `public.produtos.imagem_url`.
