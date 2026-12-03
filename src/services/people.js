/**
 * People, from Jira's user API. The graph says who is linked to what; Jira
 * says whether an account is a real, active person (teams also contain bots
 * and deactivated accounts, and neither can cover for anyone).
 */

import { isAccountId } from '../engine/items.js';
import { rethrowIfConsentNeeded } from './graph.js';

/** An error whose message is safe and useful to show to the user. */
export class AppError extends Error {
  constructor(message) {
    super(message);
    this.name = 'AppError';
  }
}

// Service accounts are often ordinary accounts with a telling name ("deploy-bot", "ci bot").
const BOT_NAME = /(^|[^a-z])bot($|[^a-z])/i;
const isPerson = (user) => user?.accountType === 'atlassian' && user?.active !== false && !BOT_NAME.test(user?.displayName ?? '');
const personOf = (user) => ({ id: user.accountId, name: user.displayName ?? 'Unnamed user' });

async function getJson({ jira }, path, what) {
  let response;
  try {
    response = await jira.request(path);
  } catch (error) {
    rethrowIfConsentNeeded(error);
    throw new AppError(`${what} could not be read from Jira.`);
  }
  if (response.ok) return response.json();
  if (response.status === 404) return null;
  if (response.status === 401 || response.status === 403) throw new AppError(`You do not have permission to read ${what.toLowerCase()}.`);
  if (response.status === 429) throw new AppError('Jira is rate-limiting requests. Try again in a minute.');
  throw new AppError(`${what} could not be read from Jira (HTTP ${response.status}).`);
}

export async function currentUser(deps) {
  const me = await getJson(deps, deps.route`/rest/api/3/myself`, 'Your profile');
  if (!me?.accountId) throw new AppError('Your profile could not be read from Jira.');
  return personOf(me);
}

export async function findPerson(deps, accountId) {
  if (!isAccountId(accountId)) return null;
  const user = await getJson(deps, deps.route`/rest/api/3/user?accountId=${accountId}`, 'That person');
  return user?.accountId ? { ...personOf(user), isPerson: isPerson(user) } : null;
}

/**
 * Who does "Priya", "priya@example.com", an account id or "me" mean?
 * An agent passes whatever the user typed, so an ambiguous name is answered
 * with the choices rather than a guess.
 */
export async function resolvePerson(deps, text) {
  const wanted = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (!wanted || /^(me|myself|i)$/i.test(wanted)) return currentUser(deps);
  if (wanted.length > 120) throw new AppError('That name is too long to search for.');
  if (isAccountId(wanted) && /[0-9]/.test(wanted) && wanted.length >= 20) {
    const person = await findPerson(deps, wanted);
    if (person) return { id: person.id, name: person.name };
  }
  const found = await getJson(deps, deps.route`/rest/api/3/user/search?query=${wanted}&maxResults=20`, 'People');
  const people = (Array.isArray(found) ? found : []).filter(isPerson).map(personOf);
  const exact = people.filter((p) => p.name.toLowerCase() === wanted.toLowerCase());
  if (exact.length === 1) return exact[0];
  if (people.length === 1) return people[0];
  if (people.length === 0) throw new AppError(`Nobody called "${wanted}" was found on this site.`);
  throw new AppError(`"${wanted}" matches ${people.length} people: ${people.slice(0, 6).map((p) => p.name).join(', ')}. Say which one.`);
}

/**
 * Which of these accounts are real, active people.
 * @returns {Promise<Map<string, string>|null>} account id -> display name, or null when Jira could not say.
 */
export async function activePeople(deps, accountIds) {
  const ids = [...new Set(accountIds.filter(isAccountId))].slice(0, 100);
  const out = new Map();
  if (ids.length === 0) return out;
  const params = new URLSearchParams();
  for (const id of ids) params.append('accountId', id);
  params.append('maxResults', '100');
  try {
    const body = await getJson(deps, deps.route`/rest/api/3/user/bulk?${params}`, 'People');
    for (const user of body?.values ?? []) if (isPerson(user)) out.set(user.accountId, user.displayName ?? 'Unnamed user');
    return out;
  } catch (error) {
    rethrowIfConsentNeeded(error);
    return null;
  }
}

const ISSUE_KEY = /^[A-Z][A-Z0-9_]{1,19}-[1-9][0-9]{0,9}$/;
export const isIssueKey = (key) => typeof key === 'string' && ISSUE_KEY.test(key);

/** The assignee of an issue the current user can see. */
export async function issueAssignee(deps, issueKey) {
  if (!isIssueKey(issueKey)) throw new AppError('Give a Jira issue key such as OPS-123.');
  const issue = await getJson(deps, deps.route`/rest/api/3/issue/${issueKey}?fields=assignee,summary`, `Issue ${issueKey}`);
  if (!issue) throw new AppError(`Issue ${issueKey} was not found, or you do not have permission to see it.`);
  const assignee = issue.fields?.assignee;
  return { key: issue.key, summary: issue.fields?.summary ?? '', assignee: assignee?.accountId ? personOf(assignee) : null };
}
