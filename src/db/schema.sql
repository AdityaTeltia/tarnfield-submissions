create table if not exists users (
  id text primary key,
  name text not null,
  role text not null check (role in ('assistant','underwriter','senior','chief','compliance')),
  authority_usd bigint -- null means no limit
);

create table if not exists submissions (
  id text primary key,
  insured text not null,
  broker text not null,
  broker_email text not null,
  subject text not null,
  received_at timestamptz not null,
  -- Bumped whenever the file changes. A decision must name the version the person was looking at.
  version int not null default 1,
  status text not null default 'new' check (status in ('new','preparing','ready','needs_checking','waiting_broker','referred','decided','failed')),
  referred_to text check (referred_to in ('senior','chief')),
  created_at timestamptz not null default now()
);

create table if not exists documents (
  id text primary key,
  submission_id text not null references submissions(id),
  ordinal int not null,
  name text not null,
  format text not null check (format in ('email','pdf','xlsx')),
  sha256 text not null,
  bytes bytea not null,
  -- Numbered lines or cells with positions. This is what agents read and cite.
  pages jsonb not null,
  unique (submission_id, sha256)
);

create table if not exists runs (
  id text primary key,
  submission_id text not null references submissions(id),
  submission_version int not null,
  status text not null default 'running' check (status in ('running','done','failed')),
  guide_version text not null,
  error text,
  result jsonb,
  started_at timestamptz not null default now(),
  finished_at timestamptz
);

-- One row per finished step, so a stopped run continues instead of starting again.
create table if not exists run_steps (
  run_id text not null references runs(id),
  step text not null,
  output jsonb not null,
  agent jsonb,
  ms int not null,
  finished_at timestamptz not null default now(),
  primary key (run_id, step)
);

create table if not exists agents (
  key text primary key,
  lyzr_id text not null,
  version text not null,
  model text not null,
  updated_at timestamptz not null default now()
);

create table if not exists events (
  submission_id text not null references submissions(id),
  seq int not null,
  at timestamptz not null,
  actor text not null,
  type text not null,
  payload jsonb not null,
  prev_hash text not null,
  hash text not null,
  primary key (submission_id, seq)
);

create or replace function events_are_append_only() returns trigger language plpgsql as $$
begin raise exception '% are append-only', tg_table_name; end $$;
drop trigger if exists events_no_change on events;
create trigger events_no_change before update or delete on events for each row execute function events_are_append_only();
drop trigger if exists events_no_truncate on events;
create trigger events_no_truncate before truncate on events for each statement execute function events_are_append_only();

-- The last line of defence: whatever the code above it does, only a person who may decide can be behind a decision.
create or replace function only_people_decide() returns trigger language plpgsql as $$
begin
  if new.type = 'decision' and not exists (select 1 from users where id = new.actor and role in ('underwriter','senior','chief')) then
    raise exception 'A decision must come from an underwriter, not from %', new.actor;
  end if;
  return new;
end $$;
drop trigger if exists events_people_decide on events;
create trigger events_people_decide before insert on events for each row execute function only_people_decide();

-- Letters to and from the broker. The record keeps its own copy of each in events.
create table if not exists messages (
  id text primary key,
  submission_id text not null references submissions(id),
  direction text not null check (direction in ('out','in')),
  subject text not null,
  body text not null,
  asks jsonb not null default '[]',
  sent_by text references users(id),
  at timestamptz not null default now()
);

-- When the agents last took up a run. Stops two people paying for the same reading at once.
alter table runs add column if not exists claimed_at timestamptz not null default now();

-- Which version of the file a document arrived with. 1 is the first email.
alter table documents add column if not exists version int not null default 1;

-- The appetite guide. A change is a new version, and old versions stay as they were, because decisions point at them.
create table if not exists guides (
  seq int generated always as identity unique,
  version text primary key,
  body jsonb not null,
  published_by text references users(id),
  at timestamptz not null default now()
);
drop trigger if exists guides_no_change on guides;
create trigger guides_no_change before update or delete on guides for each row execute function events_are_append_only();

-- Which side a person took when documents disagreed. The other side is never removed from the file.
create table if not exists settlements (
  submission_id text not null references submissions(id),
  fact_key text not null,
  version int not null,
  norm text not null,
  by_user text not null references users(id),
  reason text not null,
  primary key (submission_id, fact_key, version)
);

-- Who is working on a file. It tells colleagues, and stops nobody.
alter table submissions add column if not exists owner text references users(id);

-- Entries on their way to the policy system. Written together with the decision, so neither can exist without the other.
create table if not exists policy_outbox (
  submission_id text not null references submissions(id),
  seq int not null, -- the entry in the record that this comes from
  body jsonb not null,
  attempts int not null default 0,
  next_try timestamptz not null default now(),
  problem text,
  sent_at timestamptz,
  ref text,
  primary key (submission_id, seq)
);
create index if not exists policy_outbox_waiting on policy_outbox (next_try) where sent_at is null;

-- STAND-IN for Tarnfield's own policy system. Our code reaches these two tables only through domain/policy-stand-in.ts.
create table if not exists standin_policies (
  number int generated always as identity (start with 48211),
  their_ref text primary key,
  revision int not null,
  body jsonb not null,
  updated_at timestamptz not null default now()
);
create table if not exists standin_switch (only_row boolean primary key default true check (only_row), offline boolean not null default false);
insert into standin_switch default values on conflict do nothing;

-- A file we could not read, or not in full, is kept with the reason. It is never dropped quietly.
alter table documents drop constraint if exists documents_format_check;
alter table documents add constraint documents_format_check check (format in ('email','pdf','xlsx','other'));
alter table documents add column if not exists problem text;

-- Calls to Lyzr per day, so a busy or malicious day has a known largest cost.
create table if not exists agent_calls (day date primary key, calls int not null);

-- Demonstration only: when the sample data was put back, by whom, and how much of people's work that removed.
create table if not exists demo_resets (at timestamptz primary key default now(), by_user text references users(id), lost jsonb not null default '{}');
