-- Ponto das domésticas · atualização 2 (20/12/2026)
-- 1) Pedido de autorização de trabalho fora da escala e de hora extra
-- 2) Cerca de 200 m: batida só é aceita perto da casa (conferido também no servidor)
-- 3) Aviso de atraso e tolerância de entrada com justificativa
-- Pode rodar mais de uma vez sem problema.

-- 1) Pedidos de autorização de horas
create table if not exists solicitacoes_horas (
  id bigserial primary key,
  user_id uuid not null default auth.uid() references perfis(id),
  tipo text not null check (tipo in ('fora_escala','hora_extra')),
  data date not null, ini time not null, fim time not null check (fim > ini),
  motivo text not null check (length(trim(motivo)) >= 3),
  criado_em timestamptz not null default now(),
  status text not null default 'pendente' check (status in ('pendente','aprovada','recusada')),
  decidido_por uuid, decidido_em timestamptz
);
create or replace function solic_horas_carimbo() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.user_id := auth.uid(); new.criado_em := now(); new.status := 'pendente'; new.decidido_por := null; new.decidido_em := null;
  else
    new.decidido_por := auth.uid(); new.decidido_em := now();
    new.user_id := old.user_id; new.tipo := old.tipo; new.data := old.data; new.ini := old.ini; new.fim := old.fim;
    new.motivo := old.motivo; new.criado_em := old.criado_em;
  end if;
  return new;
end $$;
drop trigger if exists t_solic_horas on solicitacoes_horas;
create trigger t_solic_horas before insert or update on solicitacoes_horas for each row execute function solic_horas_carimbo();
alter table solicitacoes_horas enable row level security;
drop policy if exists solh_ler on solicitacoes_horas;
drop policy if exists solh_pedir on solicitacoes_horas;
drop policy if exists solh_decidir on solicitacoes_horas;
create policy solh_ler on solicitacoes_horas for select to authenticated using (user_id = auth.uid() or is_gestor());
create policy solh_pedir on solicitacoes_horas for insert to authenticated with check (true);
create policy solh_decidir on solicitacoes_horas for update to authenticated using (is_gestor()) with check (is_gestor());
revoke delete, truncate on solicitacoes_horas from anon, authenticated;

-- 2) e 3) Regras de entrada
alter table config add column if not exists aviso_min int not null default 10;     -- aviso de atraso
alter table config add column if not exists tol_entrada int not null default 15;   -- até aqui, entra sem justificar
alter table batidas add column if not exists justificativa text;
alter table batidas add column if not exists distancia_m int;

create or replace function batida_carimbo() returns trigger language plpgsql security definer set search_path = public as $$
declare c record; dist double precision;
begin
  new.user_id := auth.uid();
  new.criado_em := now();
  select casa_lat, casa_lng, raio_m into c from config where id = 1;
  if c.casa_lat is not null and c.casa_lng is not null then
    if new.lat is null or new.lng is null then
      raise exception 'Localização obrigatória: ligue o GPS e permita o acesso à localização.';
    end if;
    dist := 2 * 6371000 * asin(sqrt(power(sin(radians(new.lat - c.casa_lat) / 2), 2)
            + cos(radians(c.casa_lat)) * cos(radians(new.lat)) * power(sin(radians(new.lng - c.casa_lng) / 2), 2)));
    new.distancia_m := round(dist);
    -- desconta a imprecisão do GPS informada pelo celular, limitada a 50 m
    if dist - least(coalesce(new.precisao, 0), 50) > coalesce(c.raio_m, 200) then
      raise exception 'Fora do local de trabalho: você está a % m da casa (limite de % m).', round(dist), coalesce(c.raio_m, 200);
    end if;
  end if;
  select hash into new.hash_anterior from batidas where user_id = new.user_id order by id desc limit 1;
  new.hash := encode(sha256(convert_to(concat_ws('|', new.user_id, new.criado_em, new.lat, new.lng,
              new.foto_path, new.confirmacao, new.device_id, coalesce(new.hash_anterior,'inicio')), 'UTF8')), 'hex');
  return new;
end $$;

-- Local padrão da casa = onde foram feitos os testes na hora do almoço de 20/12/2026
-- (batidas com GPS entre 11h30 e 14h30, horário de Brasília; usa a de melhor precisão).
-- Só atualiza se existir alguma batida nessa janela.
update config set casa_lat = s.lat, casa_lng = s.lng, raio_m = 200
from (select b.lat, b.lng from batidas b
      where b.lat is not null
        and (b.criado_em at time zone 'America/Sao_Paulo') between timestamp '2026-12-20 11:30' and timestamp '2026-12-20 14:30'
      order by b.precisao nulls last, b.id limit 1) s
where config.id = 1;
update config set raio_m = 200 where id = 1;

select casa_lat, casa_lng, raio_m, aviso_min, tol_entrada from config;  -- confira: casa_lat e casa_lng preenchidos
