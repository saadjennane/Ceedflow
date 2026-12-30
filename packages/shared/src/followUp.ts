/**
 * Les relances : des questions ajoutées à un formulaire, ou modifiées, après
 * qu'on y a répondu (voir `followUpFieldIds`), et le lien qui demande de les
 * compléter.
 */
import { z } from 'zod';
import type { FormField } from './blocks.js';
import type { FormLang } from './formLang.js';

/** Les six formulaires qu'on relance. */
export const FOLLOW_UP_KINDS = ['application', 'hr', 'expert', 'prep', 'report', 'kpi'] as const;
export type FollowUpKind = (typeof FOLLOW_UP_KINDS)[number];

/** Où en est une réponse. */
export interface FollowUpMark {
  /** Les questions nouvelles ou modifiées encore à remplir, qu'elle voit. */
  pending: number;
  /** La dernière relance qui les demandait — rien : personne n'a été relancé. */
  sentAt: string | null;
  /** Complétée par le lien. Rien avec `pending` à 0 : complétée autrement. */
  completedAt: string | null;
}

/** Une personne qui a répondu : de quoi la choisir dans la liste. */
export interface FollowUpPerson {
  id: string;
  name: string;
  /** Une adresse où lui écrire. */
  reachable: boolean;
  /** Ses questions nouvelles ou modifiées encore à remplir. */
  pending: number;
  /** Lesquelles. */
  pendingIds?: string[];
  /** Ajouté à la main par l'équipe, sans avoir rempli le formulaire. */
  manual?: boolean;
}

export interface FollowUpSummary {
  /** Par réponse : seulement celles qui ont quelque chose à dire. */
  marks: Record<string, FollowUpMark>;
  /** Combien de personnes ont quelque chose à compléter. */
  due: number;
  /** Parmi elles, combien ont une adresse où écrire. */
  reachable: number;
  /** Tous ceux qui ont répondu — on peut relancer qui on veut. */
  people: FollowUpPerson[];
  /** Les questions du formulaire, qu'on peut reposer. */
  questions: { id: string; label: string }[];
  /** Celles qui sont nouvelles ou modifiées pour au moins une personne : cochées d'office. */
  suggested: string[];
}

/**
 * Qui relancer : ceux qui ont quelque chose à compléter, tout le monde, ou des
 * noms choisis. Avec `questions`, on repose ces questions-là en plus — pour une
 * modification que rien n'a datée, faite avant que la relance existe.
 */
export const FOLLOW_UP_WHO = ['pending', 'all', 'some'] as const;
export type FollowUpWho = (typeof FOLLOW_UP_WHO)[number];
export const followUpSendSchema = z.object({
  who: z.enum(FOLLOW_UP_WHO).default('pending'),
  ids: z.array(z.string()).default([]),
  questions: z.array(z.string()).default([]),
});
export type FollowUpSend = z.infer<typeof followUpSendSchema>;

/** La page du lien. */
export interface FollowUpPage {
  title: string;
  from: string;
  name: string;
  /** Les nouvelles questions, et celles dont elles dépendent (lues, pas posées). */
  fields: FormField[];
  newIds: string[];
  /** Parmi elles, celles qui existaient déjà et ont été modifiées : leur réponse d'avant est dans `answers`. */
  changedIds: string[];
  /** Les réponses déjà données dont dépendent les nouvelles questions, et celles des questions modifiées. */
  answers: Record<string, unknown>;
  /** Plus rien à compléter. */
  completedAt: string | null;
  /** Le formulaire prend des fichiers. */
  files: boolean;
  /** Les langues du formulaire : la page se lit dans la même. */
  languages: FormLang[];
  baseLang: FormLang;
}

/** « 2 to update », « Sent 12 Jan · waiting », « Updated 14 Jan ». */
export function followUpLabel(mark: FollowUpMark, day: (iso: string) => string): string {
  if (!mark.sentAt) return `${mark.pending} to update`;
  if (mark.pending) return `Sent ${day(mark.sentAt)} · waiting`;
  return mark.completedAt ? `Updated ${day(mark.completedAt)}` : 'Updated';
}
