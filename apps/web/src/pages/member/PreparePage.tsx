/**
 * Préparer une séance, du côté de la startup — dans son espace, connectée.
 *
 * The booking link only picks a time; what the startup writes before the
 * session is written here, behind its sign-in. The interlocutor reads it
 * beforehand and may correct it; once locked, the startup reads the corrected
 * version without changing it.
 */
import { dirOf, localField, localPage, type FormField, type FormLang, type FormPage } from '@ceed/shared';
import { LangPicker, useFormLang } from '../../ui/LangPicker';
import { useEffect } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../../lib/api';
import { formatDate } from '../../lib/format';
import { useAsync } from '../../lib/useAsync';
import { Icon } from '../../ui/Icon';
import { PrepForm } from '../../ui/PrepForm';
import '../../ui/builder.css';
import '../../ui/directory.css';

interface Prepare {
  id: string;
  candidateId?: string;
  blockName: string;
  programName: string;
  orgName: string;
  personName: string;
  heldOn: string | null;
  startTime: string | null;
  location: string;
  meetingLink: string;
  token?: string;
  status: 'planned' | 'held' | 'cancelled' | 'no_show';
  /** Ouverte par CEED : la page telle que la startup la verra, sans rien écrire. */
  asStaff?: boolean;
  prep: {
    pages: { page: FormPage; fields: FormField[] }[];
    languages?: FormLang[];
    baseLang?: FormLang;
    texts?: Partial<Record<FormLang, Record<string, string>>>;
    answers: Record<string, unknown>;
    locked: boolean;
    submittedAt: string | null;
    editedByName: string;
  } | null;
}

export function PreparePage() {
  const { meetingId = '', blockId = '', candidateId = '' } = useParams();
  /* L'aperçu pour CEED d'une startup pas encore invitée : le formulaire qu'elle aura. */
  const preview = Boolean(blockId && candidateId);
  const page = useAsync(
    () =>
      preview
        ? api.get<Prepare>(`/api/blocks/${blockId}/one-to-one/preview-page/${candidateId}`)
        : api.get<Prepare>(`/api/me/prepare/${meetingId}`),
    `${meetingId}:${blockId}:${candidateId}`,
  );
  const navigate = useNavigate();
  const prepLangs = page.data?.prep;
  const [flang, setFlang] = useFormLang(prepLangs ? { languages: prepLangs.languages ?? [], baseLang: prepLangs.baseLang ?? 'fr' } : null);
  /* Les questions reliées à la fiche : ce qu'elle en dit déjà, tant que rien n'est écrit. */
  const linked = (page.data?.prep?.pages ?? []).flatMap((p) => p.fields).filter((f) => f.fromProfile);
  const sheet = useAsync(
    () =>
      page.data?.candidateId && linked.length && !page.data.prep?.submittedAt
        ? api.post<Record<string, unknown>>('/api/me/prefill', { candidateId: page.data.candidateId, fields: linked })
        : Promise.resolve({} as Record<string, unknown>),
    `prep-sheet:${page.data?.candidateId ?? ''}:${linked.length}`,
  );

  useEffect(() => {
    const next = encodeURIComponent(preview ? `/preview/prepare/${blockId}/${candidateId}` : `/prepare/${meetingId}`);
    if (page.error?.includes('Sign in')) navigate(`/login?next=${next}`);
    else if (page.error?.includes('Choose your own password')) navigate(`/me?next=${next}`);
  }, [page.error, navigate, meetingId, preview, blockId, candidateId]);

  if (page.loading) return <div className="member-shell" />;
  if (page.error || !page.data) {
    return (
      <div className="member-shell">
        <div className="member-body">
          <div className="empty stack" style={{ gap: 10, alignItems: 'center' }}>
            <span>{page.error ?? 'Not found.'}</span>
            {/* Connectée sous un autre compte : en changer, et revenir ici. */}
            {page.error?.includes('not part of') && (
              <button
                className="btn primary sm"
                onClick={async () => {
                  await api.post('/api/auth/logout');
                  navigate(`/login?next=${encodeURIComponent(`/prepare/${meetingId}`)}`);
                }}
              >
                Sign in with another account
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }
  const data = page.data;
  const prep = data.prep;

  return (
    <div className="member-shell">
      <div className="member-bar">
        <Link className="btn ghost sm" to="/me">
          <Icon name="chevronLeft" size={13} /> My space
        </Link>
        <span style={{ flex: 1, minWidth: 0 }}>
          <strong style={{ fontSize: 13 }}>
            {data.blockName}
            {data.personName ? ` · with ${data.personName}` : ''}
          </strong>
          <span className="faint" style={{ display: 'block', fontSize: 12 }}>
            {data.orgName} · {data.programName}
            {data.heldOn ? ` · ${formatDate(data.heldOn)}${data.startTime ? ` ${data.startTime}` : ''}` : ''}
            {data.location ? ` · ${data.location}` : ''}
          </span>
          {data.meetingLink && (
            <a href={data.meetingLink} target="_blank" rel="noreferrer" style={{ fontSize: 12 }}>
              Join the video call
            </a>
          )}
        </span>
      </div>

      <div className="member-body stack" style={{ gap: 16 }}>
        {data.asStaff && (
          <div className="callout">
            <Icon name="eye" size={15} />
            <div>
              You are seeing what <strong>{data.orgName}</strong> will see on this link. Read-only — nothing you do here
              is saved or sent.
            </div>
          </div>
        )}
        {!prep ? (
          <div className="empty">
            {data.status === 'cancelled' ? 'This meeting was cancelled.' : 'Nothing to prepare for this meeting.'}
          </div>
        ) : (
          <section className="card card-pad stack" style={{ gap: 10 }}>
            <div className="row wrap" style={{ gap: 6 }}>
              <h2 style={{ margin: 0, fontSize: 16, flex: 1 }}>Prepare the session</h2>
              {prep.locked ? (
                <span className="badge">Locked</span>
              ) : prep.submittedAt ? (
                <span className="badge ok">Sent · {formatDate(prep.submittedAt)}</span>
              ) : (
                <span className="badge warn">To prepare</span>
              )}
            </div>
            <p className="faint" style={{ margin: 0, fontSize: 12.5 }}>
              {prep.locked
                ? 'Your preparation is locked: you can read it, no longer change it.'
                : 'Your interlocutor reads it before the session. You can change it until it is locked.'}
              {prep.editedByName && ` Updated by ${prep.editedByName}.`}
            </p>
            <LangPicker languages={prep.languages ?? []} value={flang} onChange={setFlang} />
            <div dir={dirOf(flang)} lang={flang}>
            <PrepForm
              key={`${prep.submittedAt}-${prep.locked}-${Object.keys(sheet.data ?? {}).length}`}
              pages={
                /* Lue dans sa langue : les questions traduites, les réponses gardées telles quelles. */
                prep.pages.map(({ page: pg, fields }) => ({
                  page: localPage(pg, flang, prep.baseLang ?? 'fr'),
                  fields: fields.map((f) => localField(f, flang, prep.baseLang ?? 'fr')),
                }))
              }
              answers={{ ...(sheet.data ?? {}), ...prep.answers }}
              readOnly={prep.locked || !!data.asStaff}
              saveLabel="Save draft"
              sendLabel={prep.submittedAt ? 'Update' : 'Send to my interlocutor'}
              savedSay="Saved."
              onSave={async (answers, send) => {
                page.set(await api.put<Prepare>(`/api/me/prepare/${meetingId}`, { answers, submit: send }));
              }}
            />
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
