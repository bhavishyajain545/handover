/**
 * UI resolvers for the Handover page and the issue context panel.
 *
 * Who is asking always comes from the Forge context, never from the request
 * payload. Every read runs with that user's permissions.
 */

import Resolver from '@forge/resolver';

import { asUser } from './clients.js';
import { buildHandover, currentPlans, issueCover, removePlan, savePlan } from './services/handover.js';
import { AppError, currentUser } from './services/people.js';
import { rethrowIfConsentNeeded } from './services/graph.js';
import { listSpaces, publishPage } from './services/confluence.js';
import { buildReport } from './engine/report.js';

const resolver = new Resolver();

/** Wrap a resolver so the UI always gets { ok, data } or { ok, error } and never a stack trace. */
function define(name, handler) {
  resolver.define(name, async (req) => {
    try {
      return { ok: true, data: await handler(req) };
    } catch (error) {
      // Must escape: this is what makes Jira ask the user to allow access.
      rethrowIfConsentNeeded(error);
      if (error instanceof AppError) return { ok: false, error: error.message };
      console.error(`${name} failed`, error);
      return { ok: false, error: 'Something went wrong. Try again; if it keeps happening, check the app logs.' };
    }
  });
}

function accountIdOf(req) {
  const id = req.context?.accountId;
  if (!id) throw new AppError('Sign in to Jira to use Handover.');
  return id;
}

const request = (payload) => ({
  // No person chosen means "my own handover".
  personId: payload?.personId,
  from: payload?.from,
  to: payload?.to,
});

define('getMe', async () => currentUser(asUser()));

define('getHandover', async (req) => {
  const me = accountIdOf(req);
  const { personId, from, to } = request(req.payload);
  return buildHandover(asUser(), { personId: personId || me, from, to });
});

define('getPlans', async (req) => {
  accountIdOf(req);
  return currentPlans(asUser());
});

define('savePlan', async (req) => {
  accountIdOf(req);
  const deps = asUser();
  const actor = await currentUser(deps);
  const plan = await savePlan(deps, req.payload?.plan, actor);
  return buildHandover(deps, { personId: plan.person.id, from: plan.from, to: plan.to });
});

define('removePlan', async (req) => {
  accountIdOf(req);
  const deps = asUser();
  const actor = await currentUser(deps);
  return { removed: await removePlan(deps, req.payload?.personId, actor) };
});

define('listSpaces', async () => listSpaces(asUser()));

define('publish', async (req) => {
  const me = accountIdOf(req);
  const deps = asUser();
  const spaceId = String(req.payload?.spaceId ?? '');
  if (!/^[0-9]{1,20}$/.test(spaceId)) throw new AppError('Choose a Confluence space for the handover page.');
  const { personId, from, to } = request(req.payload);
  const [pack, actor] = await Promise.all([buildHandover(deps, { personId: personId || me, from, to }), currentUser(deps)]);
  const report = buildReport(pack, { generatedBy: actor.name });
  const page = await publishPage(deps, { spaceId, ...report });
  return { ...page, items: pack.counts.total };
});

define('getIssueCover', async (req) => {
  const key = req.context?.extension?.issue?.key;
  if (!key) throw new AppError('This view must be opened from a Jira issue.');
  return issueCover(asUser(), key);
});

export const handler = resolver.getDefinitions();
