-- ============================================================================
--  Rolo de Ayuno y Oración — Tiempo Para Hombres (Amor a Quisqueya)
--  Base de datos: Supabase (Postgres). Plan gratuito.
--
--  Cómo usarlo:
--    Supabase → SQL Editor → New query → pega TODO esto → Run.
--  Se puede volver a correr sin problema (es idempotente).
--
--  Idea de seguridad, ya que NADIE inicia sesión:
--    · Cualquiera puede INSERTAR (apuntarse).
--    · Nadie puede leer la tabla directamente — el teléfono no se expone.
--    · La página lee la vista `ayuno_publico`, que solo trae id, día y nombre.
--    · Para borrar hay que presentar el token que el navegador guardó al
--      apuntarse, así solo la persona que se apuntó puede quitarse.
-- ============================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------- tabla ----
create table if not exists public.ayuno_registros (
  id         uuid primary key default gen_random_uuid(),
  dia        date        not null,
  nombre     text        not null,
  telefono   text,
  token      text        not null,
  creado_en  timestamptz not null default now(),

  -- OJO: si cambias INICIO/FIN en index.html, cambia también estas fechas.
  -- Lunes 17 de agosto a sábado 5 de septiembre de 2026.
  constraint dia_en_rango  check (dia between date '2026-08-17' and date '2026-09-05'),
  constraint nombre_largo  check (char_length(btrim(nombre)) between 2 and 60),
  constraint tel_largo     check (telefono is null or char_length(telefono) <= 25),
  constraint token_largo   check (char_length(token) between 8 and 64)
);

-- Una misma persona no se repite en el mismo día. Se compara en minúsculas
-- y con los espacios de sobra aplastados — «  Juan   PÉREZ » y «Juan Pérez»
-- son la misma persona. (btrim solo limpia las puntas; hace falta el
-- regexp_replace para los espacios de adentro.)
create unique index if not exists ayuno_unico_dia_persona
  on public.ayuno_registros (dia, lower(regexp_replace(btrim(nombre), '\s+', ' ', 'g')));

create index if not exists ayuno_por_dia
  on public.ayuno_registros (dia);

-- ------------------------------------------------------------------ RLS ----
alter table public.ayuno_registros enable row level security;

-- Insertar: abierto a todo el mundo (eso es el registro).
drop policy if exists "cualquiera puede apuntarse" on public.ayuno_registros;
create policy "cualquiera puede apuntarse"
  on public.ayuno_registros
  for insert to anon, authenticated
  with check (true);

-- Sin políticas de select/update/delete: la tabla no se puede leer ni
-- modificar desde el navegador. Solo por la vista y la función de abajo.
revoke all on public.ayuno_registros from anon, authenticated;
grant insert on public.ayuno_registros to anon, authenticated;

-- --------------------------------------------------------------- vista -----
-- Lo único público: quién tomó cuál día. El teléfono se queda adentro.
create or replace view public.ayuno_publico as
  select id, dia, nombre, creado_en
  from public.ayuno_registros;

-- La vista corre con los permisos de su dueño, así puede leer la tabla
-- aunque el visitante no pueda. (Es el comportamiento por defecto; lo
-- dejamos explícito para que no cambie sin querer.)
alter view public.ayuno_publico set (security_invoker = off);

grant select on public.ayuno_publico to anon, authenticated;

-- ------------------------------------------------------------- cancelar ----
-- Quitarse de un día: hay que traer el id y el token. El token lo guarda
-- el navegador de quien se apuntó, así nadie borra el registro de otro.
create or replace function public.cancelar_registro(p_id uuid, p_token text)
returns boolean
language sql
security definer
set search_path = public
as $$
  with borrado as (
    delete from public.ayuno_registros
     where id = p_id
       and token = p_token
       and dia >= current_date        -- los días que ya pasaron no se tocan
    returning 1
  )
  select exists (select 1 from borrado);
$$;

revoke all on function public.cancelar_registro(uuid, text) from public;
grant execute on function public.cancelar_registro(uuid, text) to anon, authenticated;

-- ============================================================================
--  SI YA CORRISTE UNA VERSIÓN ANTERIOR DE ESTE ARCHIVO
--  El índice viejo solo limpiaba los espacios de las puntas del nombre.
--  Para ponerlo al día, corre esto una vez:
--
--    drop index if exists public.ayuno_unico_dia_persona;
--    create unique index ayuno_unico_dia_persona
--      on public.ayuno_registros
--         (dia, lower(regexp_replace(btrim(nombre), '\s+', ' ', 'g')));
-- ============================================================================

-- ============================================================================
--  CONSULTAS ÚTILES PARA EL EQUIPO (correr aquí en el SQL Editor)
-- ============================================================================

-- Lista completa con teléfonos, para dar seguimiento:
--   select dia, nombre, telefono, creado_en
--     from public.ayuno_registros
--    order by dia, creado_en;

-- Días que todavía no tiene nadie:
--   select d::date as dia
--     from generate_series(date '2026-08-17', date '2026-09-05', '1 day') d
--    where not exists (select 1 from public.ayuno_registros r where r.dia = d::date)
--    order by 1;

-- Cuánta gente por día:
--   select dia, count(*) as personas
--     from public.ayuno_registros
--    group by dia
--    order by dia;
