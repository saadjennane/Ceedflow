-- Une inscription au réseau des experts ne crée plus de fiche dans l'annuaire :
-- elle garde qui l'a envoyée, et la fiche naît à la validation — ou au refus,
-- quand l'équipe choisit de garder la personne. Celle qui existe déjà (même
-- email) est reprise, jamais doublée.
alter table experts alter column record_id drop not null;
alter table experts add column if not exists first_name text not null default '';
alter table experts add column if not exists last_name  text not null default '';
alter table experts add column if not exists email      text not null default '';
alter table experts add column if not exists phone      text not null default '';
alter table experts add column if not exists linkedin   text not null default '';
create index if not exists experts_email on experts (center_id, lower(email)) where record_id is null;
