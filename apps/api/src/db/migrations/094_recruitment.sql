-- Le recrutement d'un centre, pour sa propre équipe.
--
-- Des fiches de poste, chacune avec son formulaire ouvert par un lien ; des
-- candidats qui avancent dans un pipeline dont le centre règle les étapes, une
-- fois pour tous ses postes. Un candidat n'a pas de fiche dans l'annuaire : elle
-- naît quand il est recruté (`record_id`), en reprenant celle qui porte déjà son
-- email.

create table if not exists hr_settings (
  center_id  text        primary key references centers(id) on delete cascade,
  stages     jsonb       not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists hr_jobs (
  id              text        primary key,
  center_id       text        not null references centers(id) on delete cascade,
  title           text        not null,
  description     text        not null default '',
  location        text        not null default '',
  contract        text        not null default '',
  openings        integer     not null default 1,
  status          text        not null default 'open' check (status in ('open', 'closed')),
  apply_token     text        not null unique,
  form            jsonb       not null default '{}'::jsonb,
  created_by      text,
  created_by_name text        not null default '',
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index if not exists hr_jobs_center on hr_jobs (center_id, created_at desc);

create table if not exists hr_applicants (
  id               text        primary key,
  center_id        text        not null references centers(id) on delete cascade,
  job_id           text        not null references hr_jobs(id) on delete cascade,
  stage_id         text        not null,
  first_name       text        not null default '',
  last_name        text        not null default '',
  email            text        not null default '',
  phone            text        not null default '',
  linkedin         text        not null default '',
  motivation       text        not null default '',
  cv               jsonb,
  answers          jsonb       not null default '{}'::jsonb,
  source           text        not null default 'form' check (source in ('form', 'manual')),
  lang             text        not null default '',
  record_id        text        references records(id) on delete set null,
  note             text        not null default '',
  stage_changed_at timestamptz not null default now(),
  created_by_name  text        not null default '',
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index if not exists hr_applicants_job on hr_applicants (job_id, stage_id);
create index if not exists hr_applicants_center on hr_applicants (center_id);

-- Qui a fait passer qui d'une étape à l'autre, et quand.
create table if not exists hr_applicant_events (
  id           text        primary key,
  applicant_id text        not null references hr_applicants(id) on delete cascade,
  from_stage   text        not null default '',
  to_stage     text        not null,
  by_name      text        not null default '',
  created_at   timestamptz not null default now()
);
create index if not exists hr_applicant_events_applicant on hr_applicant_events (applicant_id, created_at);
