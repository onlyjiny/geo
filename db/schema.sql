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
  product_group  text not null default '상품 무관',
  intent         text not null default '증권사·상품 비교',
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

-- ---------------------------------------------------------------------------
-- Settings screens (brand entity, competitors, engines, schedules)
-- ---------------------------------------------------------------------------

-- Brand entity (FR-SET-02) and competitors (FR-SET-03). Matching terms used on every
-- answer = name + name_en + aliases + variants. products: own products/services.
alter table brands add column if not exists name_en    text;
alter table brands add column if not exists variants   text[] not null default '{}';
alter table brands add column if not exists products   text[] not null default '{}';
alter table brands add column if not exists tracked    boolean not null default true;
alter table brands add column if not exists created_at timestamptz not null default now();
alter table brands add column if not exists updated_at timestamptz;

-- Own products/services found in an answer.
alter table analyses add column if not exists products text[] not null default '{}';

-- Engines (FR-SET-05): adapter = which collector runs it, model = API model (null: default),
-- active = turned on by the user (enabled additionally needs credentials), samples = override.
alter table engines add column if not exists adapter    text;
alter table engines add column if not exists model      text;
alter table engines add column if not exists active     boolean not null default true;
alter table engines add column if not exists samples    int;
alter table engines add column if not exists builtin    boolean not null default false;
alter table engines add column if not exists created_at timestamptz not null default now();
update engines set adapter = code, builtin = true where adapter is null;

-- Model version recorded per response (FR-COL-03).
alter table responses add column if not exists model text;

-- Collection schedules (FR-SET-06, FR-COL-01). Times are KST. The hourly GitHub Actions
-- tick starts the schedules whose next_run_at has passed.
create table if not exists schedules (
  id            serial primary key,
  project_id    int not null references projects(id) on delete cascade,
  set_type      text not null check (set_type in ('core','explore')),
  enabled       boolean not null default true,
  frequency     text not null default 'weekly' check (frequency in ('daily','weekly','biweekly','monthly')),
  weekday       int not null default 1 check (weekday between 1 and 7),   -- ISO: 1 = Monday
  day_of_month  int not null default 1 check (day_of_month between 1 and 28),
  hour          int not null default 2 check (hour between 0 and 23),
  last_run_at   timestamptz,
  last_run_id   int,
  next_run_at   timestamptz,
  updated_by    text,
  updated_at    timestamptz,
  unique (project_id, set_type)
);

-- One-time data upgrades for databases seeded before a feature existed.
create table if not exists migrations (
  name        text primary key,
  applied_at  timestamptz not null default now()
);

do $$
begin
  if exists (select 1 from projects where id = 1)
     and not exists (select 1 from migrations where name = 'settings_v1') then
    update brands set name_en = 'Korea Investment & Securities',
      variants = array['한국 투자증권','한국투자 증권','한국투자증궈','한투증권'],
      products = array['중개형 ISA','연금저축','IRP','해외주식','공모주','채권','ELS','CMA']
    where project_id = 1 and is_own and name_en is null;
    insert into schedules (project_id, set_type, enabled, frequency, weekday, hour) values
      (1, 'core', true, 'weekly', 1, 2),
      (1, 'explore', false, 'biweekly', 3, 2)
    on conflict (project_id, set_type) do nothing;
    insert into migrations (name) values ('settings_v1');
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Users and sign-in (web/lib/auth.ts creates the same tables if missing, and the
-- first super admin 'admin' with a temporary password that must be changed at first login).
-- role: admin = 슈퍼 어드민, operator = 수집 실행자, viewer = 일반 사용자
-- ---------------------------------------------------------------------------
create table if not exists users (
  id            serial primary key,
  login         text not null unique,
  name          text not null,
  role          text not null check (role in ('admin','operator','viewer')),
  password_hash text not null,               -- scrypt$<salt>$<hash>
  must_change   boolean not null default true,
  active        boolean not null default true,
  failed_count  int not null default 0,
  locked_until  timestamptz,
  last_login_at timestamptz,
  created_by    text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz
);

create table if not exists sessions (
  token_hash  text primary key,              -- SHA-256 of the cookie token
  user_id     int not null references users(id) on delete cascade,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null
);
create index if not exists sessions_user_idx on sessions (user_id);

-- ---------------------------------------------------------------------------
-- Site AI-readiness audit (§4.8). worker/geo_worker/site_audit.py fills these.
-- readiness / technical / structured are 0–100. readiness currently covers the rule-based
-- groups (technical 30, structured 15) and is rescaled to 100; content and trust come later.
-- ---------------------------------------------------------------------------
create table if not exists audits (
  id            serial primary key,
  project_id    int not null references projects(id) on delete cascade,
  status        text not null default 'queued' check (status in ('queued','running','done','failed')),
  requested_by  text,
  base_url      text,
  pages         int,
  readiness     numeric,
  technical     numeric,
  structured    numeric,
  site          jsonb,               -- robots.txt, crawler tests, llms.txt, sitemap, per-check scores
  error         text,
  created_at    timestamptz not null default now(),
  started_at    timestamptz,
  finished_at   timestamptz
);

create table if not exists audit_pages (
  audit_id      int not null references audits(id) on delete cascade,
  url           text not null,
  source        text not null,       -- home | cited | sitemap
  weight        numeric not null,    -- page importance in the readiness score
  cited         int not null default 0,
  status        int,
  final_url     text,
  title         text,
  text_chars    int,
  schema_types  text[] not null default '{}',
  checks        jsonb not null,      -- {check_id: {score 0–1 | null, detail}}
  error         text,
  primary key (audit_id, url)
);

create table if not exists audit_issues (
  id            serial primary key,
  audit_id      int not null references audits(id) on delete cascade,
  check_id      text not null,
  group_name    text not null,
  severity      text not null check (severity in ('critical','high','medium','low')),
  title         text not null,
  detail        text,
  recommendation text,
  pages         int not null default 0,
  impact        numeric,             -- readiness points recovered if fixed
  examples      jsonb
);

-- GEO Score with readiness: the latest finished audit when the run was scored (null = 80-point rescale).
alter table run_metrics add column if not exists readiness numeric;
alter table run_metrics add column if not exists readiness_audit_id int;

-- One-time data changes run by the worker (geo_worker/cli.py, init-db).
create table if not exists schema_migrations (
  name        text primary key,
  applied_at  timestamptz not null default now()
);

-- v0.12: Perplexity web screen (ScraperAPI) for databases seeded before it existed.
insert into engines (code, label, engine, channel, adapter, unit_cost_usd, sort_order, builtin)
select v.code, v.label, v.engine, 'browser', v.code, v.cost, v.sort_order, true
from (values
  ('perplexity_web', 'Perplexity (화면)', 'Perplexity', 0.0055, 39),
  ('copilot_web', 'Microsoft Copilot (화면)', 'Microsoft Copilot', 0.0011, 60),
  ('naver_briefing_web', '네이버 AI 브리핑 (화면)', '네이버 AI 브리핑', 0.0011, 70),
  ('naver_aimode_web', '네이버 AI 모드 (화면)', '네이버 AI 모드', 0.0011, 71)
) as v (code, label, engine, cost, sort_order)
where exists (select 1 from engines)
on conflict (code) do nothing;

-- Web-screen provider of one engine (honeyb, dataforseo, scraperapi); null = the default chosen
-- on the settings page (WEB_PROVIDER).
alter table engines add column if not exists provider text;
