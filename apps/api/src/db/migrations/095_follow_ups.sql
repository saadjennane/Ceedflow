-- Les relances : des questions ajoutées à un formulaire après qu'on y a
-- répondu, et l'email qui demande de les compléter.
--
-- Une ligne par email envoyé. `target_id` est la réponse relancée — une
-- candidature, un candidat à un poste, un expert, une séance (préparation ou
-- compte rendu), une mesure KPI (« moment:candidature »). Le lien est
-- personnel : il n'ouvre que les nouvelles questions de cette réponse, et ce
-- qu'on y écrit s'ajoute à elle.
create table if not exists follow_ups (
  id           text        primary key,
  kind         text        not null check (kind in ('application', 'hr', 'expert', 'prep', 'report', 'kpi')),
  scope_id     text        not null,
  target_id    text        not null,
  token        text        not null unique,
  to_email     text        not null default '',
  to_name      text        not null default '',
  sent_by_name text        not null default '',
  sent_at      timestamptz not null default now(),
  completed_at timestamptz
);
create index if not exists follow_ups_target on follow_ups (kind, target_id, sent_at desc);
create index if not exists follow_ups_scope on follow_ups (kind, scope_id);
