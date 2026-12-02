-- =========================================================================================
-- Sau Yul-Tech · Demo UNAN Pecuario · Esquema inicial en Supabase (PostgreSQL)
-- Reemplaza Firebase Firestore + Realtime Database en la rama demo-unan-pecuario.
-- Ejecutar UNA vez en: Supabase → SQL Editor → New query → pegar → Run.
-- Es idempotente en lo posible (create ... if not exists / or replace).
-- =========================================================================================

create extension if not exists pgcrypto with schema extensions;

-- -----------------------------------------------------------------------------------------
-- 1. PERFILES (datos de cada usuario de Supabase Auth)
-- -----------------------------------------------------------------------------------------
create table if not exists public.perfiles (
  id           uuid primary key references auth.users (id) on delete cascade,
  email        text not null,
  nombre       text not null default '',
  telefono     text default '',
  finca        text default '',
  ubicacion    text default 'Nicaragua',
  tipo_perfil  text not null default 'ganadero'
               check (tipo_perfil in ('ganadero', 'agricultor', 'comprador', 'veterinario', 'superadmin')),
  rol          text not null default 'usuario' check (rol in ('usuario', 'superadmin')),
  estado       text not null default 'ACTIVO' check (estado in ('ACTIVO', 'SUSPENDIDO', 'ELIMINADO')),
  avatar_url   text,
  creado_en    timestamptz not null default now(),
  actualizado_en timestamptz not null default now()
);

-- ¿El usuario actual es administrador? (security definer evita recursión en las políticas)
create or replace function public.es_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.perfiles where id = auth.uid() and rol = 'superadmin' and estado = 'ACTIVO');
$$;

create or replace function public.es_veterinario()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.perfiles where id = auth.uid() and tipo_perfil = 'veterinario' and estado = 'ACTIVO');
$$;

-- Crear el perfil automáticamente al registrarse. Nadie puede auto-asignarse superadmin.
create or replace function public.crear_perfil_nuevo_usuario()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  tipo text := coalesce(new.raw_user_meta_data ->> 'tipo_perfil', 'ganadero');
begin
  if tipo not in ('ganadero', 'agricultor', 'comprador', 'veterinario') then
    tipo := 'ganadero';
  end if;
  insert into public.perfiles (id, email, nombre, telefono, finca, ubicacion, tipo_perfil)
  values (
    new.id,
    lower(new.email),
    coalesce(new.raw_user_meta_data ->> 'nombre', split_part(new.email, '@', 1)),
    coalesce(new.raw_user_meta_data ->> 'telefono', ''),
    coalesce(new.raw_user_meta_data ->> 'finca', ''),
    coalesce(new.raw_user_meta_data ->> 'ubicacion', 'Nicaragua'),
    tipo
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists al_crear_usuario on auth.users;
create trigger al_crear_usuario
  after insert on auth.users
  for each row execute function public.crear_perfil_nuevo_usuario();

-- Un usuario no puede cambiar su propio rol, tipo superadmin ni estado.
create or replace function public.proteger_campos_perfil()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not public.es_admin() then
    new.rol := old.rol;
    new.estado := old.estado;
    new.email := old.email;
    if new.tipo_perfil = 'superadmin' and old.tipo_perfil <> 'superadmin' then
      new.tipo_perfil := old.tipo_perfil;
    end if;
  end if;
  new.actualizado_en := now();
  return new;
end;
$$;

drop trigger if exists proteger_perfil on public.perfiles;
create trigger proteger_perfil
  before update on public.perfiles
  for each row execute function public.proteger_campos_perfil();

alter table public.perfiles enable row level security;

drop policy if exists perfiles_leer on public.perfiles;
create policy perfiles_leer on public.perfiles
  for select to authenticated using (id = auth.uid() or public.es_admin());

drop policy if exists perfiles_editar on public.perfiles;
create policy perfiles_editar on public.perfiles
  for update to authenticated using (id = auth.uid() or public.es_admin())
  with check (id = auth.uid() or public.es_admin());
-- Sin políticas de insert/delete: el alta la hace el trigger y la baja es lógica (estado = 'ELIMINADO').

-- -----------------------------------------------------------------------------------------
-- 2. BOVINOS (perfil completo en "datos", formato sauyultech-bovinos v1)
-- -----------------------------------------------------------------------------------------
create table if not exists public.bovinos (
  propietario  uuid not null default auth.uid() references public.perfiles (id) on delete cascade,
  id           text not null,
  nombre       text not null,
  arete        text,
  rfid         text check (rfid is null or rfid ~ '^\d{15}$'),
  collar_id    text,
  raza         text,
  sexo         text check (sexo in ('H', 'M')),
  estado       text not null default 'ACTIVO',
  datos        jsonb not null default '{}'::jsonb,   -- perfil importado (sanidad, reproducción…)
  ficha        jsonb not null default '{}'::jsonb,   -- ficha usada por la plataforma (mapa, tabla)
  creado_en    timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  primary key (propietario, id)
);
create unique index if not exists bovinos_rfid_unico   on public.bovinos (propietario, rfid)      where rfid is not null;
create unique index if not exists bovinos_arete_unico  on public.bovinos (propietario, arete)     where arete is not null;
create unique index if not exists bovinos_collar_unico on public.bovinos (propietario, collar_id) where collar_id is not null;

alter table public.bovinos enable row level security;

drop policy if exists bovinos_leer on public.bovinos;
create policy bovinos_leer on public.bovinos
  for select to authenticated using (propietario = auth.uid() or public.es_admin() or public.es_veterinario());

drop policy if exists bovinos_crear on public.bovinos;
create policy bovinos_crear on public.bovinos
  for insert to authenticated with check (propietario = auth.uid() or public.es_admin());

drop policy if exists bovinos_editar on public.bovinos;
create policy bovinos_editar on public.bovinos
  for update to authenticated using (propietario = auth.uid() or public.es_admin())
  with check (propietario = auth.uid() or public.es_admin());

drop policy if exists bovinos_borrar on public.bovinos;
create policy bovinos_borrar on public.bovinos
  for delete to authenticated using (propietario = auth.uid() or public.es_admin());

-- -----------------------------------------------------------------------------------------
-- 3. TRASPASOS Y MOVIMIENTOS (cartas oficiales)
-- -----------------------------------------------------------------------------------------
create table if not exists public.traspasos (
  id           text primary key,
  propietario  uuid not null default auth.uid() references public.perfiles (id) on delete cascade,
  bovino_id    text,
  datos        jsonb not null default '{}'::jsonb,
  creado_en    timestamptz not null default now()
);
alter table public.traspasos enable row level security;

drop policy if exists traspasos_leer on public.traspasos;
create policy traspasos_leer on public.traspasos
  for select to authenticated using (propietario = auth.uid() or public.es_admin());
drop policy if exists traspasos_escribir on public.traspasos;
create policy traspasos_escribir on public.traspasos
  for all to authenticated using (propietario = auth.uid() or public.es_admin())
  with check (propietario = auth.uid() or public.es_admin());

-- -----------------------------------------------------------------------------------------
-- 4. COLLARES IoT: dispositivos autorizados, última lectura e historial
-- -----------------------------------------------------------------------------------------
-- Cada gateway/collar Wi-Fi usa un token propio; aquí solo se guarda su hash SHA-256.
create table if not exists public.dispositivos (
  id          bigint generated always as identity primary key,
  nombre      text not null,
  token_hash  text not null unique,
  activo      boolean not null default true,
  creado_en   timestamptz not null default now()
);
alter table public.dispositivos enable row level security;
drop policy if exists dispositivos_admin on public.dispositivos;
create policy dispositivos_admin on public.dispositivos
  for all to authenticated using (public.es_admin()) with check (public.es_admin());

create table if not exists public.telemetria_collares (
  collar_id      text primary key,
  temperatura    numeric(5,2),          -- null = sensor sin lectura válida
  ir             integer,
  rojo           integer,
  sensor_valido  boolean,
  estado         text,
  rssi_wifi      integer,
  latitud        double precision,
  longitud       double precision,
  ts_dispositivo bigint,                -- epoch enviado por el ESP32 (NTP)
  hora           text,
  dispositivo_id bigint references public.dispositivos (id),
  actualizado_en timestamptz not null default now()
);

create table if not exists public.lecturas_collares (
  id             bigint generated always as identity primary key,
  collar_id      text not null,
  temperatura    numeric(5,2),
  ir             integer,
  rojo           integer,
  sensor_valido  boolean,
  creado_en      timestamptz not null default now()
);
create index if not exists lecturas_collar_fecha on public.lecturas_collares (collar_id, creado_en desc);

alter table public.telemetria_collares enable row level security;
alter table public.lecturas_collares enable row level security;

drop policy if exists telemetria_leer on public.telemetria_collares;
create policy telemetria_leer on public.telemetria_collares for select to authenticated using (true);
drop policy if exists lecturas_leer on public.lecturas_collares;
create policy lecturas_leer on public.lecturas_collares for select to authenticated using (true);
-- Sin políticas de escritura: solo se escribe a través de registrar_lectura().

-- Función que llaman los ESP32 (POST /rest/v1/rpc/registrar_lectura con la clave anon).
create or replace function public.registrar_lectura(
  p_token         text,
  p_collar_id     text,
  p_temperatura   numeric default null,
  p_ir            integer default null,
  p_rojo          integer default null,
  p_sensor_valido boolean default null,
  p_estado        text default null,
  p_rssi_wifi     integer default null,
  p_ts            bigint default null,
  p_hora          text default null,
  p_latitud       double precision default null,
  p_longitud      double precision default null
) returns text
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_disp bigint;
begin
  select id into v_disp from public.dispositivos
   where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex') and activo;
  if v_disp is null then
    raise exception 'dispositivo no autorizado' using errcode = '42501';
  end if;
  if p_collar_id is null or p_collar_id !~ '^[A-Za-z0-9_\-]{1,40}$' then
    raise exception 'collar_id inválido' using errcode = '22023';
  end if;

  insert into public.telemetria_collares as t
    (collar_id, temperatura, ir, rojo, sensor_valido, estado, rssi_wifi, latitud, longitud, ts_dispositivo, hora, dispositivo_id, actualizado_en)
  values
    (p_collar_id, p_temperatura, p_ir, p_rojo, p_sensor_valido, left(p_estado, 40), p_rssi_wifi, p_latitud, p_longitud, p_ts, left(p_hora, 40), v_disp, now())
  on conflict (collar_id) do update set
    temperatura = excluded.temperatura, ir = excluded.ir, rojo = excluded.rojo,
    sensor_valido = excluded.sensor_valido, estado = excluded.estado, rssi_wifi = excluded.rssi_wifi,
    latitud = coalesce(excluded.latitud, t.latitud), longitud = coalesce(excluded.longitud, t.longitud),
    ts_dispositivo = excluded.ts_dispositivo, hora = excluded.hora,
    dispositivo_id = excluded.dispositivo_id, actualizado_en = now();

  insert into public.lecturas_collares (collar_id, temperatura, ir, rojo, sensor_valido)
  values (p_collar_id, p_temperatura, p_ir, p_rojo, p_sensor_valido);

  return 'ok';
end;
$$;

revoke all on function public.registrar_lectura from public;
grant execute on function public.registrar_lectura to anon, authenticated;

-- Alta de un dispositivo. Devuelve el token en claro UNA sola vez (se guarda solo su hash).
-- Solo se ejecuta desde el SQL Editor de Supabase:  select public.crear_dispositivo('Gateway finca UNAN');
create or replace function public.crear_dispositivo(p_nombre text)
returns text language plpgsql security definer set search_path = public, extensions as $$
declare
  v_token text := encode(extensions.gen_random_bytes(24), 'hex');
begin
  insert into public.dispositivos (nombre, token_hash)
  values (p_nombre, encode(extensions.digest(v_token, 'sha256'), 'hex'));
  return v_token;
end;
$$;
-- Nadie puede llamarla por la API (ni anon ni usuarios); solo el SQL Editor (rol postgres).
revoke all on function public.crear_dispositivo from public, anon, authenticated;

-- -----------------------------------------------------------------------------------------
-- 5. PERMISOS DE LA API (el proyecto no expone tablas nuevas automáticamente).
--    Estos GRANT abren la tabla a la API; las políticas RLS de arriba deciden qué filas.
-- -----------------------------------------------------------------------------------------
grant usage on schema public to anon, authenticated;
grant select, update                 on public.perfiles            to authenticated;
grant select, insert, update, delete on public.bovinos             to authenticated;
grant select, insert, update, delete on public.traspasos           to authenticated;
grant select, insert, update, delete on public.dispositivos        to authenticated;
grant select                         on public.telemetria_collares to authenticated;
grant select                         on public.lecturas_collares   to authenticated;
grant execute on function public.es_admin()       to authenticated;
grant execute on function public.es_veterinario() to authenticated;

-- -----------------------------------------------------------------------------------------
-- 6. TIEMPO REAL: la web recibe al instante los cambios de telemetría y bovinos
-- -----------------------------------------------------------------------------------------
do $$
begin
  begin
    alter publication supabase_realtime add table public.telemetria_collares;
  exception when duplicate_object then null; when undefined_object then null;
  end;
  begin
    alter publication supabase_realtime add table public.bovinos;
  exception when duplicate_object then null; when undefined_object then null;
  end;
end $$;
