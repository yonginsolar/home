-- Synthetic ledger sources for regression against the established Coopco projection.
create table public.coop_dividends(coop_id uuid,member_id text,fiscal_year int,paid_at date,total_amount numeric,
  net_amount numeric,tax_amount numeric,tax_rate numeric,capital_div_amount numeric,usage_div_amount numeric);
create table public.coop_dividend_batches(id uuid primary key,coop_id uuid,fiscal_year int,status text,member_visible_at timestamptz);
create table public.coop_dividend_batch_items(batch_id uuid,coop_id uuid,member_uuid uuid,gross_amount numeric,net_amount numeric,
  paid_at timestamptz,capital_dividend_gross numeric,usage_dividend_gross numeric,usage_reward_amount numeric);
create or replace function private.coopco_dividends(f boolean,o boolean)
returns table(coop_id uuid,fiscal_year int,net_amount numeric,gross_amount numeric,paid_at timestamptz)
language sql stable as $$
select old.coop_id,old.fiscal_year,old.net_amount,old.gross_amount,old.paid_at from (with entitled as materialized (select * from private.coopco_subjects(f,o)),
  ledger_accounts as (select distinct s.coop_id,s.member_id from entitled s)
  select s.coop_id,d.fiscal_year,g.gross as gross_amount,
    coalesce(nullif(d.net_amount,0),g.gross-coalesce(nullif(d.tax_amount,0),
      round(g.gross * (case when coalesce(d.tax_rate,0)<=0 then .154
        when d.tax_rate>1 then d.tax_rate/100 else d.tax_rate end)))) as net_amount,
    d.paid_at::timestamp at time zone 'Asia/Seoul' as paid_at
  from ledger_accounts s
  join public.coop_dividends d on d.coop_id=s.coop_id and d.member_id=s.member_id
  cross join lateral (select coalesce(nullif(d.total_amount,0),
    case when d.net_amount is not null or d.tax_amount is not null then coalesce(d.net_amount,0)+coalesce(d.tax_amount,0) end) gross) g
  union all
  select s.coop_id,b.fiscal_year,i.gross_amount,i.net_amount,i.paid_at
  from entitled s
  join public.coop_dividend_batch_items i on i.coop_id=s.coop_id and i.member_uuid=s.id
  join public.coop_dividend_batches b on b.coop_id=i.coop_id and b.id=i.batch_id
  where b.status in ('FINALIZED','PAYMENT_READY','PARTIALLY_PAID','PAID')
    and b.member_visible_at is not null and b.member_visible_at<=now()) old
$$;

insert into public.coop_dividends values
 ('10000000-0000-0000-0000-000000000001','M',2023,'2024-06-01',100,90,10,10,60,40),
 ('10000000-0000-0000-0000-000000000001','F',2024,'2025-06-01',150,130,20,10,null,null),
 ('20000000-0000-0000-0000-000000000001','M',2021,'2022-06-01',850,800,50,10,500,350);
insert into public.coop_dividend_batches values
 ('55000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001',2025,'PAID',now()-interval '1 day'),
 ('55000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001',2026,'DRAFT',now()-interval '1 day'),
 ('55000000-0000-0000-0000-000000000003','10000000-0000-0000-0000-000000000001',2026,'FINALIZED',now()+interval '1 day');
insert into public.coop_dividend_batch_items values
 ('55000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','11000000-0000-0000-0000-000000000001',1000,900,now(),400,600,5200),
 ('55000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','11000000-0000-0000-0000-000000000003',400,350,now(),400,0,3800),
 ('55000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001','11000000-0000-0000-0000-000000000001',8000,7800,null,4000,4000,7000),
 ('55000000-0000-0000-0000-000000000003','10000000-0000-0000-0000-000000000001','11000000-0000-0000-0000-000000000001',5000,4800,null,2500,2500,7000);
insert into public.coop_points values ('10000000-0000-0000-0000-000000000001','11000000-0000-0000-0000-000000000001',54321);
