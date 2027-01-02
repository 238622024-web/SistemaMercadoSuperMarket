alter table public.pdv_shifts
    drop constraint if exists pdv_shifts_register_number_check;

alter table public.pdv_shifts
    add constraint pdv_shifts_register_number_check
    check (register_number in (1, 2, 3));

alter table public.pdv_sales
    drop constraint if exists pdv_sales_register_number_check;

alter table public.pdv_sales
    add constraint pdv_sales_register_number_check
    check (register_number in (1, 2, 3));
