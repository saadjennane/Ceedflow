/** La traduction automatique des formulaires, pour l'équipe. */
import { formLangSchema } from '@ceed/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { translateTexts } from '../services/translate.js';
import { workspaceGuard } from './guard.js';
import { HttpError, parse } from './util.js';

const input = z.object({
  from: formLangSchema,
  to: z.array(formLangSchema).min(1),
  /* Aussi long qu'un texte qu'on peut écrire : une fiche de poste va jusqu'à 20 000 caractères. */
  texts: z.record(z.string(), z.string().max(20_000)),
});

export async function translateRoutes(app: FastifyInstance) {
  app.addHook('preHandler', workspaceGuard());
  app.post('/api/forms/translate', async (req) => {
    const { from, to, texts } = parse(input, req.body);
    if (Object.keys(texts).length > 600) throw new HttpError(422, 'Too much to translate at once.');
    return translateTexts(from, to, texts);
  });
}
