-- Quand une candidature est entrée dans la base — pas la date qu'elle porte.
-- Une candidature importée garde sa date d'envoi d'origine, souvent bien avant
-- les questions du formulaire d'aujourd'hui : la relance la compare à ce qui
-- est le plus tard des deux, pour ne pas lui réclamer des questions qui
-- existaient déjà quand elle est arrivée. Les lignes déjà là prennent
-- l'instant de la migration, après toute date d'ajout de question.
alter table candidates add column if not exists created_at timestamptz not null default now();
