/**
 * Les One to One d'une brique, comme les séances d'un comité.
 *
 * A day at a time: its interlocutors side by side, each with their column of
 * slots, and the startups on the right — dragged onto a slot, or invited to
 * book one themselves. Clicking a startup opens its meeting and the report.
 * The Reporting view sums the reports up, question by question or startup
 * by startup.
 */
import {
  MEETING_STATUS_LABEL,
  daySlots,
  formPages,
  mentorsOf,
  meetingState,
  summarise,
  type Block,
  type Candidate,
  type FormField,
  type OneToOneConfig,
  type OneToOneDay,
  type OneToOneMeeting,
  type PersonRef,
  type QuestionSummary,
  pairingOf,
  meetingWith,
  takesPart,
  prepForm,
  reportForm,
  sharedReport,
  formProgress,
  pendingConsents,
} from '@ceed/shared';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ApiError, api } from '../../lib/api';
import { formatDate, todayIso } from '../../lib/format';
import { useAsync } from '../../lib/useAsync';
import { download, toWorkbook, type Cell } from '../../lib/xlsx';
import { FormPageBody } from '../../ui/FormPages';
import { FollowUpButton, FollowUpTag, useFollowUps } from '../../ui/FollowUp';
import { Icon } from '../../ui/Icon';
import { ConfirmDialog, Drawer, Modal, useToast } from '../../ui/Overlays';
import { INVITE_WORDS } from '../builder/panels/OneToOnePanel';
import { PrepForm } from '../../ui/PrepForm';
import '../../ui/directory.css';

interface View {
  block: Block;
  config: OneToOneConfig;
  meetings: OneToOneMeeting[];
  pool: { candidate: Candidate }[];
  interlocutors: PersonRef[];
  days: OneToOneDay[];
  reach: { upstream: number; track: number; from: string | null };
}

/** A badge per state: what the reader needs to know first. */
const STATE_BADGE: Record<ReturnType<typeof meetingState>, { label: string; tone: string }> = {
  scheduled: { label: 'Scheduled', tone: 'badge info' },
  awaiting: { label: 'Awaiting answer', tone: 'badge warn' },
  unscheduled: { label: 'No time yet', tone: 'badge' },
  declined: { label: 'Declined', tone: 'badge stop' },
  to_report: { label: 'Report due', tone: 'badge warn' },
  reported: { label: 'Report sent', tone: 'badge ok' },
  no_show: { label: 'No-show', tone: 'badge stop' },
  cancelled: { label: 'Cancelled', tone: 'badge' },
};

/** La personne derrière la startup : qui a répondu, sinon qui a reçu l'invitation, sinon son contact. */
const startupPerson = (m: OneToOneMeeting) => m.answeredByName || m.invitedName || m.contactName;

/** Ce qu'on sait des personnes de la startup, en une ligne : à qui c'est parti, qui a répondu. */
function peopleLine(m: OneToOneMeeting): string {
  const parts: string[] = [];
  if (m.invitedName) parts.push(`Invited: ${m.invitedName}`);
  if (m.answeredByName) {
    const verb = m.rsvpState === 'declined' ? 'Declined' : m.invite === 'slots' ? 'Booked' : 'Accepted';
    parts.push(`${verb} by ${m.answeredByName}`);
  }
  return parts.join(' · ') || (m.contactName ? `Contact: ${m.contactName}` : '');
}

const when = (m: Pick<OneToOneMeeting, 'heldOn' | 'startTime'>) =>
  m.heldOn ? `${formatDate(m.heldOn)}${m.startTime ? ` · ${m.startTime}` : ''}` : 'No time yet';

/**
 * Ceux qu'une startup doit encore voir : ses mentors sans rendez-vous avec
 * elle — ou, sans mentor, quelqu'un (null) tant qu'elle n'en a aucun.
 */
function stillToMeet(
  config: OneToOneConfig,
  live: OneToOneMeeting[],
  candidate: Candidate,
): (string | null)[] {
  const theirs = live.filter((m) => m.candidateId === candidate.id);
  if (pairingOf(config) === 'together') return theirs.length ? [] : [null];
  const mine = mentorsOf(config, candidate);
  if (!mine.length) return theirs.length ? [] : [null];
  return mine.filter((id) => !theirs.some((m) => m.personId === id));
}

/** What is being dragged: a placed meeting, or a startup with none yet. */
type Dragged = { kind: 'meeting'; meeting: OneToOneMeeting } | { kind: 'startup'; candidate: Candidate };

export function OneToOneWorkspace({ block, onOpenSetup }: { block: Block; onOpenSetup: (id: string) => void }) {
  const view = useAsync(() => api.get<View>(`/api/blocks/${block.id}/one-to-one`), `oto:${block.id}`);
  const [side, setSide] = useState<'planning' | 'reporting'>('planning');
  const [dayId, setDayId] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [placing, setPlacing] = useState<{ day: OneToOneDay; personId: string; startTime: string } | null>(null);
  const [inviting, setInviting] = useState(false);
  const [planning, setPlanning] = useState(false);
  /* Une série à créer pour une startup précise, depuis la vue des séries. */
  const [planningFor, setPlanningFor] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState<string | null>(null);
  const drag = useRef<Dragged | null>(null);
  const toast = useToast();
  /* Les questions ajoutées après coup : à la préparation (la startup relancée), au compte rendu (l'interlocuteur). */
  const setup = view.data?.config;
  const followUps = {
    prep: useFollowUps(setup && prepForm(setup) ? `/api/blocks/${block.id}/follow-ups/prep` : null),
    report: useFollowUps(setup && !sharedReport(setup) ? `/api/blocks/${block.id}/follow-ups/report` : null),
  };
  useEffect(() => {
    followUps.prep.reload();
    followUps.report.reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view.data]);

  if (view.error) return <div className="empty">{view.error}</div>;
  if (!view.data) return <div className="empty">Loading…</div>;
  const data = view.data;
  const { config, days, meetings, pool, interlocutors } = data;
  const opened = meetings.find((m) => m.id === openId) ?? null;
  const current = days.find((d) => d.id === dayId) ?? days.find((d) => (d.heldOn ?? '') >= todayIso()) ?? days[0] ?? null;
  const name = (id: string | null) => interlocutors.find((p) => p.id === id)?.name ?? '';
  const live = meetings.filter((m) => m.status !== 'cancelled');

  /* Planifier ne demande que des interlocuteurs : le reste — questions du
     compte rendu, journées — se dit sans cacher l'écran. */
  if (!config.interlocutors.length) {
    return (
      <div className="empty" style={{ padding: 26 }}>
        <h3>Nobody to meet yet</h3>
        <p>Name the mentors and experts the startups will meet, in the Interlocutors tab of the setup.</p>
        <button className="btn primary" onClick={() => onOpenSetup(block.id)}>
          <Icon name="settings" size={14} /> Open the setup
        </button>
      </div>
    );
  }

  /* Le rail, comme au comité : ce qui attend sur cette journée, puis le vivier.
     Une startup y reste tant qu'il lui manque un rendez-vous — avec l'un de
     ses mentors quand elle en a, avec quiconque sinon. */
  const unplaced = pool.filter((p) => stillToMeet(config, live, p.candidate).length > 0);
  const booking = live.filter((m) => m.invite === 'slots' && !m.heldOn);
  const noTime = live.filter((m) => m.invite !== 'slots' && !m.heldOn);
  const onDay = current ? live.filter((m) => m.dayId === current.id) : [];
  /* Ensemble : une seule colonne — la startup les voit tous à la fois. */
  const together = pairingOf(config) === 'together';
  /* Datés mais sur aucune case : leur journée a été supprimée, ses horaires ou
     sa durée ont changé depuis, ou leur interlocuteur n'y reçoit plus. Ils
     n'apparaissaient nulle part — ni à placer, ni sur la grille. */
  const offGrid = live.filter((m) => {
    if (!m.heldOn) return false;
    const day = m.dayId ? days.find((d) => d.id === m.dayId) : null;
    if (!day || !m.startTime) return true;
    /* Une heure hors des créneaux reste dans sa journée : elle s'y montre comme posée à la main. */
    return !together && !!m.personId && !day.interlocutors.includes(m.personId);
  });
  /* Les lignes d'une colonne : les créneaux de la journée, plus les heures
     posées à la main qui n'en sont pas un. */
  const rowsOf = (d: OneToOneDay, personId: string) => {
    const std = daySlots(d).map((slot) => ({ startsAt: slot.startsAt, added: false }));
    const extra = live
      .filter((m) => m.dayId === d.id && m.startTime && (together || m.personId === personId))
      .map((m) => m.startTime!)
      .filter((t, i, all) => all.indexOf(t) === i && !std.some((slot) => slot.startsAt === t))
      .map((t) => ({ startsAt: t, added: true }));
    return [...std, ...extra].sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  };
  const seats = (d: OneToOneDay) => (together ? Math.min(1, d.interlocutors.length) : d.interlocutors.length);
  const columns = (d: OneToOneDay) => (together ? d.interlocutors.slice(0, 1) : d.interlocutors);
  const capacity = current ? daySlots(current).length * seats(current) : 0;

  const refresh = async () => view.set(await api.get<View>(`/api/blocks/${block.id}/one-to-one`));

  /** Une startup posée sur une case : un rendez-vous de plus, ou un rendez-vous déplacé. */
  const dropOn = async (day: OneToOneDay, personId: string, startTime: string) => {
    const payload = drag.current;
    drag.current = null;
    setOver(null);
    if (!payload) return;
    setBusy(true);
    try {
      if (payload.kind === 'startup') {
        await api.post(`/api/blocks/${block.id}/meetings`, {
          candidateIds: [payload.candidate.id],
          personId,
          dayId: day.id,
          /* Placée par l'équipe : proposée ou fixée, selon la brique — jamais
             « à réserver », puisque l'heure est déjà choisie. */
          invite: config.invite === 'slots' ? 'none' : config.invite,
          heldOn: day.heldOn,
          startTime,
        });
      } else {
        await api.patch(`/api/meetings/${payload.meeting.id}`, { personId, dayId: day.id, heldOn: day.heldOn, startTime });
      }
      await refresh();
    } catch (err) {
      toast((err as Error).message, true);
    } finally {
      setBusy(false);
    }
  };

  /** Hors de la case, pas hors du programme : le rendez-vous reste, sans heure. */
  const clearTime = async (m: OneToOneMeeting) => {
    setBusy(true);
    try {
      await api.patch(`/api/meetings/${m.id}`, { heldOn: null, startTime: null, dayId: null });
      await refresh();
    } catch (err) {
      toast((err as Error).message, true);
    } finally {
      setBusy(false);
    }
  };

  const inform = async () => {
    setBusy(true);
    try {
      const sent = await api.post<{ startups: number; people: number; meetings: number; noAddress: number }>(
        `/api/blocks/${block.id}/one-to-one/inform`,
        { dayId: current?.id ?? null },
      );
      /* La vraie raison quand rien ne part : pas de rendez-vous, pas d'adresse, ou tout le monde déjà prévenu. */
      const missing = sent.noAddress ? ` ${sent.noAddress} startup${sent.noAddress === 1 ? ' has' : 's have'} no address to write to.` : '';
      toast(
        sent.startups || sent.people
          ? `Written to ${sent.startups} startup${sent.startups === 1 ? '' : 's'} and ${sent.people} interlocutor${sent.people === 1 ? '' : 's'}.${missing}`
          : !sent.meetings
            ? 'No meeting on this day yet — place startups on its slots, or invite them to book. Nothing to announce.'
            : sent.noAddress
              ? `Nobody new to tell.${missing}`
              : 'Everybody with a meeting on this day has already been told.',
        !sent.startups && !sent.people && !sent.meetings,
      );
      await refresh();
    } catch (err) {
      toast((err as Error).message, true);
    } finally {
      setBusy(false);
    }
  };

  const chip = (candidate: Candidate, extra?: ReactNode, meeting?: OneToOneMeeting) => (
    <div
      className="pool-chip"
      key={meeting?.id ?? candidate.id}
      draggable={!busy}
      onDragStart={() => {
        drag.current = meeting ? { kind: 'meeting', meeting } : { kind: 'startup', candidate };
      }}
    >
      <span className="grip">
        <Icon name="drag" size={12} />
      </span>
      <span className="chip-name" title={meeting ? peopleLine(meeting) : candidate.contactName}>
        {candidate.orgName}
        {(meeting ? startupPerson(meeting) : candidate.contactName) && (
          <span className="chip-person">{meeting ? startupPerson(meeting) : candidate.contactName}</span>
        )}
      </span>
      {extra}
    </div>
  );

  const noQuestion = !reportForm(config).fields.length;

  return (
    <>
      {noQuestion && (
        <div className="callout">
          <Icon name="form" size={15} />
          <div style={{ flex: 1 }}>
            The report has no question yet — you can plan meetings now, and add what the interlocutors write afterwards
            in the <strong>Report</strong> tab of the setup.
          </div>
          <button className="btn sm" onClick={() => onOpenSetup(block.id)}>Open the setup</button>
        </div>
      )}
      {/* ---- which day, and what to do with it ---- */}
      <div className="work-head">
        <div className="seg" role="group" aria-label="View">
          <button className={side === 'planning' ? 'on' : ''} onClick={() => setSide('planning')}>
            <Icon name="calendar" size={13} /> Planning
          </button>
          <button className={side === 'reporting' ? 'on' : ''} onClick={() => setSide('reporting')}>
            <Icon name="form" size={13} /> Reporting
          </button>
        </div>
        {side === 'planning' && (
          <div className="work-pick">
            {days.map((d) => (
              <button
                key={d.id}
                className={d.id === current?.id ? 'track on' : 'track'}
                onClick={() => setDayId(d.id)}
                /* Une journée passée ne propose plus de créneau : elle se lit comme telle. */
                style={d.heldOn && d.heldOn < todayIso() ? { opacity: 0.55 } : undefined}
                title={d.heldOn && d.heldOn < todayIso() ? 'This day has passed — it offers no slot any more' : undefined}
              >
                {d.name || 'Day'}
                <span className="faint" style={{ fontWeight: 400 }}>
                  {' '}
                  · {formatDate(d.heldOn)} · {live.filter((m) => m.dayId === d.id).length}/
                  {daySlots(d).length * seats(d)}
                </span>
              </button>
            ))}
          </div>
        )}
        <div className="spacer" />
        {side === 'planning' && (
          <>
            {/* Inviter : les startups choisissent leur créneau elles-mêmes. */}
            {config.invite === 'slots' && (
              <button
                className="btn primary sm"
                disabled={busy || !pool.length}
                onClick={() => setInviting(true)}
                title="Send startups their link to pick a slot — or send it again"
              >
                <Icon name="send" size={13} /> Invite to book
              </button>
            )}
            <button
              className="btn sm"
              disabled={busy || !current}
              onClick={inform}
              title="Announce their meeting to the startups and interlocutors already placed on this day, who have not been told yet"
            >
              <Icon name="send" size={13} /> Announce this day
            </button>
            <button className="btn ghost sm" onClick={() => setPlanning(true)} title="A meeting outside the days">
              <Icon name="plus" size={13} /> Meeting
            </button>
          </>
        )}
      </div>

      {side === 'reporting' ? (
        <Reports data={data} onOpen={setOpenId} followUps={followUps} />
      ) : !current ? (
        /* Pas encore de journée : on peut déjà inviter (les startups réserveront
           quand les journées existeront) ou placer un rendez-vous hors journée. */
        <div className="stack" style={{ gap: 12 }}>
          <div className="callout">
            <Icon name="calendar" size={15} />
            <div style={{ flex: 1 }}>
              No day yet. Set the days — date, hours, who receives — in the <strong>Sessions</strong> tab of the setup to
              place startups on a timetable{config.invite === 'slots' ? ' and give them slots to book' : ''}. Meanwhile, you
              can still plan a meeting at a time of its own with <strong>+ Meeting</strong>.
            </div>
            <button className="btn sm" onClick={() => onOpenSetup(block.id)}>Open the setup</button>
          </div>
          <section className="card card-pad stack" style={{ gap: 8 }}>
            <strong style={{ fontSize: 13.5 }}>Startups in this brick · {pool.length}</strong>
            {pool.length ? (
              <div className="rows">
                {pool.map(({ candidate }) => (
                  <div className="rowcard row" key={candidate.id} style={{ padding: '8px 11px', gap: 8 }}>
                    <span style={{ flex: 1, fontSize: 13 }}>{candidate.orgName}</span>
                    {stillToMeet(config, live, candidate).length === 0 && <span className="badge ok">Has a meeting</span>}
                    <button className="btn sm" onClick={() => setPlanningFor([candidate.id])}>
                      <Icon name="plus" size={12} /> Meeting
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <p className="faint" style={{ margin: 0, fontSize: 12.5 }}>
                No startup reaches this brick yet.
                {config.intake === 'upstream' && data.reach.from
                  ? ` It takes those who passed “${data.reach.from}”, and nobody has so far — or choose every startup of the track, in the Overview tab of the setup.`
                  : ''}
              </p>
            )}
          </section>
        </div>
      ) : (
        <>
          <div className="row wrap" style={{ fontSize: 12.5 }}>
            <span className="faint">
              {formatDate(current.heldOn)} · {current.windows.map((w) => `${w.startsAt}–${w.endsAt}`).join(' + ')} ·{' '}
              <span className="num">{current.minutesPerMeeting}</span> min each
              {current.location && ` · ${current.location}`}
            </span>
            <span className={onDay.length > capacity ? 'badge stop num' : 'badge num'}>
              {onDay.length}/{capacity}
            </span>
            <span className="badge">{INVITE_WORDS[config.invite].title}</span>
          </div>
          <DayLink key={current.id} day={current} onSaved={refresh} />

          <div className="day-split">
            <div className="day-stage">
              {/* Une colonne par interlocuteur du jour : c'est chez lui qu'on
                  pose la startup. */}
              <div className="day">
                {columns(current).map((personId) => (
                  <section className="day-col" key={personId}>
                    <header>
                      <span className="eyebrow">
                        {together
                          ? current.interlocutors.map(name).filter(Boolean).join(' & ') || 'Interlocutors'
                          : name(personId) || 'Interlocutor'}
                      </span>
                      <span className="num faint">
                        {live.filter((m) => m.dayId === current.id && (together || m.personId === personId)).length}/{daySlots(current).length}
                      </span>
                    </header>
                    <div className="day-slots">
                      {rowsOf(current, personId).map((slot) => {
                        /* Ensemble : un rendez-vous de la case, chez qui qu'il ait été posé. */
                        const m = onDay.find((x) => (together || x.personId === personId) && x.startTime === slot.startsAt);
                        const key = `${personId}:${slot.startsAt}`;
                        const state = m ? STATE_BADGE[meetingState(m)] : null;
                        return (
                          <div
                            key={slot.startsAt}
                            className={`slot-row${over === key ? ' over' : ''}${m ? '' : ' free'}`}
                            onDragOver={(e) => {
                              e.preventDefault();
                              setOver(key);
                            }}
                            onDragLeave={() => setOver((o) => (o === key ? null : o))}
                            onDrop={(e) => {
                              e.preventDefault();
                              void dropOn(current, personId, slot.startsAt);
                            }}
                          >
                            <span className="slot-time num" title={slot.added ? 'Set by hand — not one of the day’s slots' : undefined}>
                              {slot.startsAt}
                              {slot.added && <span className="slot-added">by hand</span>}
                            </span>
                            {m ? (
                              <div
                                className="seated"
                                draggable={!busy}
                                onDragStart={() => {
                                  drag.current = { kind: 'meeting', meeting: m };
                                }}
                              >
                                <span className="grip">
                                  <Icon name="drag" size={13} />
                                </span>
                                <button className="seated-main oto-seat" onClick={() => setOpenId(m.id)} title={[peopleLine(m), 'Open the meeting and its report'].filter(Boolean).join(' — ')}>
                                  <div className="seated-name">{m.orgName}</div>
                                  {startupPerson(m) && <div className="seated-person">{startupPerson(m)}</div>}
                                  <div className="seated-meta">
                                    {state && (
                                      <span className={state.tone} title={m.rsvpState === 'declined' && m.rsvpNote ? m.rsvpNote : undefined}>
                                        {state.label}
                                        {/* Un mot laissé en refusant : lu au survol, ou en ouvrant le rendez-vous. */}
                                        {m.rsvpState === 'declined' && m.rsvpNote ? ' 💬' : ''}
                                      </span>
                                    )}
                                    <DocProgress meeting={m} config={data.config} />
                                    <FollowUpTag mark={followUps.prep.summary?.marks[m.id]} prefix="Prep" />
                                    <FollowUpTag mark={followUps.report.summary?.marks[m.id]} prefix="Report" />
                                  </div>
                                </button>
                                <div className="seat-actions">
                                  <button
                                    className="btn ghost icon sm"
                                    disabled={busy}
                                    onClick={() => clearTime(m)}
                                    title="Free this time — the meeting goes back to No time yet"
                                    aria-label="Free this time"
                                  >
                                    <Icon name="x" size={13} />
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <button
                                className="slot-free"
                                disabled={busy || (!unplaced.length && !noTime.length)}
                                onClick={() => setPlacing({ day: current, personId, startTime: slot.startsAt })}
                                title="Put a startup here"
                              >
                                free
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </section>
                ))}
                {!current.interlocutors.length && (
                  <div className="empty">Nobody receives on this day — add interlocutors to it in the setup.</div>
                )}
              </div>
            </div>

            {/* ---- the rail ---- */}
            <aside
              className={`pool-rail day-rail${over === 'rail' ? ' over' : ''}`}
              onDragOver={(e) => {
                e.preventDefault();
                setOver('rail');
              }}
              onDragLeave={() => setOver((o) => (o === 'rail' ? null : o))}
              onDrop={(e) => {
                e.preventDefault();
                const payload = drag.current;
                drag.current = null;
                setOver(null);
                if (payload?.kind === 'meeting') void clearTime(payload.meeting);
              }}
            >
              {noTime.length > 0 && (
                <>
                  <div className="rail-head">
                    <span className="eyebrow">No time yet</span>
                    <span className="num faint">{noTime.length}</span>
                  </div>
                  {noTime.map((m) => {
                    /* Sortie du vivier (retirée, statut changé) : son rendez-vous reste, et se montre. */
                    const c =
                      pool.find((p) => p.candidate.id === m.candidateId)?.candidate ??
                      ({ id: m.candidateId, orgName: m.orgName, contactName: m.contactName } as Candidate);
                    return chip(c, meetingWith(m) ? <span className="badge">{meetingWith(m)}</span> : null, m);
                  })}
                  <div className="public-sep" style={{ margin: '12px 0 6px' }} />
                </>
              )}

              {offGrid.length > 0 && (
                <>
                  <div className="rail-head">
                    <span className="eyebrow" style={{ color: 'var(--warn)' }}>Off the grid</span>
                    <span className="num faint">{offGrid.length}</span>
                  </div>
                  <p className="faint" style={{ margin: '0 0 6px', fontSize: 12 }}>
                    Dated, but in no day: their day was deleted, or their interlocutor no longer receives on it. Drag onto a slot, or open to fix.
                  </p>
                  {offGrid.map((m) => (
                    <div
                      className="pool-chip"
                      key={m.id}
                      draggable={!busy}
                      onDragStart={() => {
                        drag.current = { kind: 'meeting', meeting: m };
                      }}
                    >
                      <span className="grip">
                        <Icon name="drag" size={12} />
                      </span>
                      <button className="chip-name linkish" style={{ textAlign: 'left' }} onClick={() => setOpenId(m.id)} title={peopleLine(m)}>
                        {m.orgName}
                        <span className="chip-person">{when(m)}{m.dayId ? '' : ' · no day'}</span>
                      </button>
                    </div>
                  ))}
                  <div className="public-sep" style={{ margin: '12px 0 6px' }} />
                </>
              )}

              {booking.length > 0 && (
                <>
                  <div className="rail-head">
                    <span className="eyebrow">Invited to book</span>
                    <span className="num faint">{booking.length}</span>
                  </div>
                  {booking.map((m) => (
                    /* Invitée sans avoir réservé : l'équipe peut quand même la poser sur une case. */
                    <div
                      className="pool-chip"
                      key={m.id}
                      draggable={!busy}
                      onDragStart={() => {
                        drag.current = { kind: 'meeting', meeting: m };
                      }}
                      title="Drag onto a free time to place it yourself"
                    >
                      <span className="grip">
                        <Icon name="drag" size={12} />
                      </span>
                      <span className="chip-name" title={peopleLine(m)}>
                        {m.orgName}
                        {startupPerson(m) && <span className="chip-person">{startupPerson(m)}</span>}
                      </span>
                      {/* Ensemble, chacun voit tous ceux du jour : le dire sur une carte seulement serait faux. */}
                      {!together && meetingWith(m) && <span className="badge">{meetingWith(m)}</span>}
                      <button
                        className="chip-x"
                        title="Copy their link to book"
                        aria-label={`Copy ${m.orgName}’s link`}
                        onClick={() => {
                          navigator.clipboard?.writeText(`${window.location.origin}/meet/${m.token}`);
                          toast('Link copied.');
                        }}
                      >
                        <Icon name="link" size={11} />
                      </button>
                    </div>
                  ))}
                  <div className="public-sep" style={{ margin: '12px 0 6px' }} />
                </>
              )}

              <div className="rail-head">
                <span className="eyebrow">No meeting yet</span>
                <span className="num faint">{unplaced.length}</span>
              </div>
              {unplaced.length ? (
                unplaced.map(({ candidate }) => {
                  const mine = mentorsOf(config, candidate);
                  return chip(
                    candidate,
                    mine.length ? (
                      <span className="badge" title="Their mentors">{mine.map(name).join(', ')}</span>
                    ) : null,
                  );
                })
              ) : pool.length ? (
                <p className="faint" style={{ margin: 0, fontSize: 12 }}>Every startup has a meeting.</p>
              ) : (
                /* Personne ici : dire pourquoi, plutôt que « tout le monde a un rendez-vous ». */
                <div className="stack" style={{ gap: 6 }}>
                  <p className="faint" style={{ margin: 0, fontSize: 12 }}>
                    No startup reaches this brick yet.
                    {config.intake === 'upstream' && data.reach.from
                      ? ` It takes those who passed “${data.reach.from}”, and nobody has so far.`
                      : ''}
                  </p>
                  <button className="btn sm" onClick={() => onOpenSetup(block.id)}>
                    <Icon name="settings" size={12} /> Which startups
                  </button>
                </div>
              )}
            </aside>
          </div>
        </>
      )}

      {placing && (
        <Modal
          title={`Who meets ${name(placing.personId)} at ${placing.startTime}?`}
          subtitle={`${placing.day.name || 'Day'} · ${formatDate(placing.day.heldOn)}`}
          onClose={() => setPlacing(null)}
        >
          {/* Les mêmes listes que le rail, dans le même ordre — la voie qui
              marche au clavier, et sur un écran trop étroit pour les deux. */}
          <div className="rows">
            {noTime.map((m) => (
              <button
                className="pick"
                key={m.id}
                onClick={async () => {
                  drag.current = { kind: 'meeting', meeting: m };
                  await dropOn(placing.day, placing.personId, placing.startTime);
                  setPlacing(null);
                }}
              >
                <Icon name="plus" size={14} />
                <div>
                  <strong>{m.orgName}</strong>
                  <span>A meeting with no time yet</span>
                </div>
              </button>
            ))}
            {unplaced.map(({ candidate }) => (
              <button
                className="pick"
                key={candidate.id}
                onClick={async () => {
                  drag.current = { kind: 'startup', candidate };
                  await dropOn(placing.day, placing.personId, placing.startTime);
                  setPlacing(null);
                }}
              >
                <Icon name="plus" size={14} />
                <div>
                  <strong>{candidate.orgName}</strong>
                  <span>
                    {mentorsOf(config, candidate).includes(placing.personId) ? 'Their mentor' : candidate.contactName}
                  </span>
                </div>
              </button>
            ))}
          </div>
        </Modal>
      )}

      {inviting && (
        <InviteModal
          data={data}
          onClose={() => setInviting(false)}
          onDone={() => {
            setInviting(false);
            void refresh();
          }}
        />
      )}

      {(planning || planningFor) && (
        <PlanModal
          data={data}
          preselected={planningFor ?? []}
          onClose={() => {
            setPlanning(false);
            setPlanningFor(null);
          }}
          onDone={() => {
            setPlanning(false);
            setPlanningFor(null);
            void refresh();
          }}
        />
      )}

      {opened && (
        <MeetingDrawer
          key={opened.id}
          meeting={opened}
          data={data}
          onClose={() => setOpenId(null)}
          onChanged={refresh}
        />
      )}
    </>
  );
}

/**
 * Un suivi régulier, startup par startup : ses séries — avec qui, quel jour,
 * à quelle heure, où elle en est, la prochaine séance — et ce qui attend
 * encore une réponse. Pas de grille : il n'y a pas de journée, il y a un rythme.
 */
/**
 * Le lien vidéo de la journée — Google Meet, Teams ou autre. Un seul pour
 * toute la journée, ou un par créneau quand chaque séance a le sien. Il va aux
 * rendez-vous de la journée, sauf à celui qui a reçu le sien dans son tiroir,
 * et dans les lettres.
 */
function DayLink({ day, onSaved }: { day: OneToOneDay; onSaved: () => Promise<void> }) {
  const slots = daySlots(day);
  const hasSlotLinks = Object.keys(day.slotLinks ?? {}).length > 0;
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<'day' | 'slot'>(hasSlotLinks ? 'slot' : 'day');
  const [dayLink, setDayLink] = useState(day.meetingLink ?? '');
  const [slotLinks, setSlotLinks] = useState<Record<string, string>>(day.slotLinks ?? {});
  const [saving, setSaving] = useState(false);
  const toast = useToast();

  const save = async () => {
    setSaving(true);
    try {
      await api.patch(`/api/one-to-one-days/${day.id}`, {
        meetingLink: mode === 'day' ? dayLink.trim() : '',
        slotLinks: mode === 'slot' ? slotLinks : {},
      });
      await onSaved();
      setOpen(false);
      toast('Video links saved — given to the meetings of the day.');
    } catch (err) {
      toast((err as Error).message, true);
    } finally {
      setSaving(false);
    }
  };

  if (!open) {
    const perSlot = slots.filter((s) => day.slotLinks?.[s.startsAt]).length;
    return (
      <div className="row wrap" style={{ gap: 6, fontSize: 12.5 }}>
        <Icon name="link" size={13} />
        {hasSlotLinks ? (
          <span>
            A link per slot <span className="faint">· {perSlot} of {slots.length} set</span>
          </span>
        ) : day.meetingLink ? (
          <a href={day.meetingLink} target="_blank" rel="noreferrer" style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
            {day.meetingLink}
          </a>
        ) : (
          <span className="faint">No video link for this day</span>
        )}
        <button className="linkish" onClick={() => setOpen(true)}>
          {hasSlotLinks || day.meetingLink ? 'Change' : 'Add a video link'}
        </button>
      </div>
    );
  }
  return (
    <div className="card card-pad stack" style={{ gap: 10 }}>
      <div className="seg" role="group" aria-label="Video link">
        <button className={mode === 'day' ? 'on' : ''} onClick={() => setMode('day')}>One link for the day</button>
        <button className={mode === 'slot' ? 'on' : ''} onClick={() => setMode('slot')}>A link per slot</button>
      </div>
      {mode === 'day' ? (
        <input
          className="input"
          autoFocus
          value={dayLink}
          placeholder="https://meet.google.com/… or a Teams link"
          onChange={(e) => setDayLink(e.target.value)}
        />
      ) : (
        <div className="stack" style={{ gap: 6 }}>
          {slots.map((s) => (
            <label key={s.startsAt} className="row" style={{ gap: 8 }}>
              <span className="num" style={{ width: 92, fontSize: 12.5 }}>{s.startsAt}–{s.endsAt}</span>
              <input
                className="input"
                style={{ flex: 1, minWidth: 0 }}
                value={slotLinks[s.startsAt] ?? ''}
                placeholder="https://meet.google.com/…"
                onChange={(e) => setSlotLinks((l) => ({ ...l, [s.startsAt]: e.target.value }))}
              />
            </label>
          ))}
          <span className="faint" style={{ fontSize: 12 }}>A slot left empty has no link.</span>
        </div>
      )}
      <div className="row" style={{ gap: 6 }}>
        <button className="btn primary sm" disabled={saving} onClick={save}>{saving ? 'Saving…' : 'Save'}</button>
        <button
          className="btn ghost sm"
          disabled={saving}
          onClick={() => {
            setDayLink(day.meetingLink ?? '');
            setSlotLinks(day.slotLinks ?? {});
            setOpen(false);
          }}
        >
          Cancel
        </button>
      </div>
    </div>
  );
}


/** Une lettre telle qu'elle partira, et ses liens vérifiés un par un. */
interface Letter {
  to: string;
  subject: string;
  body: string;
  checks: { url: string; what: string; ok: boolean; note: string }[];
}

/**
 * La lettre, puis ses liens : chacun suivi comme la startup le suivra, dit bon
 * ou non avec la raison, et ouvrable d'un clic — la préparation s'ouvre pour
 * CEED telle que la startup la verra, en lecture seule.
 */
function LetterPreview({ letter }: { letter: Letter }) {
  const bad = letter.checks.filter((c) => !c.ok).length;
  return (
    <div className="stack" style={{ gap: 10 }}>
      <div className="card card-pad stack" style={{ gap: 6 }}>
        <span className="faint" style={{ fontSize: 12 }}>To {letter.to}</span>
        <strong>{letter.subject}</strong>
        <div style={{ whiteSpace: 'pre-wrap', fontSize: 13.5 }}>{letter.body}</div>
      </div>
      <div className="stack" style={{ gap: 6 }}>
        <div className="row" style={{ gap: 6 }}>
          <span className="eyebrow" style={{ flex: 1 }}>Links</span>
          {letter.checks.length > 0 && (
            <span className={bad ? 'badge warn' : 'badge ok'}>{bad ? `${bad} to fix` : 'All good'}</span>
          )}
        </div>
        {!letter.checks.length && <span className="faint" style={{ fontSize: 12.5 }}>No link in this letter.</span>}
        {letter.checks.map((c, i) => (
          <div key={i} className="row" style={{ gap: 8, alignItems: 'flex-start', fontSize: 12.5 }}>
            <Icon name={c.ok ? 'check' : 'alert'} size={14} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <strong>{c.what}</strong> <span className={c.ok ? 'faint' : 'warnline'}>— {c.note}</span>
              {c.url && <div className="faint" style={{ fontFamily: 'var(--mono)', fontSize: 11, overflowWrap: 'anywhere' }}>{c.url}</div>}
            </div>
            {c.url && (
              <a className="btn ghost sm" href={c.url} target="_blank" rel="noreferrer">
                Open <Icon name="arrowRight" size={11} />
              </a>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * Inviter des startups à réserver — ou réinviter celles qui l'ont déjà été.
 *
 * On choisit, puis on lit la lettre telle qu'elle partira, on peut se
 * l'envoyer en test, et on invite. Une startup déjà invitée n'a pas de second
 * rendez-vous : sa lettre lui est simplement renvoyée.
 */
function InviteModal({ data, onClose, onDone }: { data: View; onClose: () => void; onDone: () => void }) {
  const live = data.meetings.filter((m) => m.status !== 'cancelled');
  const together = pairingOf(data.config) === 'together';
  const stateOf = (c: Candidate): 'todo' | 'invited' | 'booked' => {
    const mine = live.filter((m) => m.candidateId === c.id);
    if (mine.some((m) => m.invite === 'slots' && !m.heldOn)) return 'invited';
    return stillToMeet(data.config, live, c).length > 0 ? 'todo' : 'booked';
  };
  const [picked, setPicked] = useState<string[]>(data.pool.filter((p) => stateOf(p.candidate) === 'todo').map((p) => p.candidate.id));
  const [who, setWho] = useState<string>(together ? 'anyone' : 'mentors');
  const [tell, setTell] = useState(true);
  const [step, setStep] = useState<'pick' | 'preview'>('pick');
  const [previewOf, setPreviewOf] = useState<string>('');
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const cells = data.days
    .filter((d) => (d.heldOn ?? '') >= todayIso())
    .reduce((n, d) => n + daySlots(d).length * (together ? Math.min(1, d.interlocutors.length) : d.interlocutors.length), 0);
  const shownId = previewOf || picked[0] || '';
  const preview = useAsync(
    () =>
      step === 'preview' && shownId
        ? api.post<Letter>(`/api/blocks/${data.block.id}/one-to-one/invite-preview`, { candidateId: shownId })
        : Promise.resolve(null),
    `invite-preview:${step}:${shownId}`,
  );

  /** Chez qui : la personne choisie, sinon ses mentors quand elle en a, sinon n'importe qui. */
  const personFor = (c: Candidate): string | null => {
    if (who === 'anyone') return null;
    if (who === 'mentors') return stillToMeet(data.config, live, c)[0] ?? null;
    return who;
  };

  const send = async () => {
    setBusy(true);
    try {
      /* Regroupées par interlocuteur : une demande par groupe. */
      const groups = new Map<string | null, string[]>();
      for (const { candidate } of data.pool.filter((p) => picked.includes(p.candidate.id))) {
        const key = personFor(candidate);
        groups.set(key, [...(groups.get(key) ?? []), candidate.id]);
      }
      let invited = 0;
      let resent = 0;
      for (const [personId, candidateIds] of groups) {
        const r = await api.post<{ invited: number; resent: number }>(`/api/blocks/${data.block.id}/one-to-one/invite`, { candidateIds, personId, tell });
        invited += r.invited;
        resent += r.resent;
      }
      toast(
        [invited ? `${invited} invited to book` : '', resent ? `${resent} sent their link again` : ''].filter(Boolean).join(' · ') ||
          'Nothing sent.',
      );
      onDone();
    } catch (err) {
      toast((err as Error).message, true);
    } finally {
      setBusy(false);
    }
  };

  const test = async () => {
    setBusy(true);
    try {
      const { to } = await api.post<{ to: string }>(`/api/blocks/${data.block.id}/one-to-one/invite-test`, { candidateId: shownId });
      toast(`Test sent to ${to}.`);
    } catch (err) {
      toast((err as Error).message, true);
    } finally {
      setBusy(false);
    }
  };

  const STATE_WORD = { todo: 'No meeting yet', invited: 'Invited — not booked yet', booked: 'Has a meeting' } as const;

  return (
    <Modal
      guard={false}
      title="Invite to book"
      subtitle="Each startup gets its own link to the free slots of the days."
      onClose={onClose}
      footer={
        step === 'pick' ? (
          <>
            <button className="btn ghost" onClick={onClose}>Cancel</button>
            <button className="btn primary" disabled={!picked.length} onClick={() => setStep('preview')}>
              Preview the letter <Icon name="chevronRight" size={13} />
            </button>
          </>
        ) : (
          <>
            <button className="btn ghost" disabled={busy} onClick={() => setStep('pick')}>
              <Icon name="chevronLeft" size={13} /> Back
            </button>
            <div className="spacer" />
            <button className="btn" disabled={busy || !shownId} onClick={test}>
              <Icon name="send" size={13} /> Send me a test
            </button>
            <button className="btn primary" disabled={busy || !picked.length} onClick={send}>
              {busy ? 'Inviting…' : `Invite ${picked.length}`}
            </button>
          </>
        )
      }
    >
      {step === 'pick' ? (
        <>
          {!cells && (
            <div className="callout warn">
              <Icon name="alert" size={15} /> No day coming up — add one in the setup, or they will find nothing to book.
            </div>
          )}
          {together ? (
            <p className="faint" style={{ margin: 0, fontSize: 12.5 }}>
              They book a time when all the interlocutors are free, and meet them together.
            </p>
          ) : (
            <div className="field">
              <label>Who they book with</label>
              <select className="input" value={who} onChange={(e) => setWho(e.target.value)}>
                <option value="mentors">Their mentor — anyone when they have none</option>
                <option value="anyone">Anyone receiving on the days</option>
                {data.interlocutors.map((p) => (
                  <option key={p.id} value={p.id}>Only {p.name}</option>
                ))}
              </select>
            </div>
          )}
          <div className="field">
            <div className="row">
              <label style={{ flex: 1 }}>Startups</label>
              <button className="linkish" onClick={() => setPicked(picked.length ? [] : data.pool.map((p) => p.candidate.id))}>
                {picked.length ? 'None' : 'All'}
              </button>
            </div>
            <div className="rows oto-pick">
              {data.pool.map(({ candidate }) => {
                const state = stateOf(candidate);
                return (
                  <label className="check rowcard" style={{ padding: '7px 10px' }} key={candidate.id}>
                    <input
                      type="checkbox"
                      checked={picked.includes(candidate.id)}
                      onChange={() =>
                        setPicked((p) => (p.includes(candidate.id) ? p.filter((x) => x !== candidate.id) : [...p, candidate.id]))
                      }
                    />
                    <span style={{ flex: 1, fontSize: 13 }}>{candidate.orgName}</span>
                    <span className={state === 'invited' ? 'badge warn' : state === 'booked' ? 'badge ok' : 'badge'}>{STATE_WORD[state]}</span>
                  </label>
                );
              })}
            </div>
            <span className="faint" style={{ fontSize: 12 }}>
              A startup already invited is sent its link again — it gets no second meeting.
            </span>
          </div>
          <label className="check">
            <input type="checkbox" checked={tell} onChange={(e) => setTell(e.target.checked)} />
            <span>Write to them now, with their link — the letter is in the setup’s Messages tab</span>
          </label>
          <p className="faint" style={{ margin: 0, fontSize: 12 }}>{cells} slots free across the days coming up.</p>
        </>
      ) : (
        <div className="stack" style={{ gap: 10 }}>
          <div className="row wrap" style={{ gap: 8 }}>
            <label className="faint" style={{ fontSize: 12.5 }}>As it reaches</label>
            <select className="input" style={{ width: 'auto' }} value={shownId} onChange={(e) => setPreviewOf(e.target.value)}>
              {data.pool
                .filter((p) => picked.includes(p.candidate.id))
                .map(({ candidate }) => (
                  <option key={candidate.id} value={candidate.id}>{candidate.orgName}</option>
                ))}
            </select>
          </div>
          {preview.error && <div className="callout warn"><Icon name="alert" size={15} /> {preview.error}</div>}
          {preview.data && <LetterPreview letter={preview.data} />}
          {!tell && (
            <p className="faint" style={{ margin: 0, fontSize: 12.5 }}>
              “Write to them now” is off: they are invited without a letter — send their link yourself.
            </p>
          )}
        </div>
      )}
    </Modal>
  );
}

/** Planifier : une ou plusieurs startups, un interlocuteur, une façon de fixer l'heure. */
function PlanModal({
  data,
  preselected,
  onClose,
  onDone,
}: {
  data: View;
  preselected: string[];
  onClose: () => void;
  onDone: () => void;
}) {
  const first = data.pool.find((p) => p.candidate.id === preselected[0])?.candidate;
  /* Son mentor d'abord, quand la startup en a un parmi les interlocuteurs. */
  const mentor = first?.mentorId && data.config.interlocutors.includes(first.mentorId) ? first.mentorId : '';
  const [picked, setPicked] = useState<string[]>(preselected);
  const [personId, setPersonId] = useState(mentor || data.interlocutors[0]?.id || '');
  /* Ensemble : ceux qui reçoivent cette fois — tous, sauf à décocher un absent. */
  const together = pairingOf(data.config) === 'together';
  const [withIds, setWithIds] = useState<string[]>(data.interlocutors.map((p) => p.id));
  /* Le mode est celui de la brique (onglet Invitations). Dans une brique où les
     startups choisissent leur heure, un rendez-vous placé à la main leur est
     proposé à confirmer. */
  const invite: 'confirm' | 'none' = data.config.invite === 'none' ? 'none' : 'confirm';
  const [heldOn, setHeldOn] = useState('');
  const [startTime, setStartTime] = useState('');
  const [tell, setTell] = useState(true);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const toast = useToast();

  const books = false;
  /* Laisser réserver : autant de startups qu'on veut, chacune prendra son
     créneau. Une heure donnée : une startup, et une série possible. */
  const ready = picked.length > 0 && (together ? withIds.length > 0 : personId) && (books || (heldOn && startTime && picked.length === 1));

  const toggle = (id: string) =>
    setPicked((p) => (books ? (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]) : [id]));

  const save = async () => {
    setSaving(true);
    setErrors({});
    try {
      const made = await api.post<unknown[]>(`/api/blocks/${data.block.id}/meetings`, {
        candidateIds: picked,
        personId: together ? withIds[0] : personId,
        ...(together ? { withIds } : {}),
        invite,
        heldOn: books ? null : heldOn,
        startTime: books ? null : startTime,
        tell,
      });
      toast(
        books
          ? `${made.length} invited to book.`
          : invite === 'confirm'
            ? 'Proposed — waiting for their answer.'
            : 'In the diary.',
      );
      onDone();
    } catch (err) {
      if (err instanceof ApiError && err.fields) setErrors(err.fields);
      toast((err as Error).message, true);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      title="A meeting outside the days"
      subtitle="At a time of its own, outside the days."
      onClose={onClose}
      footer={
        <>
          <button className="btn ghost" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={saving || !ready} onClick={save}>
            {saving ? 'Planning…' : books ? 'Invite them to book' : invite === 'confirm' ? 'Propose it' : 'Fix it'}
          </button>
        </>
      }
    >
      <p className="faint" style={{ margin: 0, fontSize: 12.5 }}>
        {data.config.invite === 'none'
          ? 'No invitation in this brick: the startup is told, nothing to answer.'
          : data.config.invite === 'confirm'
            ? 'The startup is asked to confirm the time, as set in the Invitations tab.'
            : 'In this brick the startups pick their own time; a meeting placed by hand is proposed to them to confirm.'}
      </p>

      <div className="field">
        <label>{books ? 'Startups' : 'Startup'}</label>
        {books ? (
          <div className="rows oto-pick">
            {data.pool.map(({ candidate }) => (
              <label className="check rowcard" style={{ padding: '7px 10px' }} key={candidate.id}>
                <input type="checkbox" checked={picked.includes(candidate.id)} onChange={() => toggle(candidate.id)} />
                <span style={{ fontSize: 13 }}>{candidate.orgName}</span>
              </label>
            ))}
          </div>
        ) : (
          <select
            className="input"
            value={picked[0] ?? ''}
            onChange={(e) => {
              setPicked(e.target.value ? [e.target.value] : []);
              const c = data.pool.find((p) => p.candidate.id === e.target.value)?.candidate;
              if (c?.mentorId && data.config.interlocutors.includes(c.mentorId)) setPersonId(c.mentorId);
            }}
          >
            <option value="">Pick a startup…</option>
            {data.pool.map(({ candidate }) => (
              <option key={candidate.id} value={candidate.id}>{candidate.orgName}</option>
            ))}
          </select>
        )}
      </div>

      {together ? (
        <div className="field">
          <label>Meets, together</label>
          <div className="rows">
            {data.interlocutors.map((p) => (
              <label className="check" key={p.id}>
                <input
                  type="checkbox"
                  checked={withIds.includes(p.id)}
                  onChange={() => setWithIds((w) => (w.includes(p.id) ? w.filter((x) => x !== p.id) : [...w, p.id]))}
                />
                <span>{p.name}</span>
              </label>
            ))}
          </div>
          {errors.personId && <div className="err">{errors.personId}</div>}
        </div>
      ) : (
      <div className="field">
        <label>Meets</label>
        <select className="input" value={personId} onChange={(e) => setPersonId(e.target.value)}>
          {data.interlocutors.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
              {first?.mentorId === p.id ? ' — their mentor' : ''}
            </option>
          ))}
        </select>
        {errors.personId && <div className="err">{errors.personId}</div>}
      </div>
      )}

      {!books && (
        <>
          <div className="grid-2">
            <div className="field">
              <label>Day</label>
              <input className="input" type="date" value={heldOn} onChange={(e) => setHeldOn(e.target.value)} />
              {errors.heldOn && <div className="err">{errors.heldOn}</div>}
            </div>
            <div className="field">
              <label>Time</label>
              <input className="input" type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} />
              {errors.startTime && <div className="err">{errors.startTime}</div>}
            </div>
          </div>

        </>
      )}

      <label className="check">
        <input type="checkbox" checked={tell} onChange={(e) => setTell(e.target.checked)} />
        <span>
          Tell them by email — the startup{books ? ', with its link to book' : invite === 'confirm' ? ', with its link to confirm' : ''}, and
          the interlocutor
        </span>
      </label>
      <p className="faint" style={{ margin: 0, fontSize: 12 }}>
        {data.config.durationMinutes} minutes{data.config.location ? ` · ${data.config.location}` : ''} — set in the brick, and
        changeable on the meeting.
      </p>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* One meeting                                                         */
/* ------------------------------------------------------------------ */

function MeetingDrawer({
  meeting,
  data,
  onClose,
  onChanged,
}: {
  meeting: OneToOneMeeting;
  data: View;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [heldOn, setHeldOn] = useState(meeting.heldOn ?? '');
  const [startTime, setStartTime] = useState(meeting.startTime ?? '');
  const [personId, setPersonId] = useState(meeting.personId ?? '');
  /* Où, et le lien de la visio : propres à chaque rendez-vous, pré-remplis par
     sa journée ou la brique. */
  const [place, setPlace] = useState(meeting.location ?? '');
  const [videoLink, setVideoLink] = useState(meeting.meetingLink ?? '');
  /* Un compte rendu encore vide part de ce que la startup a préparé. */
  const [answers, setAnswers] = useState<Record<string, unknown>>(() =>
    Object.keys(meeting.report).length
      ? meeting.report
      : Object.fromEntries(
          reportForm(data.config).fields.filter((f) => (meeting.prep ?? {})[f.id] !== undefined).map((f) => [f.id, meeting.prep[f.id]]),
        ),
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState(false);
  const toast = useToast();
  const pages = formPages(reportForm(data.config));
  const state = STATE_BADGE[meetingState(meeting)];
  const link = `${window.location.origin}/meet/${meeting.token}`;

  const change = async (patch: Record<string, unknown>, said: string) => {
    setBusy(true);
    try {
      await api.patch(`/api/meetings/${meeting.id}`, patch);
      toast(said);
      onChanged();
    } catch (err) {
      toast((err as Error).message, true);
    } finally {
      setBusy(false);
    }
  };

  const report = async (submit: boolean) => {
    setBusy(true);
    setErrors({});
    try {
      await api.put(`/api/meetings/${meeting.id}/report`, { answers, submit });
      toast(submit ? 'Report sent.' : 'Draft saved.');
      onChanged();
    } catch (err) {
      if (err instanceof ApiError && err.fields) setErrors(err.fields);
      toast((err as Error).message, true);
    } finally {
      setBusy(false);
    }
  };

  const moved =
    heldOn !== (meeting.heldOn ?? '') || startTime !== (meeting.startTime ?? '') || personId !== (meeting.personId ?? '');

  const [writing, setWriting] = useState(false);
  const tell = async (who: { startup?: boolean; person?: boolean }) => {
    setBusy(true);
    try {
      const sent = await api.post<{ startup: boolean; person: boolean }>(`/api/meetings/${meeting.id}/tell`, who);
      toast(
        sent.startup || sent.person
          ? 'Written to.'
          : 'Nobody could be written to — no email address on file.',
        !(sent.startup || sent.person),
      );
      onChanged();
    } catch (err) {
      toast((err as Error).message, true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Drawer
        onSave={false}
        wide
        title={meeting.orgName}
        subtitle={`${meetingWith(meeting) || 'Interlocutor not chosen yet'} · ${when(meeting)}`}
        onClose={onClose}
        footer={
          <>
            <button className="btn danger sm" onClick={() => setRemoving(true)}>
              <Icon name="trash" size={13} /> Delete
            </button>
            <div className="spacer" />
            <button className="btn ghost" onClick={onClose}>Close</button>
          </>
        }
      >
        <div className="row wrap" style={{ gap: 6 }}>
          <span className={state.tone}>{state.label}</span>
          <span className="badge">{INVITE_WORDS[meeting.invite].title}</span>
          {meeting.reportSubmittedAt && (
            <span className="faint" style={{ fontSize: 12 }}>
              Report by {meeting.reportByName} · {formatDate(meeting.reportSubmittedAt)}
            </span>
          )}
        </div>

        {/* Les personnes de la startup : à qui l'invitation est partie, qui y a répondu. */}
        <dl className="oto-people">
          <div>
            <dt>Invitation</dt>
            <dd>
              {meeting.invitedName ? (
                <>
                  {meeting.invitedName}
                  {meeting.invitedEmail && <span className="faint"> · {meeting.invitedEmail}</span>}
                  {meeting.toldStartupAt && <span className="faint"> · {formatDate(meeting.toldStartupAt)}</span>}
                </>
              ) : (
                <span className="faint">Not sent yet{meeting.contactName ? ` — it goes to ${meeting.contactName}` : ''}</span>
              )}
            </dd>
          </div>
          {meeting.invite !== 'none' && (
            <div>
              <dt>{meeting.rsvpState === 'declined' ? 'Declined by' : meeting.invite === 'slots' ? 'Booked by' : 'Accepted by'}</dt>
              <dd>
                {meeting.answeredByName ? (
                  <>
                    {meeting.answeredByName}
                    {meeting.respondedAt && <span className="faint"> · {formatDate(meeting.respondedAt)}</span>}
                  </>
                ) : meeting.rsvpState !== 'pending' && meeting.respondedAt ? (
                  <span className="faint">Answered {formatDate(meeting.respondedAt)} — before names were kept</span>
                ) : (
                  <span className="faint">No answer yet</span>
                )}
              </dd>
            </div>
          )}
        </dl>

        {/* La réponse de la startup, et le lien pour la donner — en attendant
            que la lettre l'emporte. */}
        {meeting.invite === 'slots' && meeting.status === 'planned' && (
          <div className="callout">
            <Icon name="link" size={15} />
            <div style={{ flex: 1 }}>
              {meeting.heldOn
                ? 'The startup booked this time.'
                : meeting.rsvpState === 'declined'
                  ? 'The startup says none of the times work — open more, or place them by hand. Their link:'
                  : 'Waiting for the startup to book a time. Their link:'}
              {!meeting.heldOn && meeting.rsvpState === 'declined' && meeting.rsvpNote && (
                <div style={{ marginTop: 4, fontStyle: 'italic' }}>“{meeting.rsvpNote}”</div>
              )}
              {!meeting.heldOn && (
                <div className="row" style={{ gap: 6, marginTop: 6 }}>
                  <code className="public-link">{link}</code>
                  <button
                    className="btn sm"
                    onClick={() => {
                      navigator.clipboard?.writeText(link);
                      toast('Link copied.');
                    }}
                  >
                    <Icon name="copy" size={13} /> Copy
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
        {meeting.invite === 'confirm' && meeting.status === 'planned' && (
          <div className="callout">
            <Icon name="link" size={15} />
            <div style={{ flex: 1 }}>
              {meeting.rsvpState === 'pending'
                ? 'Waiting for the startup to confirm. Send them this link:'
                : meeting.rsvpState === 'confirmed'
                  ? 'The startup confirmed.'
                  : 'The startup declined — propose another time.'}
              {meeting.rsvpState === 'declined' && meeting.rsvpNote && (
                <div style={{ marginTop: 4, fontStyle: 'italic' }}>“{meeting.rsvpNote}”</div>
              )}
              {meeting.rsvpState === 'pending' && (
                <div className="row" style={{ gap: 6, marginTop: 6 }}>
                  <code className="public-link">{link}</code>
                  <button
                    className="btn sm"
                    onClick={() => {
                      navigator.clipboard?.writeText(link);
                      toast('Link copied.');
                    }}
                  >
                    <Icon name="copy" size={13} /> Copy
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        <div className="grid-3">
          <div className="field">
            <label>Day</label>
            <input className="input" type="date" value={heldOn} onChange={(e) => setHeldOn(e.target.value)} />
          </div>
          <div className="field">
            <label>Time</label>
            <input className="input" type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} />
          </div>
          {pairingOf(data.config) === 'together' ? (
            <div className="field">
              <label>Meets</label>
              <div style={{ fontSize: 13, paddingTop: 7 }}>{meetingWith(meeting) || data.interlocutors.map((p) => p.name).join(' & ')}</div>
            </div>
          ) : (
          <div className="field">
            <label>Meets</label>
            <select className="input" value={personId} onChange={(e) => setPersonId(e.target.value)}>
              {!personId && <option value="">Not chosen yet</option>}
              {data.interlocutors.map((p) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </select>
          </div>
          )}
        </div>
        <div className="grid-2">
          <div className="field">
            <label>Where</label>
            <input className="input" value={place} placeholder="CEED, Casablanca" onChange={(e) => setPlace(e.target.value)} />
          </div>
          <div className="field">
            <label>Video link</label>
            <input
              className="input"
              value={videoLink}
              placeholder="https://meet.google.com/…"
              onChange={(e) => setVideoLink(e.target.value)}
            />
          </div>
        </div>
        {(place !== (meeting.location ?? '') || videoLink !== (meeting.meetingLink ?? '')) && (
          <div className="row">
            <span className="faint" style={{ flex: 1, fontSize: 12 }}>Said in the letters and in both diaries.</span>
            <button
              className="btn primary sm"
              disabled={busy}
              onClick={() => change({ location: place, meetingLink: videoLink.trim() }, 'Place saved.')}
            >
              Save the place
            </button>
          </div>
        )}
        <div className="row wrap" style={{ gap: 6 }}>
          {moved && (
            <button
              className="btn primary sm"
              disabled={busy}
              onClick={() =>
                change(
                  { heldOn: heldOn || null, startTime: startTime || null, ...(personId ? { personId } : {}), manual: true },
                  meeting.invite === 'confirm' ? 'Moved — they are asked again.' : 'Moved.',
                )
              }
            >
              Save the change
            </button>
          )}
          <div className="spacer" />
          {meeting.status !== 'held' && (
            <button className="btn sm" disabled={busy} onClick={() => change({ status: 'held' }, 'Marked as held.')}>
              <Icon name="check" size={12} /> {MEETING_STATUS_LABEL.held}
            </button>
          )}
          {meeting.status !== 'no_show' && (
            <button className="btn sm" disabled={busy} onClick={() => change({ status: 'no_show' }, 'Marked as a no-show.')}>
              {MEETING_STATUS_LABEL.no_show}
            </button>
          )}
          {meeting.status !== 'cancelled' && meeting.seriesId && (
            <button
              className="btn sm"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await api.patch(`/api/meetings/${meeting.id}?scope=following`, { status: 'cancelled' });
                  toast('This session and the following ones are cancelled.');
                  onChanged();
                } catch (err) {
                  toast((err as Error).message, true);
                } finally {
                  setBusy(false);
                }
              }}
            >
              Cancel this and the following
            </button>
          )}
          {meeting.status !== 'cancelled' ? (
            <button className="btn sm" disabled={busy} onClick={() => change({ status: 'cancelled' }, 'Cancelled.')}>
              Cancel
            </button>
          ) : (
            <button className="btn sm" disabled={busy} onClick={() => change({ status: 'planned' }, 'Back in the diary.')}>
              Restore
            </button>
          )}
        </div>

        {writing && (
          <WriteModal
            meetingId={meeting.id}
            orgName={meeting.orgName}
            onClose={() => setWriting(false)}
            onSend={async () => {
              await tell({ startup: true });
              setWriting(false);
            }}
          />
        )}
        {/* Qui a été prévenu, et quand : une lettre partie avant un changement
            d'heure dit l'ancienne heure. */}
        <div className="row wrap" style={{ gap: 6 }}>
          <span className="faint" style={{ fontSize: 12, flex: 1 }}>
            Startup {meeting.toldStartupAt ? `told ${formatDate(meeting.toldStartupAt)}` : 'not told'} · Interlocutor{' '}
            {meeting.toldPersonAt ? `told ${formatDate(meeting.toldPersonAt)}` : 'not told'}
          </span>
          <button className="btn ghost sm" disabled={busy} onClick={() => setWriting(true)}>
            <Icon name="send" size={12} /> Write to the startup
          </button>
          {meeting.personId && (
            <button className="btn ghost sm" disabled={busy} onClick={() => tell({ person: true })}>
              <Icon name="send" size={12} /> Write to {meetingWith(meeting)}
            </button>
          )}
        </div>

        {/* Le compte rendu, que CEED peut écrire à la place de l'interlocuteur
            — dicté au téléphone, ou repris d'une note. */}
        {/* La préparation de la startup, que CEED peut corriger ou compléter. */}
        {/* Un seul document : la préparation est le compte rendu, montré une fois, plus bas. */}
        {prepForm(data.config) && !sharedReport(data.config) && (
          <>
            <h3 className="section-title" style={{ marginTop: 6 }}>
              Preparation{' '}
              <span className="faint" style={{ fontWeight: 400, fontSize: 12 }}>
                {meeting.prepSubmittedAt ? `sent ${formatDate(meeting.prepSubmittedAt)}` : 'not sent yet'}
                {meeting.prepEditedAt ? ` · updated by ${meeting.prepEditedByName}` : ''}
              </span>
            </h3>
            <PrepForm
              key={meeting.prepEditedAt ?? meeting.prepSubmittedAt ?? 'prep'}
              pages={formPages(prepForm(data.config)!)}
              answers={meeting.prep ?? {}}
              readOnly={false}
              saveLabel="Save the preparation"
              savedSay="Preparation saved."
              onSave={async (answers) => {
                await api.put(`/api/meetings/${meeting.id}/prep`, { answers });
                onChanged();
              }}
            />
          </>
        )}

        <h3 className="section-title" style={{ marginTop: 6 }}>Report</h3>
        {pages.map((page) => (
          <FormPageBody
            key={page.page.id || 'single'}
            heading={pages.length > 1}
            page={{ ...page.page, fields: page.fields }}
            all={pages.flatMap((p) => p.fields)}
            values={answers}
            errors={errors}
            onAnswer={(id, v) => setAnswers((a) => ({ ...a, [id]: v }))}
          />
        ))}
        <div className="row" style={{ gap: 6 }}>
          <div className="spacer" />
          <button className="btn" disabled={busy} onClick={() => report(false)}>Save draft</button>
          {pendingConsents(pages.flatMap((p) => p.fields), answers).length > 0 && <span className="hint">Tick the required boxes to send.</span>}
          <button className="btn primary" disabled={busy || pendingConsents(pages.flatMap((p) => p.fields), answers).length > 0} onClick={() => report(true)}>
            {meeting.reportSubmittedAt ? 'Update the report' : 'Send the report'}
          </button>
        </div>
      </Drawer>

      {removing && (
        <ConfirmDialog
          title="Delete this meeting?"
          body={`The meeting with ${meeting.orgName} and its report are deleted. To keep a trace, cancel it instead.`}
          confirmLabel="Delete"
          destructive
          onClose={() => setRemoving(false)}
          onConfirm={async () => {
            await api.del(`/api/meetings/${meeting.id}`);
            onClose();
            onChanged();
          }}
        />
      )}
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Reports                                                             */
/* ------------------------------------------------------------------ */

/** A report answer, as a cell: a list joined, a file by its name. */
const asText = (v: unknown): string => {
  if (v === undefined || v === null) return '';
  if (Array.isArray(v)) return v.map(asText).join(', ');
  if (typeof v === 'object') return String((v as { filename?: string }).filename ?? '');
  return String(v);
};

function Reports({
  data,
  onOpen,
  followUps,
}: {
  data: View;
  onOpen: (id: string) => void;
  followUps: { prep: ReturnType<typeof useFollowUps>; report: ReturnType<typeof useFollowUps> };
}) {
  const [tab, setTab] = useState<'summary' | 'startups' | 'responses'>('summary');
  const [person, setPerson] = useState('');
  const [startup, setStartup] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  /* Les préparations envoyées, avant tout compte rendu : de quoi lire les réponses des startups dès qu'elles arrivent. */
  const [withPreps, setWithPreps] = useState(false);
  /* Le compte rendu final a deux parties : la préparation de la startup, puis
     le compte rendu de l'interlocuteur. Le reporting lit les deux, la
     préparation sous son propre nom. */
  /* Un seul document partagé : il se lit une fois. Deux versions : la
     préparation de la startup, sous son propre nom, puis le compte rendu. */
  const shared = sharedReport(data.config);
  const prepFields: FormField[] = shared
    ? []
    : (prepForm(data.config)?.fields ?? []).map((f) => ({ ...f, id: `prep:${f.id}`, label: `Preparation — ${f.label}` }));
  const fields = [...prepFields, ...reportForm(data.config).fields];
  const whole = (m: OneToOneMeeting): Record<string, unknown> =>
    shared
      ? m.reportSubmittedAt ? { ...(m.prep ?? {}), ...m.report } : (m.prep ?? {})
      : { ...Object.fromEntries(Object.entries(m.prep ?? {}).map(([k, v]) => [`prep:${k}`, v])), ...(m.reportSubmittedAt ? m.report : {}) };

  /* Les comptes rendus envoyés : un brouillon n'est pas encore une réponse. */
  const sent = useMemo(
    () =>
      data.meetings.filter(
        (m) =>
          (m.reportSubmittedAt || (withPreps && m.prepSubmittedAt && m.status !== 'cancelled')) &&
          (!person || takesPart(m, person)) &&
          (!startup || m.candidateId === startup) &&
          (!from || (m.heldOn ?? '') >= from) &&
          (!to || (m.heldOn ?? '') <= to),
      ),
    [data.meetings, person, startup, from, to, withPreps],
  );
  const summaries = fields.map((f) => summarise(f, sent.map(whole), sent.map((m) => m.orgName)));

  const exportAll = () => {
    const head: Cell[] = ['Date', 'Time', 'Startup', 'Person', 'Interlocutor', 'Status', 'Source', ...fields.map((f) => f.label), 'Sent'];
    const rows: Cell[][] = [head];
    for (const m of sent) {
      rows.push([
        m.heldOn ?? '', m.startTime ?? '', m.orgName, startupPerson(m), meetingWith(m), MEETING_STATUS_LABEL[m.status],
        m.reportSubmittedAt ? 'Report' : 'Preparation only',
        ...fields.map((f) => asText(whole(m)[f.id])),
        (m.reportSubmittedAt ?? m.prepSubmittedAt)?.slice(0, 10) ?? '',
      ]);
    }
    download(toWorkbook([{ name: 'Reports', rows }]), `${data.block.name} — reports.xlsx`);
  };

  return (
    <div className="stack" style={{ gap: 12 }}>
      <div className="row wrap" style={{ gap: 8 }}>
        <div className="seg" role="group" aria-label="Reports view">
          <button className={tab === 'summary' ? 'on' : ''} onClick={() => setTab('summary')}>By question</button>
          <button className={tab === 'startups' ? 'on' : ''} onClick={() => setTab('startups')}>By startup</button>
          <button className={tab === 'responses' ? 'on' : ''} onClick={() => setTab('responses')}>
            Responses <span className="num">{sent.length}</span>
          </button>
        </div>
        <select className="status-select" value={person} onChange={(e) => setPerson(e.target.value)} aria-label="Interlocutor">
          <option value="">Every interlocutor</option>
          {data.interlocutors.map((p) => (
            <option key={p.id} value={p.id}>{p.name}</option>
          ))}
        </select>
        <select className="status-select" value={startup} onChange={(e) => setStartup(e.target.value)} aria-label="Startup">
          <option value="">Every startup</option>
          {data.pool.map(({ candidate }) => (
            <option key={candidate.id} value={candidate.id}>{candidate.orgName}</option>
          ))}
        </select>
        <input className="input" type="date" style={{ width: 150 }} value={from} onChange={(e) => setFrom(e.target.value)} aria-label="From" />
        <input className="input" type="date" style={{ width: 150 }} value={to} onChange={(e) => setTo(e.target.value)} aria-label="To" />
        {prepForm(data.config) && (
          <label className="check" style={{ fontSize: 12.5 }} title="Answers the startups sent before their session — not yet completed by a report">
            <input type="checkbox" checked={withPreps} onChange={(e) => setWithPreps(e.target.checked)} />
            <span>Include preparations sent</span>
          </label>
        )}
        <div className="spacer" />
        <FollowUpButton followUps={followUps.prep} label="Follow up startups" what="startups" />
        <FollowUpButton followUps={followUps.report} label="Follow up interlocutors" what="interlocutors" />
        <button className="btn sm" disabled={!sent.length} onClick={exportAll}>
          <Icon name="file" size={13} /> Export
        </button>
      </div>

      {!sent.length ? (
        <div className="empty" style={{ padding: 24 }}>
          <p style={{ margin: 0 }}>
            No {withPreps ? 'report or preparation' : 'report'} sent{person || startup || from || to ? ' for this selection' : ' yet'}.
            {!withPreps && prepForm(data.config) && data.meetings.some((m) => m.prepSubmittedAt && !m.reportSubmittedAt) && (
              <> Some preparations are in — tick “Include preparations sent” to read them.</>
            )}
          </p>
        </div>
      ) : tab === 'startups' ? (
        <ByStartup meetings={sent.map((m) => ({ ...m, report: whole(m) }))} fields={fields} onOpen={onOpen} />
      ) : tab === 'summary' ? (
        <div className="stack" style={{ gap: 10 }}>
          {summaries.map((s) => (
            <SummaryCard key={s.field.id} summary={s} total={sent.length} />
          ))}
        </div>
      ) : (
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>Date</th>
                <th>Startup</th>
                <th>Interlocutor</th>
                {fields.map((f) => (
                  <th key={f.id}>{f.label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {sent.map((m) => (
                <tr key={m.id} style={{ cursor: 'pointer' }} onClick={() => onOpen(m.id)}>
                  <td className="num">{when(m)}</td>
                  <td className="name">
                    {m.orgName}
                    {startupPerson(m) && <div className="faint" style={{ fontSize: 12, fontWeight: 400 }}>{startupPerson(m)}</div>}
                    {!m.reportSubmittedAt && <span className="badge" style={{ marginLeft: 6 }}>Preparation only</span>}
                    {(followUps.prep.summary?.marks[m.id] || followUps.report.summary?.marks[m.id]) && (
                      <div className="row wrap" style={{ gap: 4, marginTop: 3 }}>
                        <FollowUpTag mark={followUps.prep.summary?.marks[m.id]} prefix="Prep" />
                        <FollowUpTag mark={followUps.report.summary?.marks[m.id]} prefix="Report" />
                      </div>
                    )}
                  </td>
                  <td className="muted">{meetingWith(m)}</td>
                  {fields.map((f) => (
                    <td key={f.id} className="muted" style={{ maxWidth: 280 }}>
                      {asText(whole(m)[f.id]) || '—'}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/** Une question, résumée : des barres pour un choix, des chiffres pour un nombre, les réponses pour un texte. */
function SummaryCard({ summary: s, total }: { summary: QuestionSummary; total: number }) {
  const field: FormField = s.field;
  return (
    <section className="card card-pad stack" style={{ gap: 8 }}>
      <div className="row">
        <strong style={{ flex: 1, fontSize: 13.5 }}>{field.label}</strong>
        <span className="faint num" style={{ fontSize: 12 }}>
          {s.answered} / {total} answered
        </span>
      </div>
      {s.kind === 'choice' && (
        <div className="stack" style={{ gap: 5 }}>
          {s.counts.map(({ option, count, by }) => {
            const max = Math.max(1, ...s.counts.map((c) => c.count));
            return (
              <div className="oto-bar" key={option}>
                <span className="oto-bar-label">{option}</span>
                <span className="oto-bar-track">
                  <span className="oto-bar-fill" style={{ width: `${(count / max) * 100}%` }} />
                </span>
                <span className="num faint" style={{ width: 70, textAlign: 'right', fontSize: 12 }} title={by.join(', ')}>
                  {count} · {s.answered ? Math.round((count / s.answered) * 100) : 0} %
                </span>
                {by.length > 0 && (
                  <span className="faint" style={{ flexBasis: '100%', fontSize: 11.5, paddingLeft: 2 }}>{by.join(' · ')}</span>
                )}
              </div>
            );
          })}
        </div>
      )}
      {s.kind === 'number' && (
        <div className="view-tiles">
          {(
            [
              ['Average', s.average],
              ['Lowest', s.min],
              ['Highest', s.max],
            ] as const
          ).map(([label, n]) => (
            <div className="view-tile" key={label}>
              <div className="eyebrow">{label}</div>
              <div className="view-tile-value num">{n === null ? '—' : Math.round(n * 10) / 10}</div>
            </div>
          ))}
        </div>
      )}
      {s.kind === 'text' && (
        <ul className="oto-answers">
          {s.answers.slice(0, 20).map((a, i) => (
            <li key={i}>
              {s.by[i] && <strong style={{ marginRight: 6 }}>{s.by[i]} —</strong>}
              {a}
            </li>
          ))}
          {s.answers.length > 20 && <li className="faint">… and {s.answers.length - 20} more — see Responses.</li>}
        </ul>
      )}
      {s.kind === 'file' && <p className="faint" style={{ margin: 0, fontSize: 12.5 }}>{s.answered} file(s) attached.</p>}
    </section>
  );
}


/**
 * Les comptes rendus d'une startup, l'un sous l'autre : ce que chaque
 * interlocuteur en a dit, du plus récent au plus ancien.
 */
function ByStartup({
  meetings,
  fields,
  onOpen,
}: {
  meetings: OneToOneMeeting[];
  fields: FormField[];
  onOpen: (id: string) => void;
}) {
  const startups = [...new Map(meetings.map((m) => [m.candidateId, m.orgName])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  return (
    <div className="stack" style={{ gap: 12 }}>
      {startups.map(([candidateId, orgName]) => {
        const theirs = meetings
          .filter((m) => m.candidateId === candidateId)
          .sort((a, b) => (b.heldOn ?? '').localeCompare(a.heldOn ?? ''));
        return (
          <section className="card card-pad stack" key={candidateId} style={{ gap: 10 }}>
            <div className="row">
              <h3 style={{ margin: 0, fontSize: 15, flex: 1 }}>{orgName}</h3>
              <span className="badge num">
                {theirs.length} report{theirs.length === 1 ? '' : 's'}
              </span>
            </div>
            {theirs.map((m) => (
              <div className="rowcard card-pad stack" key={m.id} style={{ gap: 8 }}>
                <button className="row oto-report-head" onClick={() => onOpen(m.id)}>
                  <strong style={{ fontSize: 13 }}>{meetingWith(m)}</strong>
                  <span className="faint" style={{ fontSize: 12 }}>· {when(m)}</span>
                  <div className="spacer" />
                  <Icon name="chevronRight" size={13} />
                </button>
                <div className="oto-answers-grid">
                  {fields
                    .filter((f) => asText(m.report[f.id]))
                    .map((f) => (
                      <div key={f.id}>
                        <div className="eyebrow">{f.label}</div>
                        <div style={{ fontSize: 13, whiteSpace: 'pre-wrap' }}>{asText(m.report[f.id])}</div>
                      </div>
                    ))}
                </div>
              </div>
            ))}
          </section>
        );
      })}
    </div>
  );
}

/** Écrire à la startup d'un rendez-vous : la lettre lue, ses liens vérifiés, un test à soi, puis l'envoi. */
function WriteModal({ meetingId, orgName, onClose, onSend }: { meetingId: string; orgName: string; onClose: () => void; onSend: () => Promise<void> }) {
  const letter = useAsync(() => api.get<Letter>(`/api/meetings/${meetingId}/letter-preview`), `letter:${meetingId}`);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const test = async () => {
    setBusy(true);
    try {
      const { to } = await api.post<{ to: string }>(`/api/meetings/${meetingId}/letter-test`);
      toast(`Test sent to ${to}.`);
    } catch (err) {
      toast((err as Error).message, true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      title={`Write to ${orgName}`}
      subtitle="The letter as it leaves now, every link checked."
      onClose={onClose}
      footer={
        <>
          <button className="btn ghost" disabled={busy} onClick={onClose}>Cancel</button>
          <div className="spacer" />
          <button className="btn" disabled={busy || !letter.data} onClick={test}>
            <Icon name="send" size={13} /> Send me a test
          </button>
          <button
            className="btn primary"
            disabled={busy || !letter.data}
            onClick={async () => {
              setBusy(true);
              try {
                await onSend();
              } finally {
                setBusy(false);
              }
            }}
          >
            Send
          </button>
        </>
      }
    >
      {letter.error && <div className="callout warn"><Icon name="alert" size={15} /> {letter.error}</div>}
      {letter.data ? <LetterPreview letter={letter.data} /> : !letter.error && <div className="faint">Writing…</div>}
    </Modal>
  );
}

/**
 * Où en sont la préparation et le compte rendu d'un rendez-vous, d'un coup
 * d'œil : les questions répondues sur celles qu'on voit, puis « envoyée ». En
 * document partagé, il n'y en a qu'un — et une seule pastille.
 */
function DocProgress({ meeting, config }: { meeting: OneToOneMeeting; config: OneToOneConfig }) {
  const prep = prepForm(config);
  const report = reportForm(config);
  const pill = (label: string, fields: { id: string }[], answers: Record<string, unknown>, sent: boolean, sentWord: string) => {
    if (!fields.length) return null;
    const { done, total } = formProgress(fields as never, answers ?? {});
    const tone = sent ? 'badge ok' : done === 0 ? 'badge' : done >= total ? 'badge info' : 'badge warn';
    return (
      <span className={tone} title={`${label}: ${done} of ${total} answered${sent ? ` — ${sentWord}` : ''}`}>
        {label} {sent ? `✓ ${sentWord}` : `${done}/${total}`}
      </span>
    );
  };
  if (sharedReport(config) && prep) {
    /* Un seul document : ce que la startup a préparé, complété par l'interlocuteur. */
    const answers = { ...(meeting.prep ?? {}), ...(meeting.report ?? {}) };
    const { done, total } = formProgress(prep.fields as never, answers);
    if (meeting.reportSubmittedAt) return <span className="badge ok" title="The shared document is complete">Doc ✓ report sent</span>;
    return (
      <span className={done === 0 ? 'badge' : meeting.prepSubmittedAt ? 'badge info' : 'badge warn'} title={`Shared document: ${done} of ${total} answered`}>
        Doc {done}/{total}{meeting.prepSubmittedAt ? ' · prep sent' : ''}
      </span>
    );
  }
  return (
    <>
      {prep && pill('Prep', prep.fields, meeting.prep ?? {}, Boolean(meeting.prepSubmittedAt), 'sent')}
      {pill('Report', report.fields, meeting.report ?? {}, Boolean(meeting.reportSubmittedAt), 'sent')}
    </>
  );
}
