/**
 * Le plan d'action d'une startup dans un programme.
 *
 * Les objectifs sont fixés par l'équipe avec la startup, chacun avec une
 * échéance — pas de cible chiffrée : on suit le temps qui passe, et l'équipe
 * marque l'objectif atteint. Les actions sont des tâches rattachées à un
 * objectif. Les besoins viennent de la startup (ou de l'équipe) et sont validés
 * par l'équipe. Les actualités sont le fil de la startup.
 */
import { z } from 'zod';

export const OBJECTIVE_STATES = ['open', 'reached', 'dropped'] as const;
export type ObjectiveState = (typeof OBJECTIVE_STATES)[number];

export const PLAN_NEED_STATES = ['proposed', 'accepted', 'dismissed'] as const;
export type PlanNeedState = (typeof PLAN_NEED_STATES)[number];

export const NEWS_KINDS = ['client', 'product', 'team', 'funding', 'partnership', 'other'] as const;
export type NewsKind = (typeof NEWS_KINDS)[number];

export const NEWS_KIND_LABEL: Record<NewsKind, { fr: string; en: string }> = {
  client: { fr: 'Client', en: 'Client' },
  product: { fr: 'Produit', en: 'Product' },
  team: { fr: 'Équipe', en: 'Team' },
  funding: { fr: 'Financement', en: 'Funding' },
  partnership: { fr: 'Partenariat', en: 'Partnership' },
  other: { fr: 'Autre', en: 'Other' },
};

/** Qui porte une action : la startup, l'équipe CEED, ou le mentor de la startup. */
export const ACTION_OWNERS = ['startup', 'ceed', 'mentor'] as const;
export type ActionOwner = (typeof ACTION_OWNERS)[number];

export interface PlanAction {
  /** L'identifiant de la tâche. */
  id: string;
  title: string;
  dueOn: string | null;
  done: boolean;
  who: ActionOwner;
  whoName: string;
}

export interface PlanObjective {
  id: string;
  title: string;
  detail: string;
  dueOn: string | null;
  state: ObjectiveState;
  createdAt: string;
  closedAt: string | null;
  actions: PlanAction[];
}

export interface PlanNeed {
  id: string;
  text: string;
  area: string;
  origin: 'startup' | 'ceed';
  state: PlanNeedState;
  objectiveId: string | null;
  note: string;
  createdAt: string;
  createdByName: string;
  decidedAt: string | null;
  decidedByName: string;
}

export interface OrgNews {
  id: string;
  kind: NewsKind;
  text: string;
  byName: string;
  createdAt: string;
  /** La startup peut retirer ce qu'elle a publié. */
  mine?: boolean;
}

export interface ActionPlan {
  candidateId: string;
  orgName: string;
  updatedAt: string | null;
  updatedByName: string;
  objectives: PlanObjective[];
  needs: PlanNeed[];
  news: OrgNews[];
  /** Les besoins cochés sur la fiche de la startup, à reprendre dans le plan. */
  profileNeeds: string[];
  /** La startup a un mentor : une action peut lui être confiée. */
  hasMentor: boolean;
}

export const objectiveInput = z.object({
  title: z.string().trim().min(1, 'Name the objective.'),
  detail: z.string().default(''),
  dueOn: z.string().nullable().default(null),
});

export const objectivePatch = z.object({
  title: z.string().trim().min(1).optional(),
  detail: z.string().optional(),
  dueOn: z.string().nullable().optional(),
  state: z.enum(OBJECTIVE_STATES).optional(),
});

export const planActionInput = z.object({
  title: z.string().trim().min(1, 'Say what has to be done.'),
  dueOn: z.string().nullable().default(null),
  who: z.enum(ACTION_OWNERS).default('startup'),
});

export const planNeedInput = z.object({
  text: z.string().trim().min(1, 'Describe the need.').max(500),
  area: z.string().default(''),
});

export const planNeedPatch = z.object({
  state: z.enum(PLAN_NEED_STATES).optional(),
  objectiveId: z.string().nullable().optional(),
  note: z.string().optional(),
});

export const newsInput = z.object({
  kind: z.enum(NEWS_KINDS).default('other'),
  text: z.string().trim().min(1, 'Write your news.').max(1000),
});
