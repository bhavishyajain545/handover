/**
 * Puts a handover together: reads the person's work from the graph, finds
 * who could cover, and hands both to the engine.
 */

import { resolveWindow } from '../engine/dates.js';
import { isAccountId } from '../engine/items.js';
import { buildPack } from '../engine/pack.js';
import { canChangePlan, coverFor, planStatus, planSummary, validatePlan } from '../engine/plan.js';
import { inBatches, openWorkCount, personItems, rethrowIfConsentNeeded, teamMembers } from './graph.js';
import { AppError, activePeople, findPerson, issueAssignee } from './people.js';

/** Possible covers whose own workload is read. Each costs one graph call. */
export const MAX_CANDIDATES = 10;

/**
 * Teammates and collaborators who could cover, best-connected first.
 * Exported for tests.
 */
export function candidatePool(personId, items, members) {
  const pool = new Map();
  for (const member of members.values()) {
    if (member.id !== personId) pool.set(member.id, { id: member.id, name: member.name, teams: [...new Set(member.teams)], links: 0 });
  }
  for (const item of items) {
    for (const person of item.people) {
      if (!person.id || person.id === personId) continue;
      const entry = pool.get(person.id) ?? { id: person.id, name: person.name, teams: [], links: 0 };
      entry.links += 1;
      pool.set(person.id, entry);
    }
  }
  return [...pool.values()].sort((a, b) => b.links - a.links || b.teams.length - a.teams.length || a.name.localeCompare(b.name));
}

async function readPlan(store, accountId, dataGaps) {
  try {
    return await store.getPlan(accountId);
  } catch {
    dataGaps.push('The saved plan could not be read.');
    return null;
  }
}

/**
 * @param {object} deps   asUser() dependencies
 * @param {{personId: string, from?: string, to?: string}} request
 * @returns {Promise<object>} the pack (see engine/pack.js)
 */
export async function buildHandover(deps, { personId, from, to }, now = Date.now()) {
  if (!isAccountId(personId)) throw new AppError('Choose the person who will be away.');
  const resolved = resolveWindow({ from, to }, now);
  if (!resolved.ok) throw new AppError(resolved.error);
  const { window } = resolved;

  const [found, read] = await Promise.all([findPerson(deps, personId), personItems(deps.graph, personId, window, now)]);
  if (!found) throw new AppError('That person was not found on this site.');
  const person = { id: found.id, name: found.name };
  const dataGaps = [...read.dataGaps];

  const { members, dataGaps: teamGaps, teamsRead } = await teamMembers(deps.graph, read.teams);
  dataGaps.push(...teamGaps);
  const sources = read.sources.map((s) => (s.id === 'teams' && read.teams.length > teamsRead ? { ...s, label: `Teams (members read for the first ${teamsRead})` } : s));

  let pool = candidatePool(personId, read.items, members);
  const active = await activePeople(deps, pool.map((c) => c.id));
  if (active) pool = pool.filter((c) => active.has(c.id)).map((c) => ({ ...c, name: active.get(c.id) }));
  else if (pool.length > 0) dataGaps.push('Jira could not confirm which teammates are active accounts; bots or former colleagues may be listed.');

  const chosen = pool.slice(0, MAX_CANDIDATES);
  const [loads, plan] = await Promise.all([
    inBatches(chosen, (c) => openWorkCount(deps.graph, c.id)),
    readPlan(deps.store, personId, dataGaps),
  ]);
  const candidates = chosen.map((c, i) => ({ id: c.id, name: c.name, teams: c.teams, openWork: loads[i].count, openWorkCapped: loads[i].capped }));
  if (pool.length > chosen.length) dataGaps.push(`${pool.length} possible covers were found; the ${chosen.length} most closely linked were considered.`);

  return buildPack({ person, window, items: read.items, candidates, plan, dataGaps, sources, now });
}

/** Save the plan for a person. The person themselves, or whoever first saved it, may change it later. */
export async function savePlan(deps, input, actor, now = Date.now()) {
  const result = validatePlan(input, now);
  if (!result.ok) throw new AppError(result.errors.join(' '));
  const { plan } = result;

  const person = await findPerson(deps, plan.person.id);
  if (!person) throw new AppError('That person was not found on this site.');
  const existing = await deps.store.getPlan(plan.person.id);
  if (existing && planStatus(existing, now) !== 'ended' && !canChangePlan(existing, actor.id)) {
    throw new AppError(`${existing.createdBy?.name ?? 'Someone else'} already saved a plan for ${person.name}. Only they or ${person.name} can change it.`);
  }
  const saved = {
    ...plan,
    person: { id: person.id, name: person.name },
    createdBy: existing && canChangePlan(existing, actor.id) ? existing.createdBy ?? actor : actor,
    updatedBy: actor,
    updatedAt: new Date(now).toISOString(),
  };
  await deps.store.setPlan(person.id, saved);
  return saved;
}

export async function removePlan(deps, personId, actor) {
  if (!isAccountId(personId)) throw new AppError('Choose the person whose plan to remove.');
  const existing = await deps.store.getPlan(personId);
  if (!existing) return false;
  if (!canChangePlan(existing, actor.id)) throw new AppError('Only the person the plan is about, or whoever saved it, can remove it.');
  await deps.store.deletePlan(personId);
  return true;
}

/** Plans that have not ended: who is away or about to be, and who covers by default. */
export async function currentPlans(deps, now = Date.now()) {
  const plans = await deps.store.listPlans();
  return plans.map((plan) => planSummary(plan, now)).filter((plan) => plan.status !== 'ended');
}

/**
 * For one issue: is its assignee away under a saved plan, and who covers it?
 * Reads only the issue's assignee (with the viewer's permissions) and the plan.
 */
export async function issueCover(deps, issueKey, now = Date.now()) {
  const issue = await issueAssignee(deps, issueKey);
  if (!issue.assignee) return { issue: issue.key, assignee: null, status: 'unassigned' };
  let plan = null;
  try {
    plan = await deps.store.getPlan(issue.assignee.id);
  } catch (error) {
    rethrowIfConsentNeeded(error);
  }
  const status = plan ? planStatus(plan, now) : 'none';
  if (!plan || status === 'ended') return { issue: issue.key, assignee: issue.assignee, status: 'none' };
  const cover = coverFor(plan, issue.key);
  return {
    issue: issue.key,
    assignee: issue.assignee,
    status,
    from: plan.from,
    to: plan.to,
    cover,
    coverIsNamedForThisIssue: Boolean(plan.covers?.[issue.key]),
    note: plan.note ?? '',
  };
}
