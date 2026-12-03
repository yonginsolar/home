-- Run in a newly initialized, disposable database, with -v migration=<path>.
begin;
create schema private;
create function private.assembly_plan_marker(p_html text) returns text
  language sql immutable strict
  as $$select substring(p_html from 'data-assembly-plan="([0-9a-f]+)"')$$;
revoke all on function private.assembly_plan_marker(text) from public;
create table public.ref_employees(emp_id uuid primary key);
alter table public.ref_employees add constraint uk_ref_employees_emp_id unique(emp_id);
create table public.test_employee_child(emp_id uuid references public.ref_employees(emp_id));
-- Both indexes are deliberately equal. Attach the fixture FK explicitly to
-- the unique index by adding the primary key only after the FK in the fixture.
alter table public.test_employee_child drop constraint test_employee_child_emp_id_fkey;
alter table public.ref_employees drop constraint ref_employees_pkey;
alter table public.test_employee_child add foreign key(emp_id) references public.ref_employees(emp_id);
alter table public.ref_employees add primary key(emp_id);
create temp table marker_before as
select oid,prosrc,proacl,proowner,provolatile,proisstrict,prosecdef
from pg_proc where oid='private.assembly_plan_marker(text)'::regprocedure;
\i :migration
do $$
begin
  if not exists (
    select 1 from pg_proc p join marker_before b using(oid)
    where p.prosrc=b.prosrc and p.proacl is not distinct from b.proacl and p.proowner=b.proowner
      and p.provolatile=b.provolatile and p.proisstrict=b.proisstrict and p.prosecdef=b.prosecdef
      and p.proconfig=array['search_path=""']
  ) then raise exception 'Assembly marker signature, body, ACL, or path differs'; end if;
  if private.assembly_plan_marker('<div data-assembly-plan="a001af">') is distinct from 'a001af'
    or private.assembly_plan_marker('<div data-assembly-plan="bad-value">') is not null
    or private.assembly_plan_marker(null) is not null
    then raise exception 'Assembly marker result changed'; end if;
  if not exists(select 1 from pg_constraint where contype='f'
    and conrelid='public.test_employee_child'::regclass and conindid='public.uk_ref_employees_emp_id'::regclass)
    then raise exception 'Employee foreign-key index changed'; end if;
end
$$;
rollback;
