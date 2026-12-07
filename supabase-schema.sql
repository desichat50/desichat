-- BharatChat Supabase PostgreSQL Schema
-- Run this once in your Supabase Project -> SQL Editor

create table if not exists bharatchat_users (
  email text primary key,
  username text unique not null,
  name text not null,
  password_hash text,
  gender text not null default 'Male',
  city text not null default 'India',
  dob text,
  age integer,
  location jsonb,
  dm_preference text not null default 'friends',
  friends jsonb not null default '[]'::jsonb,
  pending_in jsonb not null default '[]'::jsonb,
  terms_accepted_at bigint,
  created_at timestamptz not null default now()
);

create index if not exists idx_bharatchat_users_username on bharatchat_users (lower(username));

create table if not exists bharatchat_state (
  id text primary key default 'global',
  settings jsonb not null,
  rooms jsonb not null,
  dummy_members jsonb not null,
  banned_emails jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists bharatchat_reports (
  id bigserial primary key,
  reporter text not null,
  target_id text,
  target_name text not null,
  text text not null,
  room_id text,
  created_at timestamptz not null default now()
);

grant all on table bharatchat_users, bharatchat_state, bharatchat_reports to service_role;
grant usage, select on all sequences in schema public to service_role;
