create table public.litofan_orders (
  id uuid primary key,
  token_hash text not null check (token_hash ~ '^[0-9a-f]{64}$'),
  customer_name text not null check (char_length(customer_name) between 2 and 100),
  contact_email text not null check (char_length(contact_email) between 5 and 254),
  notes text not null default '' check (char_length(notes) <= 1000),
  settings jsonb not null check (jsonb_typeof(settings) = 'object'),
  photo_type text check (photo_type in ('image/jpeg', 'image/png', 'image/webp')),
  status text not null default 'uploading' check (status in (
    'uploading','received','accepted','printing','ready','completed','cancelled'
  )),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.litofan_order_events (
  id bigint generated always as identity primary key,
  order_id uuid not null references public.litofan_orders(id) on delete cascade,
  status text not null check (status in ('received','accepted','printing','ready','completed','cancelled')),
  created_at timestamptz not null default now()
);

create table public.litofan_owners (
  email text primary key check (email = lower(email) and length(email) <= 254)
);

create index litofan_orders_created_at_idx on public.litofan_orders (created_at desc);
create index litofan_orders_contact_created_idx on public.litofan_orders (contact_email, created_at desc);
create index litofan_events_order_idx on public.litofan_order_events (order_id, id);

alter table public.litofan_orders enable row level security;
alter table public.litofan_order_events enable row level security;
alter table public.litofan_owners enable row level security;
revoke all on public.litofan_orders, public.litofan_order_events, public.litofan_owners from public, anon, authenticated;
grant select, insert, update on public.litofan_orders to service_role;
grant select, insert on public.litofan_order_events to service_role;
grant select on public.litofan_owners to service_role;
grant usage, select on sequence public.litofan_order_events_id_seq to service_role;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('litofan-private', 'litofan-private', false, 50331648,
  array['application/gzip','image/jpeg','image/png','image/webp']);

create function public.litofan_reserve(
  p_id uuid, p_token text, p_name text, p_email text, p_notes text, p_settings jsonb, p_photo text
) returns text language plpgsql security invoker set search_path = '' as $$
declare saved public.litofan_orders%rowtype;
begin
  perform pg_catalog.pg_advisory_xact_lock(14573802);
  select * into saved from public.litofan_orders where id = p_id;
  if found then
    if saved.token_hash <> p_token then return 'invalid'; end if;
    if saved.status = 'uploading' and saved.created_at < now() - interval '90 minutes' then
      return 'expired';
    end if;
    if saved.settings is distinct from p_settings or saved.photo_type is distinct from p_photo then
      return 'invalid';
    end if;
    return saved.status;
  end if;

  if (select count(*) from public.litofan_orders where created_at >= now() - interval '1 hour') >= 12
     or (select count(*) from public.litofan_orders where contact_email = p_email
         and created_at >= now() - interval '1 hour') >= 3 then
    return 'limited';
  end if;

  insert into public.litofan_orders (id, token_hash, customer_name, contact_email, notes, settings, photo_type)
  values (p_id, p_token, p_name, p_email, p_notes, p_settings, p_photo);
  return 'uploading';
end;
$$;

create function public.litofan_transition(p_id uuid, p_status text) returns text
language plpgsql security invoker set search_path = '' as $$
declare old_status text;
begin
  select status into old_status from public.litofan_orders where id = p_id for update;
  if not found then return 'invalid'; end if;
  if old_status = p_status then return p_status; end if;
  if not (
    (old_status = 'uploading' and p_status = 'received')
    or (old_status = 'received' and p_status = 'accepted')
    or (old_status = 'accepted' and p_status = 'printing')
    or (old_status = 'printing' and p_status = 'ready')
    or (old_status = 'ready' and p_status = 'completed')
    or (old_status in ('received','accepted','printing','ready') and p_status = 'cancelled')
  ) then return 'invalid'; end if;
  update public.litofan_orders set status = p_status, updated_at = clock_timestamp() where id = p_id;
  insert into public.litofan_order_events (order_id, status)
  values (p_id, p_status);
  return p_status;
end;
$$;

revoke execute on function public.litofan_reserve(uuid,text,text,text,text,jsonb,text) from public, anon, authenticated;
revoke execute on function public.litofan_transition(uuid,text) from public, anon, authenticated;
grant execute on function public.litofan_reserve(uuid,text,text,text,text,jsonb,text) to service_role;
grant execute on function public.litofan_transition(uuid,text) to service_role;
