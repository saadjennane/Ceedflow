-- Le plan d'action d'une startup dans un programme.
--
-- Un plan par candidature (une startup dans une édition) : les objectifs fixés
-- avec l'équipe, chacun avec son échéance ; les actions qui y mènent, qui sont
-- des tâches comme les autres, rattachées à un objectif ; les besoins, que la
-- startup propose et que l'équipe valide ou écarte. Les actualités, elles,
-- sont à la startup et non au programme : le même fil se lit dans chacun de
-- ses programmes.

create table if not exists plan_objectives (
  id              text primary key,
  candidate_id    text        not null references candidates(id) on delete cascade,
  title           text        not null,
  detail          text        not null default '',
  due_on          date,
  -- 'open' | 'reached' | 'dropped'
  state           text        not null default 'open' check (state in ('open', 'reached', 'dropped')),
  position        integer     not null default 0,
  created_at      timestamptz not null default now(),
  created_by_name text        not null default '',
  closed_at       timestamptz
);
create index if not exists plan_objectives_candidate on plan_objectives (candidate_id, position);

-- Une action du plan est une tâche : elle arrive dans « À faire » de celui à
-- qui elle est confiée, se coche comme une tâche, et suit l'objectif.
alter table tasks add column if not exists objective_id text references plan_objectives(id) on delete set null;
create index if not exists tasks_objective on tasks (objective_id) where objective_id is not null;

create table if not exists plan_needs (
  id               text primary key,
  candidate_id     text        not null references candidates(id) on delete cascade,
  text             text        not null,
  -- Un des besoins de la fiche (fundraising, markets…), ou vide.
  area             text        not null default '',
  -- 'startup' : proposé par la startup ; 'ceed' : noté par l'équipe.
  origin           text        not null default 'startup' check (origin in ('startup', 'ceed')),
  -- 'proposed' : à valider ; 'accepted' : retenu ; 'dismissed' : écarté.
  state            text        not null default 'proposed' check (state in ('proposed', 'accepted', 'dismissed')),
  objective_id     text references plan_objectives(id) on delete set null,
  note             text        not null default '',
  created_at       timestamptz not null default now(),
  created_by_name  text        not null default '',
  decided_at       timestamptz,
  decided_by_name  text        not null default ''
);
create index if not exists plan_needs_candidate on plan_needs (candidate_id, created_at);

create table if not exists org_news (
  id         text primary key,
  org_id     text        not null references records(id) on delete cascade,
  -- 'client' | 'product' | 'team' | 'funding' | 'partnership' | 'other'
  kind       text        not null default 'other',
  text       text        not null,
  by_id      text references records(id) on delete set null,
  by_name    text        not null default '',
  created_at timestamptz not null default now()
);
create index if not exists org_news_org on org_news (org_id, created_at desc);

-- Quand le plan a changé, et par qui : la startup lit « mis à jour le … par … ».
alter table candidates add column if not exists plan_updated_at      timestamptz;
alter table candidates add column if not exists plan_updated_by_name text not null default '';
