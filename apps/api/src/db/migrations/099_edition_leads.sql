-- Les chargés de cohorte : une ou plusieurs personnes de l'équipe suivent les
-- startups d'une édition. Des fiches de l'annuaire, comme le banc de mentors ;
-- la startup les voit sur la page de son programme, avec leur email.
alter table editions add column if not exists leads jsonb not null default '[]'::jsonb;
