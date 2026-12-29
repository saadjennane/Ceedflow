-- Les relances, aussi pour une question modifiée après qu'on y a répondu.
--
-- Une question nouvelle est complétée quand sa réponse n'est plus vide. Une
-- question modifiée, elle, avait souvent déjà une réponse : on retient donc,
-- relance par relance, quand la personne a répondu à chaque question par son
-- lien — { idQuestion: date }. Une modification plus récente la redemande.
alter table follow_ups add column if not exists answered jsonb not null default '{}'::jsonb;
