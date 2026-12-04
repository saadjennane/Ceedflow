-- La messagerie : des conversations, ceux qui y lisent, et ce qui s'y dit.
--
-- Quatre sortes, et qui y entre se lit sur la sorte plutôt que sur une liste
-- tenue à la main — sans quoi un associé arrivé après coup, ou une startup
-- sélectionnée la veille, resterait dehors :
--   team    : un groupe de l'équipe d'un centre, ses membres nommés ;
--   support : une entreprise et l'équipe CEED d'un centre — ses gens d'un côté,
--             toute l'équipe du centre de l'autre ;
--   cohort  : le canal d'une édition — les gens des startups sélectionnées,
--             et l'équipe du centre ;
--   direct  : deux personnes, nommées.
create table if not exists conversations (
  id              text        primary key,
  center_id       text        not null references centers(id) on delete cascade,
  kind            text        not null check (kind in ('team', 'support', 'cohort', 'direct')),
  title           text        not null default '',
  -- support : l'entreprise.
  org_id          text        references records(id) on delete cascade,
  -- cohort : l'édition.
  edition_id      text        references editions(id) on delete cascade,
  -- direct : les deux fiches, triées — une seule conversation par paire et par centre.
  pair_key        text,
  created_by      text        references records(id) on delete set null,
  created_at      timestamptz not null default now(),
  last_message_at timestamptz
);
create unique index if not exists conversations_support on conversations (center_id, org_id) where kind = 'support';
create unique index if not exists conversations_cohort on conversations (edition_id) where kind = 'cohort';
create unique index if not exists conversations_direct on conversations (center_id, pair_key) where kind = 'direct';
create index if not exists conversations_center on conversations (center_id, last_message_at desc);

-- Qui y lit, et jusqu'où. Pour team et direct, c'est aussi qui y entre ; pour
-- support et cohort, la ligne naît à la première lecture.
create table if not exists conversation_members (
  conversation_id text        not null references conversations(id) on delete cascade,
  record_id       text        not null references records(id) on delete cascade,
  last_read_at    timestamptz,
  -- Le dernier mail « messages non lus » envoyé pour cette conversation.
  emailed_at      timestamptz,
  joined_at       timestamptz not null default now(),
  primary key (conversation_id, record_id)
);
create index if not exists conversation_members_record on conversation_members (record_id);

create table if not exists messages (
  id              text        primary key,
  conversation_id text        not null references conversations(id) on delete cascade,
  author_id       text        references records(id) on delete set null,
  author_name     text        not null default '',
  -- Au nom de quoi l'on parle : « CEED », ou l'entreprise.
  author_org      text        not null default '',
  body            text        not null,
  created_at      timestamptz not null default now(),
  edited_at       timestamptz,
  -- Retiré par son auteur : la place reste, le texte part.
  deleted_at      timestamptz,
  -- Masqué par l'équipe, dans un canal de cohorte ou une conversation avec CEED.
  hidden_at       timestamptz,
  hidden_by       text        not null default ''
);
create index if not exists messages_conversation on messages (conversation_id, created_at desc);
