-- Ponto das domésticas · esquema do banco (rodar uma vez no SQL Editor do Supabase)
-- Registros de ponto são imutáveis: ninguém altera nem apaga uma batida, nem o gestor.
-- Correções entram como "ajustes" com motivo e autor; autorizações ficam registradas à parte.

create table if not exists perfis (
  id uuid primary key references auth.users on delete cascade,
  nome text not null,
  papel text not null default 'funcionaria' check (papel in ('funcionaria','gestor')),
  admissao date,
  jornada int default 40,
  salario numeric,
  escala jsonb not null default '{}',
  ferias jsonb not null default '[]',
  quitado_ate date,
  device_id text,
  ordem int default 9,
  ativo boolean not null default true
);

create table if not exists batidas (
  id bigserial primary key,
  user_id uuid not null default auth.uid() references perfis(id),
  criado_em timestamptz not null default now(),
  lat double precision, lng double precision, precisao double precision,
  foto_path text,
  confirmacao text not null default 'selfie' check (confirmacao in ('selfie','pin')),
  device_id text, user_agent text,
  fora_escala boolean not null default false,
  hash_anterior text, hash text
);

create table if not exists ajustes (
  id bigserial primary key,
  user_id uuid not null references perfis(id),
  data date not null,
  horarios text[] not null,
  motivo text not null check (length(trim(motivo)) >= 3),
  gestor_id uuid not null default auth.uid(),
  criado_em timestamptz not null default now()
);

create table if not exists autorizacoes (
  id bigserial primary key,
  user_id uuid not null references perfis(id),
  data date not null,
  status text not null check (status in ('ok','nao','limpar')),
  gestor_id uuid not null default auth.uid(),
  criado_em timestamptz not null default now()
);

create table if not exists config (
  id int primary key default 1 check (id = 1),
  sm numeric not null default 1743, mult numeric not null default 1.5,
  limite int not null default 42, tol int not null default 10,
  feriados jsonb not null default '[]'
);
insert into config (id) values (1) on conflict do nothing;

create or replace function is_gestor() returns boolean language sql stable security definer set search_path = public as
$$ select exists (select 1 from perfis where id = auth.uid() and papel = 'gestor' and ativo) $$;

-- Carimbo do servidor + cadeia de hashes (prova de não adulteração)
create or replace function batida_carimbo() returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.user_id := auth.uid();
  new.criado_em := now();
  select hash into new.hash_anterior from batidas where user_id = new.user_id order by id desc limit 1;
  new.hash := encode(sha256(convert_to(concat_ws('|', new.user_id, new.criado_em, new.lat, new.lng,
              new.foto_path, new.confirmacao, new.device_id, coalesce(new.hash_anterior,'inicio')), 'UTF8')), 'hex');
  return new;
end $$;
drop trigger if exists t_batida_carimbo on batidas;
create trigger t_batida_carimbo before insert on batidas for each row execute function batida_carimbo();

-- Vincula o app ao celular da funcionária no primeiro acesso (só o gestor pode desvincular)
create or replace function vincular_dispositivo(did text) returns text language plpgsql security definer set search_path = public as $$
declare atual text;
begin
  select device_id into atual from perfis where id = auth.uid();
  if atual is null then update perfis set device_id = did where id = auth.uid(); return 'vinculado'; end if;
  if atual = did then return 'ok'; end if;
  return 'outro';
end $$;

alter table perfis enable row level security;
alter table batidas enable row level security;
alter table ajustes enable row level security;
alter table autorizacoes enable row level security;
alter table config enable row level security;

create policy perfis_ler on perfis for select to authenticated using (id = auth.uid() or is_gestor());
create policy perfis_gestor on perfis for update to authenticated using (is_gestor()) with check (is_gestor());
create policy perfis_gestor_ins on perfis for insert to authenticated with check (is_gestor());

create policy batidas_ler on batidas for select to authenticated using (user_id = auth.uid() or is_gestor());
create policy batidas_inserir on batidas for insert to authenticated
  with check (device_id is not distinct from (select device_id from perfis where id = auth.uid()));

create policy ajustes_ler on ajustes for select to authenticated using (user_id = auth.uid() or is_gestor());
create policy ajustes_inserir on ajustes for insert to authenticated with check (is_gestor());
create policy aut_ler on autorizacoes for select to authenticated using (user_id = auth.uid() or is_gestor());
create policy aut_inserir on autorizacoes for insert to authenticated with check (is_gestor());
create policy config_ler on config for select to authenticated using (true);
create policy config_gestor on config for update to authenticated using (is_gestor()) with check (is_gestor());

-- Nada de UPDATE/DELETE em registros de ponto, nem por engano
revoke update, delete, truncate on batidas, ajustes, autorizacoes from anon, authenticated;
revoke all on all tables in schema public from anon;

-- Selfies: bucket privado, cada uma só grava na própria pasta, gestor lê tudo, ninguém apaga
insert into storage.buckets (id, name, public) values ('selfies','selfies', false) on conflict do nothing;
create policy selfie_gravar on storage.objects for insert to authenticated
  with check (bucket_id = 'selfies' and (storage.foldername(name))[1] = auth.uid()::text);
create policy selfie_ler on storage.objects for select to authenticated
  using (bucket_id = 'selfies' and ((storage.foldername(name))[1] = auth.uid()::text or is_gestor()));

-- Local da casa para conferir a distância de cada batida
alter table config add column if not exists casa_lat double precision;
alter table config add column if not exists casa_lng double precision;
alter table config add column if not exists raio_m int not null default 150;

-- Pasta de documentos (CTPS, contrato, recibos, espelhos assinados, DAE...)
create table if not exists documentos (
  id bigserial primary key,
  user_id uuid not null references perfis(id),
  tipo text not null, competencia text, nome_arquivo text not null, path text not null,
  enviado_por uuid not null default auth.uid(),
  criado_em timestamptz not null default now()
);
alter table documentos enable row level security;
create policy docs_ler on documentos for select to authenticated using (user_id = auth.uid() or is_gestor());
create policy docs_inserir on documentos for insert to authenticated with check (is_gestor());
revoke update, delete, truncate on documentos from anon, authenticated;
insert into storage.buckets (id, name, public) values ('documentos','documentos', false) on conflict do nothing;
create policy docs_gravar on storage.objects for insert to authenticated with check (bucket_id = 'documentos' and is_gestor());
create policy docs_baixar on storage.objects for select to authenticated
  using (bucket_id = 'documentos' and ((storage.foldername(name))[1] = auth.uid()::text or is_gestor()));

-- Tela de entrada: lista os nomes para a escolha no primeiro uso (sem expor outros dados)
create or replace function lista_login(did text) returns table(nome text, login text, ocupado boolean, deste_aparelho boolean)
language sql stable security definer set search_path = public as $$
  select p.nome, split_part(u.email,'@',1), p.device_id is not null, p.device_id = did
  from perfis p join auth.users u on u.id = p.id
  where p.papel = 'funcionaria' and p.ativo
  order by p.ordem, p.nome
$$;
grant execute on function lista_login(text) to anon, authenticated;

-- Pedidos de férias pelas funcionárias (regra da casa: mínimo de 90 dias de antecedência;
-- abaixo disso o pedido entra como exceção e só vale com autorização do gestor)
create table if not exists solicitacoes_ferias (
  id bigserial primary key,
  user_id uuid not null default auth.uid() references perfis(id),
  ini date not null, dias int not null check (dias between 5 and 30), abono boolean not null default false,
  criado_em timestamptz not null default now(),
  menos90 boolean not null default false,
  status text not null default 'pendente' check (status in ('pendente','aprovada','recusada')),
  decidido_por uuid, decidido_em timestamptz
);
create or replace function solic_carimbo() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.user_id := auth.uid(); new.criado_em := now(); new.status := 'pendente';
    new.menos90 := new.ini < ((now() at time zone 'America/Sao_Paulo')::date + 90);
  else
    new.decidido_por := auth.uid(); new.decidido_em := now();
    new.user_id := old.user_id; new.ini := old.ini; new.dias := old.dias; new.abono := old.abono; new.menos90 := old.menos90; new.criado_em := old.criado_em;
  end if;
  return new;
end $$;
drop trigger if exists t_solic on solicitacoes_ferias;
create trigger t_solic before insert or update on solicitacoes_ferias for each row execute function solic_carimbo();
alter table solicitacoes_ferias enable row level security;
create policy sol_ler on solicitacoes_ferias for select to authenticated using (user_id = auth.uid() or is_gestor());
create policy sol_pedir on solicitacoes_ferias for insert to authenticated with check (true);
create policy sol_decidir on solicitacoes_ferias for update to authenticated using (is_gestor()) with check (is_gestor());
revoke delete, truncate on solicitacoes_ferias from anon, authenticated;

-- Cadastrar novo usuário pelo app (o login é criado antes em Authentication, Users)
create or replace function cadastrar_perfil(p_login text, p_nome text, p_papel text default 'funcionaria') returns text
language plpgsql security definer set search_path = public as $$
declare uid uuid;
begin
  if not is_gestor() then raise exception 'apenas o gestor'; end if;
  select id into uid from auth.users where email = case when p_login like '%@%' then lower(p_login) else lower(p_login) || '@ponto.example.com' end;
  if uid is null then return 'login não encontrado: crie primeiro em Authentication, Users'; end if;
  insert into perfis (id, nome, papel, jornada, escala) values (uid, p_nome, p_papel, 40,
    '{"1":{"e":"07:00","s":"16:00","i":60},"2":{"e":"07:00","s":"16:00","i":60},"3":{"e":"07:00","s":"16:00","i":60},"4":{"e":"07:00","s":"16:00","i":60},"5":{"e":"07:00","s":"16:00","i":60}}')
  on conflict (id) do update set nome = excluded.nome, papel = excluded.papel, ativo = true;
  return 'ok';
end $$;
