/**
 * Rovo actions. The same functions back the Rovo agent and the MCP tools
 * (the rovo:mcp module exposes actions as tools), so someone asking Rovo and
 * an external agent calling MCP get the same answer as the Handover page.
 *
 * Every action is read-only and runs with the invoking user's permissions.
 * Inputs are treated as untrusted text.
 */

import { asUser } from './clients.js';
import { packForAgent } from './engine/pack.js';
import { buildHandover, currentPlans, issueCover } from './services/handover.js';
import { AppError, isIssueKey, resolvePerson } from './services/people.js';
import { rethrowIfConsentNeeded } from './services/graph.js';

function fail(error, fallback) {
  rethrowIfConsentNeeded(error);
  if (error instanceof AppError) return { error: error.message };
  console.error(fallback, error);
  return { error: fallback };
}

const day = (value) => (typeof value === 'string' && value.trim() ? value.trim().slice(0, 10) : undefined);

async function packFor(payload) {
  const deps = asUser();
  const person = await resolvePerson(deps, payload?.person);
  return buildHandover(deps, { personId: person.id, from: day(payload?.from), to: day(payload?.to) });
}

/** Everything a person has in flight, what is at risk while they are away, and who should cover. */
export async function prepareHandover(payload) {
  try {
    return packForAgent(await packFor(payload));
  } catch (error) {
    return fail(error, 'The handover could not be prepared.');
  }
}

/** Only the people who are blocked: reviews the person owes, and who is waiting on each. */
export async function listWaitingOnPerson(payload) {
  try {
    const pack = await packFor(payload);
    const reviews = pack.sections.find((s) => s.kind === 'review')?.items ?? [];
    return {
      person: pack.person.name,
      away: `${pack.window.from} to ${pack.window.to}`,
      peopleWaiting: pack.counts.waiting,
      reviews: reviews.map((r) => ({
        pullRequest: r.title,
        ...(r.url ? { url: r.url } : {}),
        waitingPerson: r.waiting?.name ?? 'Unknown author',
        why: r.reason,
        suggestedReviewer: r.cover?.name ?? null,
        ...(r.why.length ? { reasons: r.why } : {}),
      })),
      ...(reviews.length === 0 ? { note: `Nobody is waiting on a review from ${pack.person.name}, as far as you can see.` } : {}),
      ...(pack.dataGaps.length ? { couldNotRead: pack.dataGaps } : {}),
    };
  } catch (error) {
    return fail(error, 'The reviews could not be read.');
  }
}

/** Who is away now or soon, and who covers for them by default. */
export async function listCurrentHandovers() {
  try {
    const plans = await currentPlans(asUser());
    return {
      handovers: plans.map((p) => ({
        person: p.person.name,
        from: p.from,
        to: p.to,
        status: p.status === 'active' ? 'away now' : 'upcoming',
        defaultCover: p.defaultCover?.name ?? null,
        itemsWithNamedCover: p.itemsWithNamedCover,
        ...(p.note ? { note: p.note } : {}),
      })),
      ...(plans.length === 0 ? { note: 'No handover plan is saved for now or the future.' } : {}),
    };
  } catch (error) {
    return fail(error, 'The saved handovers could not be read.');
  }
}

/** For one issue: is the assignee away, and who is covering it? */
export async function getIssueCover(payload) {
  const raw = payload?.issueKey ?? payload?.context?.jira?.issueKey;
  const issueKey = typeof raw === 'string' ? raw.trim().toUpperCase() : '';
  if (!isIssueKey(issueKey)) return { error: 'Give a Jira issue key such as OPS-123.' };
  try {
    const result = await issueCover(asUser(), issueKey);
    if (result.status === 'unassigned') return { issue: result.issue, answer: 'This issue has no assignee.' };
    if (result.status === 'none') return { issue: result.issue, assignee: result.assignee.name, answer: `No handover plan is saved for ${result.assignee.name}; nothing says they are away.` };
    return {
      issue: result.issue,
      assignee: result.assignee.name,
      away: `${result.from} to ${result.to}`,
      status: result.status === 'active' ? 'away now' : 'away soon',
      cover: result.cover?.name ?? null,
      coverBasis: result.cover ? (result.coverIsNamedForThisIssue ? 'named for this issue in the plan' : 'default cover in the plan') : 'the plan names no cover for this issue',
      ...(result.note ? { note: result.note } : {}),
    };
  } catch (error) {
    return fail(error, `The cover for ${issueKey} could not be read.`);
  }
}
