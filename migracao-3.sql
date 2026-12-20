-- Ponto das domésticas · atualização 3: aviso de atraso enviado pelo servidor (chega com o app fechado)
-- Pode rodar mais de uma vez.

-- Inscrições de notificação de cada celular
create table if not exists push_subs (
  id bigserial primary key,
  user_id uuid not null references perfis(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null, auth text not null,
  criado_em timestamptz not null default now()
);
alter table push_subs enable row level security;
drop policy if exists push_ler on push_subs;
create policy push_ler on push_subs for select to authenticated using (user_id = auth.uid() or is_gestor());

-- O app grava a inscrição por esta função (sempre em nome de quem está logado)
create or replace function salvar_push(p_endpoint text, p_p256dh text, p_auth text) returns text
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'login necessário'; end if;
  insert into push_subs (user_id, endpoint, p256dh, auth) values (auth.uid(), p_endpoint, p_p256dh, p_auth)
  on conflict (endpoint) do update set user_id = auth.uid(), p256dh = excluded.p256dh, auth = excluded.auth, criado_em = now();
  return 'ok';
end $$;
grant execute on function salvar_push(text, text, text) to authenticated;

-- Registro dos avisos já enviados (um por funcionária, dia e tipo; evita repetir)
create table if not exists avisos_enviados (
  user_id uuid not null references perfis(id) on delete cascade,
  data date not null, tipo text not null,
  enviado_em timestamptz not null default now(),
  primary key (user_id, data, tipo)
);
alter table avisos_enviados enable row level security;
drop policy if exists avisos_ler on avisos_enviados;
create policy avisos_ler on avisos_enviados for select to authenticated using (user_id = auth.uid() or is_gestor());
