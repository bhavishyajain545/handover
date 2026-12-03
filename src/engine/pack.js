/**
 * Builds the handover pack: every open item a person has, what happens to it
 * while they are away, and who should cover it.
 *
 * Input is already-normalised items and candidates (see items.js); this file
 * reads nothing and has no Forge imports.
 */

import { shortDay } from './dates.js';
import { uniqueByRef } from './items.js';
import { assessItem, LEVEL_ORDER } from './risk.js';
import { needsCover, suggestCovers } from './cover.js';
import { coverFor, planStatus } from './plan.js';

export const SECTIONS = [
  { kind: 'review', title: 'Reviews other people are waiting on', noun: ['review', 'reviews'] },
  { kind: 'work', title: 'Work in flight', noun: ['work item', 'work items'] },
  { kind: 'pullRequest', title: 'Open pull requests', noun: ['pull request', 'pull requests'] },
  { kind: 'goal', title: 'Goals they own', noun: ['goal', 'goals'] },
  { kind: 'project', title: 'Projects they own', noun: ['project', 'projects'] },
  { kind: 'meeting', title: 'Meetings they organise', noun: ['meeting', 'meetings'] },
  { kind: 'page', title: 'Pages they wrote recently', noun: ['page', 'pages'] },
];

const plural = (n, [one, many]) => `${n} ${n === 1 ? one : many}`;

function byUrgency(a, b) {
  if (LEVEL_ORDER[a.level] !== LEVEL_ORDER[b.level]) return LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level];
  const whenA = a.dueAt ?? a.startAt ?? Number.MAX_SAFE_INTEGER;
  const whenB = b.dueAt ?? b.startAt ?? Number.MAX_SAFE_INTEGER;
  if (whenA !== whenB) return whenA - whenB;
  return a.title.localeCompare(b.title);
}

function headline(person, window, counts, now) {
  const name = person.name;
  if (counts.total === 0) return `Nothing ${name} has in flight is visible to you in the Teamwork Graph.`;
  if (counts.act === 0 && counts.watch === 0) return `Nothing needs an owner while ${name} is away. ${plural(counts.fyi, ['item', 'items'])} can wait.`;
  if (counts.act === 0) return `Nothing is urgent, but ${plural(counts.watch, ['item needs', 'items need'])} someone watching while ${name} is away.`;
  const parts = [`${plural(counts.act, ['item needs', 'items need'])} an owner before ${shortDay(window.start, now)}`];
  if (counts.waiting > 0) parts.push(`${plural(counts.waiting, ['person is', 'people are'])} waiting on ${name}'s review`);
  return `${parts.join('; ')}.`;
}

/**
 * @param {object} input
 * @param {{id: string, name: string}} input.person
 * @param {object} input.window        from resolveWindow()
 * @param {object[]} input.items       normalised items (items.js)
 * @param {object[]} input.candidates  possible covers
 * @param {object|null} [input.plan]   saved plan for this person, if any
 * @param {string[]} [input.dataGaps]  things that could not be read
 * @param {object[]} [input.sources]   what each graph read returned
 * @param {number} [input.now]
 */
export function buildPack({ person, window, items, candidates = [], plan = null, dataGaps = [], sources = [], now = Date.now() }) {
  const assessed = [];
  for (const item of uniqueByRef(items)) {
    const result = assessItem(item, window, now);
    if (result) assessed.push({ ...item, level: result.level, reason: result.reason, waiting: result.waiting ?? null });
  }

  const suggestions = suggestCovers(assessed, candidates, { personId: person.id });
  // A plan for other dates is a different absence; its choices do not carry over.
  const activePlan = plan && plan.from === window.from && plan.to === window.to ? plan : null;
  const names = new Map(candidates.map((c) => [c.id, c.name]));

  const out = assessed.map((item) => {
    const suggested = suggestions.get(item.ref) ?? null;
    const planned = needsCover(item.level) ? coverFor(activePlan, item.ref) : null;
    const cover = planned ? { id: planned.id, name: names.get(planned.id) ?? planned.name } : suggested?.cover ?? null;
    return {
      kind: item.kind,
      ref: item.ref,
      title: item.title,
      url: item.url,
      status: item.status,
      type: item.type ?? null,
      level: item.level,
      reason: item.reason,
      dueAt: item.dueAt ?? null,
      startAt: item.startAt ?? null,
      waiting: item.waiting ? { id: item.waiting.id, name: item.waiting.name } : null,
      needsCover: needsCover(item.level),
      cover,
      coverSource: planned ? 'plan' : suggested ? 'suggested' : null,
      // The suggestion's reasons stay visible even when a person chose someone else.
      why: planned && suggested && planned.id !== suggested.cover.id ? [] : suggested?.why ?? [],
      suggested: suggested?.cover ?? null,
      alternatives: suggested?.alternatives ?? [],
    };
  });

  const sections = SECTIONS.map((section) => ({
    kind: section.kind,
    title: section.title,
    items: out.filter((item) => item.kind === section.kind).sort(byUrgency),
  })).filter((section) => section.items.length > 0);

  const needing = out.filter((item) => item.needsCover);
  const waiting = new Set(out.filter((i) => i.waiting).map((i) => i.waiting.id ?? i.waiting.name));
  const counts = {
    total: out.length,
    act: out.filter((i) => i.level === 'act').length,
    watch: out.filter((i) => i.level === 'watch').length,
    fyi: out.filter((i) => i.level === 'fyi').length,
    waiting: waiting.size,
    needCover: needing.length,
    confirmed: needing.filter((i) => i.coverSource === 'plan').length,
    suggested: needing.filter((i) => i.coverSource === 'suggested').length,
    uncovered: needing.filter((i) => !i.cover).length,
  };

  const load = new Map();
  for (const item of needing) {
    if (!item.cover) continue;
    const entry = load.get(item.cover.id) ?? { person: item.cover, items: 0, act: 0 };
    entry.items += 1;
    if (item.level === 'act') entry.act += 1;
    load.set(item.cover.id, entry);
  }

  let readiness = 'open';
  if (counts.needCover === 0) readiness = 'nothing-needed';
  else if (activePlan && counts.confirmed === counts.needCover) readiness = 'ready';
  else if (activePlan) readiness = 'partly';

  return {
    person,
    window: { from: window.from, to: window.to, days: window.days },
    generatedAt: new Date(now).toISOString(),
    headline: headline(person, window, counts, now),
    readiness,
    counts,
    sections,
    covers: [...load.values()].sort((a, b) => b.items - a.items || a.person.name.localeCompare(b.person.name)),
    candidates: candidates
      .filter((c) => c.id !== person.id)
      .map((c) => ({ id: c.id, name: c.name, teams: c.teams ?? [], openWork: c.openWork ?? null, openWorkCapped: Boolean(c.openWorkCapped) }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    plan: plan ? { from: plan.from, to: plan.to, status: planStatus(plan, now), defaultCover: plan.defaultCover ?? null, note: plan.note ?? '', applies: Boolean(activePlan), updatedBy: plan.updatedBy ?? null, updatedAt: plan.updatedAt ?? null } : null,
    sources,
    dataGaps,
  };
}

/** The pack as an agent should read it: short, factual, nothing to interpret. */
export function packForAgent(pack) {
  const item = (i) => ({
    type: i.kind,
    title: i.title,
    ...(i.kind === 'work' ? { key: i.ref } : {}),
    ...(i.url ? { url: i.url } : {}),
    status: i.status,
    urgency: i.level,
    why: i.reason,
    ...(i.waiting ? { waitingPerson: i.waiting.name } : {}),
    ...(i.needsCover
      ? i.cover
        ? { cover: i.cover.name, coverStatus: i.coverSource === 'plan' ? 'confirmed in the saved plan' : 'suggested, not confirmed', ...(i.why.length ? { coverReasons: i.why } : {}) }
        : { cover: null, coverStatus: 'nobody suggested: no teammate or collaborator was found in the graph' }
      : {}),
  });
  return {
    person: pack.person.name,
    away: `${pack.window.from} to ${pack.window.to} (${pack.window.days} days)`,
    summary: pack.headline,
    planStatus:
      pack.readiness === 'ready' ? 'Every item that needs a cover has one confirmed in the saved plan.'
      : pack.readiness === 'partly' ? `${pack.counts.confirmed} of ${pack.counts.needCover} items have a confirmed cover; the rest are suggestions.`
      : pack.readiness === 'nothing-needed' ? 'Nothing needs a cover.'
      : 'No plan is saved for these dates; covers below are suggestions.',
    needsAnOwner: pack.sections.flatMap((s) => s.items).filter((i) => i.level === 'act').map(item),
    keepAnEyeOn: pack.sections.flatMap((s) => s.items).filter((i) => i.level === 'watch').map(item),
    canWaitCount: pack.counts.fyi,
    coverLoad: pack.covers.map((c) => ({ person: c.person.name, items: c.items })),
    readFromTeamworkGraph: pack.sources.map((s) => `${s.label}: ${s.read ? s.count : 'could not be read'}`),
    ...(pack.dataGaps.length ? { couldNotRead: pack.dataGaps } : {}),
    note: 'Only items the asking user has permission to see are included.',
  };
}
