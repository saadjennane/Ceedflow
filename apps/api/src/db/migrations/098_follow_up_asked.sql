-- Les relances choisies à la main : l'équipe relance tout le monde, ou des
-- noms, et repose des questions qu'elle coche — une modification faite avant
-- que la relance existe n'a pas de date, rien ne la signale toute seule.
--
-- `asked` : les questions reposées par cette relance ([idQuestion]). Rien :
-- une relance ordinaire, qui ne demande que les questions nouvelles ou
-- modifiées. Une question reposée reste à revoir jusqu'à une réponse par un
-- lien envoyé après elle (voir `answered`).
alter table follow_ups add column if not exists asked jsonb;
