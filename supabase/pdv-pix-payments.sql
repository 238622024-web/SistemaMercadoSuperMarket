alter table public.pdv_sales
    drop constraint if exists pdv_sales_status_check;

alter table public.pdv_sales
    add constraint pdv_sales_status_check
    check (status in ('pending_payment', 'completed', 'cancelled', 'returned'));

create unique index if not exists pdv_sales_one_pending_pix_per_shift_idx
    on public.pdv_sales (shift_id)
    where status = 'pending_payment';

create table if not exists public.pdv_pix_payments (
    id uuid primary key default gen_random_uuid(),
    sale_id bigint not null unique references public.pdv_sales(id) on delete restrict,
    provider text not null check (provider in ('mercadopago')),
    provider_order_id text unique,
    external_reference text not null unique,
    idempotency_key uuid not null unique,
    amount numeric(14, 2) not null check (amount > 0),
    qr_data text,
    expires_at timestamptz not null,
    status text not null check (status in ('creating', 'pending', 'paid', 'expired', 'cancelled', 'failed')),
    provider_status text,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    check ((status = 'creating' and qr_data is null) or status <> 'creating'),
    check (status <> 'pending' or (provider_order_id is not null and qr_data is not null))
);

alter table public.pdv_pix_payments enable row level security;
grant all on table public.pdv_pix_payments to service_role;

create or replace function public.begin_pdv_pix_payment(
    p_shift_id uuid,
    p_operator_id uuid,
    p_items jsonb,
    p_idempotency_key uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    v_sale jsonb;
    v_sale_id bigint;
    v_sale_number text;
    v_amount numeric(14, 2);
    v_payment_id uuid;
begin
    if p_idempotency_key is null then
        raise exception 'Identificador de cobrança Pix inválido.';
    end if;

    select id into v_payment_id
      from public.pdv_pix_payments
     where idempotency_key = p_idempotency_key;
    if found then
        return jsonb_build_object('payment_id', v_payment_id, 'reused', true);
    end if;

    v_sale := public.complete_pdv_sale(p_shift_id, p_operator_id, 'pix', p_items);
    v_sale_id := (v_sale->>'id')::bigint;
    v_sale_number := v_sale->>'sale_number';
    v_amount := (v_sale->>'total')::numeric;

    update public.pdv_sales
       set status = 'pending_payment'
     where id = v_sale_id;

    insert into public.pdv_pix_payments (
        sale_id, provider, external_reference, idempotency_key, amount, expires_at, status
    ) values (
        v_sale_id, 'mercadopago', v_sale_number, p_idempotency_key,
        v_amount, now() + interval '10 minutes', 'creating'
    )
    returning id into v_payment_id;

    return jsonb_build_object(
        'payment_id', v_payment_id,
        'sale_id', v_sale_id,
        'sale_number', v_sale_number,
        'shift_id', v_sale->>'shift_id',
        'register_number', v_sale->>'register_number',
        'amount', v_amount,
        'external_reference', v_sale_number,
        'idempotency_key', p_idempotency_key,
        'expires_at', now() + interval '10 minutes',
        'status', 'creating',
        'reused', false
    );
end;
$$;

create or replace function public.set_pdv_pix_payment_qr(
    p_payment_id uuid,
    p_provider_order_id text,
    p_qr_data text,
    p_provider_status text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    v_payment public.pdv_pix_payments%rowtype;
begin
    if p_payment_id is null
       or char_length(coalesce(p_provider_order_id, '')) not between 1 and 100
       or char_length(coalesce(p_qr_data, '')) not between 1 and 5000 then
        raise exception 'Os dados da cobrança Pix são inválidos.';
    end if;

    select * into v_payment
      from public.pdv_pix_payments
     where id = p_payment_id
     for update;
    if not found then
        raise exception 'Cobrança Pix não encontrada.';
    end if;
    if v_payment.status = 'pending'
       and v_payment.provider_order_id = p_provider_order_id then
        return jsonb_build_object(
            'payment_id', v_payment.id,
            'sale_id', v_payment.sale_id,
            'amount', v_payment.amount,
            'qr_data', v_payment.qr_data,
            'expires_at', v_payment.expires_at,
            'status', v_payment.status
        );
    end if;
    if v_payment.status <> 'creating' then
        raise exception 'A cobrança Pix não está aguardando criação.';
    end if;

    update public.pdv_pix_payments
       set provider_order_id = p_provider_order_id,
           qr_data = p_qr_data,
           provider_status = left(coalesce(p_provider_status, ''), 80),
           status = 'pending',
           updated_at = now()
     where id = p_payment_id;

    return jsonb_build_object(
        'payment_id', v_payment.id,
        'sale_id', v_payment.sale_id,
        'amount', v_payment.amount,
        'qr_data', p_qr_data,
        'expires_at', v_payment.expires_at,
        'status', 'pending'
    );
end;
$$;

create or replace function public.finish_pdv_pix_payment(
    p_payment_id uuid,
    p_provider_order_id text,
    p_provider_status text,
    p_provider_amount numeric,
    p_paid boolean
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    v_payment public.pdv_pix_payments%rowtype;
    v_sale public.pdv_sales%rowtype;
    v_item record;
    v_product public.produtos%rowtype;
    v_before numeric(14, 3);
    v_after numeric(14, 3);
begin
    select * into v_payment
      from public.pdv_pix_payments
     where id = p_payment_id
     for update;
    if not found then
        raise exception 'Cobrança Pix não encontrada.';
    end if;
    if v_payment.provider_order_id is distinct from p_provider_order_id then
        raise exception 'A cobrança consultada não corresponde ao pedido salvo.';
    end if;

    select * into v_sale
      from public.pdv_sales
     where id = v_payment.sale_id
     for update;
    if not found then
        raise exception 'Venda pendente da cobrança Pix não encontrada.';
    end if;

    if p_paid then
        if p_provider_amount is null or round(p_provider_amount, 2) <> v_payment.amount then
            raise exception 'O valor confirmado pelo provedor não corresponde ao total da venda.';
        end if;
        if v_payment.status = 'paid' and v_sale.status = 'completed' then
            return jsonb_build_object(
                'payment_id', v_payment.id,
                'sale_id', v_sale.id,
                'sale_number', v_sale.sale_number,
                'status', 'paid'
            );
        end if;
        if v_payment.status <> 'pending' or v_sale.status <> 'pending_payment' then
            raise exception 'A cobrança Pix não está mais pendente.';
        end if;

        update public.pdv_pix_payments
           set status = 'paid',
               provider_status = left(coalesce(p_provider_status, ''), 80),
               updated_at = now()
         where id = v_payment.id;
        update public.pdv_sales
           set status = 'completed'
         where id = v_sale.id;

        return jsonb_build_object(
            'payment_id', v_payment.id,
            'sale_id', v_sale.id,
            'sale_number', v_sale.sale_number,
            'status', 'paid'
        );
    end if;

    if coalesce(p_provider_status, '') not in ('expired', 'cancelled', 'canceled', 'rejected', 'failed') then
        return jsonb_build_object(
            'payment_id', v_payment.id,
            'sale_id', v_sale.id,
            'status', v_payment.status,
            'provider_status', p_provider_status
        );
    end if;
    if v_payment.status in ('expired', 'cancelled', 'failed')
       and v_sale.status = 'cancelled' then
        return jsonb_build_object(
            'payment_id', v_payment.id,
            'sale_id', v_sale.id,
            'sale_number', v_sale.sale_number,
            'status', v_payment.status
        );
    end if;
    if v_payment.status not in ('pending', 'creating') or v_sale.status <> 'pending_payment' then
        raise exception 'A cobrança Pix não pode ser cancelada neste estado.';
    end if;

    for v_item in
        select product_id, product_name, quantity
          from public.pdv_sale_items
         where sale_id = v_sale.id
         order by product_id
    loop
        select * into v_product
          from public.produtos
         where id = v_item.product_id
         for update;
        if not found then
            raise exception 'O produto "%" da venda pendente não existe mais.', v_item.product_name;
        end if;

        v_before := coalesce(v_product.estoque_atual, 0);
        v_after := v_before + v_item.quantity;
        update public.produtos
           set estoque_atual = v_after
         where id = v_item.product_id;

        insert into public.stock_movements (
            product_id, tipo, quantidade, estoque_anterior, estoque_posterior,
            motivo, observacoes, referencia, performed_by
        ) values (
            v_item.product_id, 'entrada', v_item.quantity, v_before, v_after,
            'devolucao', 'Liberação de reserva de Pix ' || v_sale.sale_number,
            v_sale.sale_number, v_sale.operator_id
        );
    end loop;

    update public.pdv_sales
       set status = 'cancelled'
     where id = v_sale.id;
    update public.pdv_pix_payments
       set status = case
               when p_provider_status = 'expired' then 'expired'
               when p_provider_status = 'failed' then 'failed'
               else 'cancelled'
           end,
           provider_status = left(coalesce(p_provider_status, ''), 80),
           updated_at = now()
     where id = v_payment.id;

    return jsonb_build_object(
        'payment_id', v_payment.id,
        'sale_id', v_sale.id,
        'sale_number', v_sale.sale_number,
        'status', case
            when p_provider_status = 'expired' then 'expired'
            when p_provider_status = 'failed' then 'failed'
            else 'cancelled'
        end
    );
end;
$$;

create or replace function public.close_pdv_shift(
    p_shift_id uuid,
    p_operator_id uuid,
    p_closing_cash numeric
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    v_shift public.pdv_shifts%rowtype;
begin
    if p_shift_id is null or p_operator_id is null
       or p_closing_cash is null or p_closing_cash < 0 then
        raise exception 'Informe o turno e o valor contado corretamente.';
    end if;

    select * into v_shift
      from public.pdv_shifts
     where id = p_shift_id
       and operator_id = p_operator_id
       and closed_at is null
     for update;
    if not found then
        raise exception 'O turno não está mais aberto ou pertence a outro operador.';
    end if;
    if exists (
        select 1
          from public.pdv_sales
         where shift_id = v_shift.id
           and status = 'pending_payment'
    ) then
        raise exception 'Aguarde a confirmação ou expiração do Pix pendente antes de fechar o caixa.';
    end if;

    update public.pdv_shifts
       set closing_cash = p_closing_cash,
           closed_at = now()
     where id = v_shift.id
     returning * into v_shift;

    return jsonb_build_object(
        'id', v_shift.id,
        'register_number', v_shift.register_number,
        'operator_id', v_shift.operator_id,
        'operator_name', v_shift.operator_name,
        'operator_role', v_shift.operator_role,
        'opened_at', v_shift.opened_at,
        'opening_cash', v_shift.opening_cash,
        'closed_at', v_shift.closed_at,
        'closing_cash', v_shift.closing_cash
    );
end;
$$;

revoke all on function public.begin_pdv_pix_payment(uuid, uuid, jsonb, uuid) from public, anon, authenticated;
revoke all on function public.set_pdv_pix_payment_qr(uuid, text, text, text) from public, anon, authenticated;
revoke all on function public.finish_pdv_pix_payment(uuid, text, text, numeric, boolean) from public, anon, authenticated;
revoke all on function public.close_pdv_shift(uuid, uuid, numeric) from public, anon, authenticated;
grant execute on function public.begin_pdv_pix_payment(uuid, uuid, jsonb, uuid) to service_role;
grant execute on function public.set_pdv_pix_payment_qr(uuid, text, text, text) to service_role;
grant execute on function public.finish_pdv_pix_payment(uuid, text, text, numeric, boolean) to service_role;
grant execute on function public.close_pdv_shift(uuid, uuid, numeric) to service_role;
