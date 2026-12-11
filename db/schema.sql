create table if not exists projects (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 100),
  description text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists tables (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 100),
  position int not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists columns (
  id uuid primary key default gen_random_uuid(),
  table_id uuid not null references tables(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 100),
  type text not null check (type in ('text', 'number', 'date', 'checkbox', 'select')),
  options jsonb not null default '[]',
  position int not null default 0
);

create table if not exists rows (
  id uuid primary key default gen_random_uuid(),
  table_id uuid not null references tables(id) on delete cascade,
  data jsonb not null default '{}',
  seq bigserial,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists tables_project_idx on tables (project_id);
create index if not exists columns_table_idx on columns (table_id);
create index if not exists rows_table_seq_idx on rows (table_id, seq);

-- Only the server connects with the database owner role. Enabling row level
-- security with no policies blocks any other role (for example Supabase's
-- public API keys) from reading these tables.
alter table projects enable row level security;
alter table tables enable row level security;
alter table columns enable row level security;
alter table rows enable row level security;
