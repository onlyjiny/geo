-- GEO Admin demo schema (PostgreSQL 15+, Neon compatible). Idempotent.

create table if not exists projects (
  id          serial primary key,
  name        text not null,
  created_at  timestamptz not null default now()
);

create table if not exists brands (
  id          serial primary key,
  project_id  int not null references projects(id) on delete cascade,
  name        text not null,
  is_own      boolean not null default false,
  aliases     text[] not null default '{}',
  domains     text[] not null default '{}',
  unique (project_id, name)
);

create table if not exists prompts (
  id             serial primary key,
  project_id     int not null references projects(id) on delete cascade,
  text           text not null,
  product_group  text not null default '기타',
  intent         text not null default '정보',
  importance     numeric not null default 1,      -- FR-PRM-23 weight
  set_type       text not null default 'core' check (set_type in ('core','explore')),
  active         boolean not null default true,
  created_at     timestamptz not null default now(),
  unique (project_id, text)
);

create table if not exists engines (
  code           text primary key,               -- e.g. chatgpt_api, google_aio_web
  label          text not null,
  engine         text not null,                  -- ChatGPT, Gemini, ...
  channel        text not null check (channel in ('api','browser')),
  enabled        boolean not null default false, -- synced by worker from credentials
  unit_cost_usd  numeric not null default 0,     -- estimate per call
  sort_order     int not null default 0
);

create table if not exists runs (
  id              serial primary key,
  project_id      int not null references projects(id) on delete cascade,
  run_type        text not null check (run_type in ('scheduled','manual')),
  scope           text not null check (scope in ('core','explore','selected')),
  official        boolean not null default false,
  status          text not null default 'queued'
                  check (status in ('queued','running','cancel_requested','canceled','done','failed')),
  requested_by    text not null default 'system',
  prompt_ids      int[],
  engine_codes    text[],
  samples         int not null default 3,
  total_count     int not null default 0,
  done_count      int not null default 0,
  failed_count    int not null default 0,
  est_cost_usd    numeric not null default 0,
  cost_usd        numeric not null default 0,
  error           text,
  created_at      timestamptz not null default now(),
  started_at      timestamptz,
  finished_at     timestamptz
);
create index if not exists runs_status_idx on runs(status);

create table if not exists responses (
  id           bigserial primary key,
  run_id       int not null references runs(id) on delete cascade,
  prompt_id    int not null references prompts(id) on delete cascade,
  engine_code  text not null references engines(code),
  sample_no    int not null,
  status       text not null check (status in ('ok','error')),
  answer_text  text,
  citations    jsonb not null default '[]',   -- [{url, domain, title}]
  raw          jsonb,
  error        text,
  cost_usd     numeric not null default 0,
  created_at   timestamptz not null default now()
);
create index if not exists responses_run_idx on responses(run_id);
create index if not exists responses_prompt_idx on responses(prompt_id);

create table if not exists analyses (
  response_id    bigint primary key references responses(id) on delete cascade,
  own_mentioned  boolean not null,
  own_position   int,                         -- 1 = first brand mentioned
  brands         jsonb not null default '[]', -- [{brand_id, name, position}]
  own_cited      boolean not null,
  sentiment      numeric,                     -- -1..1, null if not mentioned
  risk_level     text not null default 'none' check (risk_level in ('none','caution','risk')),
  risk_codes     text[] not null default '{}',
  risk_evidence  text,
  analyzer       text not null                -- 'rule' | model id
);

create table if not exists run_metrics (
  run_id          int not null references runs(id) on delete cascade,
  engine_code     text not null,              -- 'all' = whole run
  sample_count    int not null,
  mention_rate    numeric not null,
  citation_rate   numeric not null,
  sov             numeric not null,
  avg_position    numeric,
  sentiment       numeric,
  risk_rate       numeric not null,
  engine_coverage numeric,
  visibility      numeric,
  citation        numeric,
  competitive     numeric,
  perception      numeric,
  geo_score       numeric,
  primary key (run_id, engine_code)
);

create table if not exists brand_metrics (
  run_id        int not null references runs(id) on delete cascade,
  brand_id      int not null references brands(id) on delete cascade,
  mention_rate  numeric not null,
  sov           numeric not null,
  avg_position  numeric,
  primary key (run_id, brand_id)
);

create table if not exists audit_log (
  id          bigserial primary key,
  actor       text not null,
  action      text not null,
  detail      jsonb,
  created_at  timestamptz not null default now()
);

-- Settings edited in the admin site (API keys, mode, models). Secret values are
-- AES-256-GCM encrypted with SETTINGS_SECRET; web and worker share that secret.
-- A row here overrides the same-named environment variable.
create table if not exists app_settings (
  key         text primary key,
  value       text not null,
  secret      boolean not null default false,
  updated_by  text,
  updated_at  timestamptz not null default now()
);

-- Prompt management: deleted prompts are kept (past responses reference them) but hidden.
alter table prompts add column if not exists deleted_at timestamptz;
alter table prompts add column if not exists updated_at timestamptz;
