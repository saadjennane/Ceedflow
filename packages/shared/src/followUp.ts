/**
 * Les relances : des questions ajoutées à un formulaire, ou modifiées, après
 * qu'on y a répondu (voir `followUpFieldIds`), et le lien qui demande de les
 * compléter.
 */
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

export interface FollowUpSummary {
  /** Par réponse : seulement celles qui ont quelque chose à dire. */
  marks: Record<string, FollowUpMark>;
  /** Combien de personnes ont quelque chose à compléter. */
  due: number;
  /** Parmi elles, combien ont une adresse où écrire. */
  reachable: number;
}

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

/** « To complete (2) », « Followed up 12 Jan · not completed yet », « … · completed 14 Jan ». */
export function followUpLabel(mark: FollowUpMark, day: (iso: string) => string): string {
  if (!mark.sentAt) return `To complete (${mark.pending})`;
  const sent = `Followed up ${day(mark.sentAt)}`;
  if (mark.pending) return `${sent} · not completed yet`;
  return mark.completedAt ? `${sent} · completed ${day(mark.completedAt)}` : `${sent} · completed`;
}
