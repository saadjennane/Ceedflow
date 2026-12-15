-- La langue dans laquelle on a répondu : un formulaire se lit en plusieurs
-- langues, et l'équipe filtre les réponses sur celle-ci. Vide : la langue
-- principale du formulaire, ou une réponse d'avant.
alter table candidates add column if not exists lang text not null default '';
alter table experts add column if not exists lang text not null default '';
