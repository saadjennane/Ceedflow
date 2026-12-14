-- Le réseau des experts d'un centre.
--
-- Un expert est un individu de l'annuaire — jamais une deuxième fiche : ce qui
-- lui est propre (ses compétences, son statut dans le réseau, ce qu'il accepte
-- de partager) tient sur une ligne à part, une par centre.
--
-- Les compétences sont celles du centre : une liste qu'il tient, à laquelle un
-- expert peut en ajouter en s'inscrivant. Une compétence ajoutée ainsi attend
-- (`official = false`) : l'équipe la reprend dans la liste, ou la fond dans
-- une autre quand deux experts ont écrit la même chose autrement.

create table if not exists expert_settings (
  center_id  text        primary key references centers(id) on delete cascade,
  join_token text        not null unique,
  form       jsonb       not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists expert_skills (
  id         text        primary key,
  center_id  text        not null references centers(id) on delete cascade,
  label      text        not null,
  official   boolean     not null default true,
  position   integer     not null default 0,
  created_at timestamptz not null default now()
);
create unique index if not exists expert_skills_label on expert_skills (center_id, lower(label));

create table if not exists experts (
  id               text        primary key,
  center_id        text        not null references centers(id) on delete cascade,
  record_id        text        not null references records(id) on delete cascade,
  status           text        not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  source           text        not null default 'manual' check (source in ('form', 'manual')),
  job_title        text        not null default '',
  company          text        not null default '',
  bio              text        not null default '',
  share_contact    boolean     not null default true,
  answers          jsonb       not null default '{}'::jsonb,
  submitted_at     timestamptz,
  reviewed_by      text,
  reviewed_by_name text        not null default '',
  reviewed_at      timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create unique index if not exists experts_record on experts (center_id, record_id);
create index if not exists experts_center on experts (center_id, status);

create table if not exists expert_skill_links (
  expert_id text not null references experts(id) on delete cascade,
  skill_id  text not null references expert_skills(id) on delete cascade,
  primary key (expert_id, skill_id)
);
create index if not exists expert_skill_links_skill on expert_skill_links (skill_id);

-- Qui a contacté qui : la startup qui demande les coordonnées, puis le moyen
-- qu'elle choisit. Le nom de l'expert est recopié : le retirer du réseau ne
-- doit pas effacer ce qui s'est passé.
create table if not exists expert_contacts (
  id          text        primary key,
  center_id   text        not null references centers(id) on delete cascade,
  expert_id   text        references experts(id) on delete set null,
  expert_name text        not null default '',
  block_id    text        references blocks(id) on delete set null,
  edition_id  text        references editions(id) on delete set null,
  org_id      text        references records(id) on delete set null,
  by_id       text        references records(id) on delete set null,
  by_name     text        not null default '',
  channel     text        not null check (channel in ('reveal', 'email', 'phone', 'linkedin', 'message')),
  created_at  timestamptz not null default now()
);
create index if not exists expert_contacts_center on expert_contacts (center_id, created_at desc);
create index if not exists expert_contacts_expert on expert_contacts (expert_id);
create index if not exists expert_contacts_block on expert_contacts (block_id);
