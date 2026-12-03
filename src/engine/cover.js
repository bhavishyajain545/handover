/**
 * Suggests who should cover each item, and says why.
 *
 * A cover is suggested from what the graph already knows:
 *   - who is linked to the item itself (reviewing it, raised it, attends it)
 *   - who works with the person on their other items
 *   - who shares a team with them
 *   - how much open work each candidate already has
 * and items are spread, so one teammate does not inherit everything.
 *
 * The result is a suggestion with its reasons shown. A person decides.
 */

import { LEVEL_ORDER } from './risk.js';

const ROLE = {
  'co-reviewer': { points: 5, why: 'Already a reviewer on this pull request' },
  reviewer: { points: 4, why: 'Already reviewing this pull request' },
  reporter: { points: 4, why: 'Raised this work item' },
  'last editor': { points: 3, why: 'Last edited this page' },
  attendee: { points: 2, why: 'Already attends this meeting' },
};

const TEAM_POINTS = 2;
const SHARED_ITEM_POINTS = 1;
const MAX_SHARED_POINTS = 3;
const LOAD_PENALTY = 0.4;
const MAX_LOAD_PENALTY = 4;
const SPREAD_PENALTY = 1.5;

/** Fyi items can wait for the person; they get no cover. */
export const needsCover = (level) => level === 'act' || level === 'watch';

function loadText(candidate) {
  if (candidate.openWork === null || candidate.openWork === undefined) return null;
  if (candidate.openWork === 0) return 'No open work items of their own';
  const count = `${candidate.openWork}${candidate.openWorkCapped ? '+' : ''}`;
  return `${count} open work ${candidate.openWork === 1 && !candidate.openWorkCapped ? 'item' : 'items'} of their own`;
}

/** How many of the person's items each candidate is linked to. */
function sharedCounts(items) {
  const counts = new Map();
  for (const item of items) {
    for (const id of new Set(item.people.map((p) => p.id).filter(Boolean))) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return counts;
}

function scoreCandidate(item, candidate, shared, given) {
  const why = [];
  let score = 0;
  let context = false;

  const link = item.people.find((p) => p.id && p.id === candidate.id);
  // The author of a pull request cannot be the one to review it.
  if (link?.role === 'author') return null;
  if (link && ROLE[link.role]) {
    score += ROLE[link.role].points;
    why.push(ROLE[link.role].why);
    context = true;
  }

  const others = (shared.get(candidate.id) ?? 0) - (link ? 1 : 0);
  if (others > 0) {
    score += Math.min(MAX_SHARED_POINTS, others * SHARED_ITEM_POINTS);
    why.push(`Linked to ${others} other ${others === 1 ? 'item' : 'items'} in this handover`);
    context = true;
  }

  if (candidate.teams?.length) {
    score += TEAM_POINTS;
    why.push(`Same team (${candidate.teams[0]})`);
  }

  if (Number.isInteger(candidate.openWork)) score -= Math.min(MAX_LOAD_PENALTY, candidate.openWork * LOAD_PENALTY);
  const load = loadText(candidate);
  if (load) why.push(load);

  score -= (given.get(candidate.id) ?? 0) * SPREAD_PENALTY;
  return { candidate, score, why, context };
}

function better(a, b) {
  if (b.score !== a.score) return b.score - a.score;
  const loadA = a.candidate.openWork ?? Number.MAX_SAFE_INTEGER;
  const loadB = b.candidate.openWork ?? Number.MAX_SAFE_INTEGER;
  if (loadA !== loadB) return loadA - loadB;
  return String(a.candidate.name).localeCompare(String(b.candidate.name));
}

const publicPerson = (c) => ({ id: c.id, name: c.name });

/**
 * @param {object[]} items       assessed items ({ ...item, level })
 * @param {object[]} candidates  [{ id, name, teams: string[], openWork: number|null, openWorkCapped?: boolean }]
 * @returns {Map<string, {cover: {id, name}, why: string[], alternatives: {id, name}[], basis: 'context'|'load'}>}
 */
export function suggestCovers(items, candidates, { personId } = {}) {
  const pool = candidates.filter((c) => c?.id && c.id !== personId);
  const out = new Map();
  if (pool.length === 0) return out;

  const shared = sharedCounts(items);
  const given = new Map();
  // Most urgent first, so the best-placed person is spent on what matters most.
  const ordered = items
    .map((item, index) => ({ item, index }))
    .filter(({ item }) => needsCover(item.level))
    .sort((a, b) => LEVEL_ORDER[a.item.level] - LEVEL_ORDER[b.item.level] || a.index - b.index);

  for (const { item } of ordered) {
    const ranked = pool.map((c) => scoreCandidate(item, c, shared, given)).filter(Boolean).sort(better);
    if (ranked.length === 0) continue;
    const [best, ...rest] = ranked;
    given.set(best.candidate.id, (given.get(best.candidate.id) ?? 0) + 1);
    out.set(item.ref, {
      cover: publicPerson(best.candidate),
      why: best.why,
      alternatives: rest.slice(0, 3).map((r) => publicPerson(r.candidate)),
      // "context": the graph links them to this work. "load": they are simply the least busy teammate.
      basis: best.context ? 'context' : 'load',
    });
  }
  return out;
}
