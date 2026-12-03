/**
 * A saved handover plan: who is away, when, and who covers what.
 *
 * A plan stores people, dates and item references only. It never stores an
 * item's title or content, so reading a plan cannot reveal work the reader
 * has no permission to see.
 */

import { resolveWindow, parseDay, DAY_MS } from './dates.js';
import { isAccountId } from './items.js';

export const MAX_COVERS = 200;
export const MAX_NOTE = 500;
const MAX_REF = 400;
const MAX_NAME = 120;

function personOf(value) {
  if (!value || typeof value !== 'object' || !isAccountId(value.id)) return null;
  const name = typeof value.name === 'string' ? value.name.replace(/\s+/g, ' ').trim().slice(0, MAX_NAME) : '';
  return { id: value.id, name: name || 'Unnamed user' };
}

/**
 * Check a plan that came from a form or an agent.
 * @returns {{ok: true, plan: object} | {ok: false, errors: string[]}}
 */
export function validatePlan(input, now = Date.now()) {
  const errors = [];
  const person = personOf(input?.person);
  if (!person) errors.push('Choose the person who will be away.');

  const resolved = resolveWindow({ from: input?.from, to: input?.to }, now);
  if (!resolved.ok) errors.push(resolved.error);

  let defaultCover = null;
  if (input?.defaultCover) {
    defaultCover = personOf(input.defaultCover);
    if (!defaultCover) errors.push('The default cover is not a valid person.');
    else if (person && defaultCover.id === person.id) errors.push('A person cannot cover for themselves.');
  }

  const covers = {};
  const entries = input?.covers && typeof input.covers === 'object' && !Array.isArray(input.covers) ? Object.entries(input.covers) : [];
  if (entries.length > MAX_COVERS) errors.push(`A plan can name a cover for at most ${MAX_COVERS} items.`);
  for (const [ref, value] of entries.slice(0, MAX_COVERS)) {
    if (typeof ref !== 'string' || ref.length === 0 || ref.length > MAX_REF) {
      errors.push('One of the items in the plan has an invalid reference.');
      continue;
    }
    const cover = personOf(value);
    if (!cover) {
      errors.push(`The cover for ${ref.slice(0, 60)} is not a valid person.`);
      continue;
    }
    if (person && cover.id === person.id) {
      errors.push('A person cannot cover for themselves.');
      continue;
    }
    covers[ref] = cover;
  }

  const note = typeof input?.note === 'string' ? input.note.trim() : '';
  if (note.length > MAX_NOTE) errors.push(`The note can be at most ${MAX_NOTE} characters.`);

  if (errors.length > 0) return { ok: false, errors: [...new Set(errors)] };
  return { ok: true, plan: { person, from: resolved.window.from, to: resolved.window.to, defaultCover, covers, note } };
}

/** 'upcoming' | 'active' | 'ended', by calendar day in UTC. */
export function planStatus(plan, now = Date.now()) {
  const start = parseDay(plan?.from);
  const last = parseDay(plan?.to);
  if (start === null || last === null) return 'ended';
  if (now < start) return 'upcoming';
  return now <= last + DAY_MS - 1 ? 'active' : 'ended';
}

/** Who covers this item under the plan: the named cover, else the default, else nobody. */
export function coverFor(plan, ref) {
  if (!plan) return null;
  const named = plan.covers && Object.prototype.hasOwnProperty.call(plan.covers, ref) ? plan.covers[ref] : null;
  return named ?? plan.defaultCover ?? null;
}

/** What other people may see of a plan: the out-of-office facts, not the item list. */
export function planSummary(plan, now = Date.now()) {
  return {
    person: plan.person,
    from: plan.from,
    to: plan.to,
    status: planStatus(plan, now),
    defaultCover: plan.defaultCover ?? null,
    itemsWithNamedCover: Object.keys(plan.covers ?? {}).length,
    note: plan.note ?? '',
    updatedBy: plan.updatedBy ?? null,
    updatedAt: plan.updatedAt ?? null,
  };
}

/** Who may change or remove a plan: the person it is about, or whoever saved it. */
export function canChangePlan(plan, accountId) {
  if (!plan || !accountId) return false;
  return plan.person?.id === accountId || plan.createdBy?.id === accountId;
}
