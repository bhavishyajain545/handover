/**
 * What happens to one item if its owner is away and nobody picks it up.
 *
 *   act    someone has to own this during the absence
 *   watch  someone should keep an eye on it
 *   fyi    it can wait until the person is back
 *
 * Every verdict carries the reason in plain words, because "high risk" with
 * no reason is not something a manager can act on.
 */

import { DAY_MS, daysBetween, inWindow, shortDay } from './dates.js';

export const LEVELS = ['act', 'watch', 'fyi'];
export const LEVEL_ORDER = { act: 0, watch: 1, fyi: 2 };

/** An absence this long stalls in-progress work enough that it needs an owner. */
export const STALL_DAYS = 5;
/** Work due within this many days of the return leaves no time to do it. */
export const TIGHT_RETURN_DAYS = 3;

const verdict = (level, reason, extra = {}) => ({ level, reason, ...extra });

function assessWork(item, window, now) {
  if (item.state === 'done') return null;
  const due = item.dueAt;
  if (due !== null && due < window.start && due < now) return verdict('act', `Already overdue (was due ${shortDay(due, now)}).`);
  if (inWindow(due, window)) return verdict('act', `Due ${shortDay(due, now)}, during the absence.`);
  // Due before they leave: theirs to finish, but it needs a cover if it slips.
  if (due !== null && due < window.start) return verdict('watch', `Due ${shortDay(due, now)}, before the absence starts; it needs a cover if it is not finished by then.`);
  const back = window.end + 1; // the first moment of the day they return
  if (due !== null && due >= back && due - back < TIGHT_RETURN_DAYS * DAY_MS) {
    const gap = daysBetween(back, due);
    const when = gap === 0 ? 'the day of the return' : gap === 1 ? 'the day after the return' : `${gap} days after the return`;
    return verdict('act', `Due ${shortDay(due, now)}, ${when}.`);
  }
  if (item.state === 'doing') {
    return window.days >= STALL_DAYS
      ? verdict('act', `In progress now; it would stand still for ${window.days} days.`)
      : verdict('watch', 'In progress now; a short pause is likely fine.');
  }
  if (due !== null) return verdict('fyi', `Not started; due ${shortDay(due, now)}, after the return.`);
  return verdict('fyi', 'Not started and no due date; it can wait.');
}

function assessPullRequest(item) {
  if (item.state === 'done') return null;
  if (item.state === 'draft') return verdict('fyi', 'Draft; nobody is waiting on it yet.');
  const approvals = item.reviewers.filter((r) => r.approval === 'APPROVED').length;
  const changes = item.reviewers.filter((r) => r.approval === 'NEEDSWORK').length;
  if (changes > 0) return verdict('act', 'A reviewer asked for changes; nobody would make them.');
  if (approvals > 0) return verdict('act', 'Approved and ready to merge; nobody would merge it.');
  if (item.reviewers.length === 0) return verdict('watch', 'Open with no reviewer; it would sit unreviewed.');
  return verdict('watch', 'Open and waiting for review; review comments would go unanswered.');
}

function assessReview(item) {
  if (item.state !== 'open') return null;
  if (item.myApproval === 'APPROVED') return null;
  const author = item.people.find((p) => p.role === 'author');
  const who = author?.name ?? 'The author';
  if (item.otherReviewers === 0) return verdict('act', `${who} is waiting on this review, and there is no other reviewer.`, { waiting: author ?? null });
  return verdict('act', `${who} is waiting on this review.`, { waiting: author ?? null });
}

function assessGoal(item, window, now) {
  if (item.state === 'done') return null;
  if (inWindow(item.dueAt, window)) return verdict('act', `Target date ${shortDay(item.dueAt, now)} falls during the absence.`);
  return window.days >= STALL_DAYS
    ? verdict('watch', 'Owner of this goal; status updates would stop.')
    : verdict('fyi', 'Owner of this goal; no update is due in so short an absence.');
}

function assessProject(item, window, now) {
  if (item.state === 'done') return null;
  if (item.state === 'paused') return verdict('fyi', 'Paused; nothing is expected to move.');
  if (item.state === 'risk') return verdict('act', `${item.status} and losing its owner for ${window.days} days.`);
  if (inWindow(item.dueAt, window)) return verdict('act', `Target date ${shortDay(item.dueAt, now)} falls during the absence.`);
  return window.days >= STALL_DAYS
    ? verdict('watch', 'Owner of this project; weekly updates would stop.')
    : verdict('fyi', 'Owner of this project; no update is due in so short an absence.');
}

function assessMeeting(item, window, now) {
  if (!inWindow(item.startAt ?? null, window)) return null;
  // Attending is not an obligation someone else inherits; organising is.
  if (!item.organiser) return null;
  const others = Math.max(0, item.attendeeCount - 1);
  if (others === 0) return null;
  return verdict('watch', `Organises this on ${shortDay(item.startAt, now)} for ${others} other ${others === 1 ? 'person' : 'people'}; it needs a host or a cancellation.`);
}

function assessPage(item) {
  if (item.state !== 'open') return null;
  return verdict('fyi', 'Wrote this page recently; questions about it would go unanswered.');
}

const RULES = {
  work: assessWork,
  pullRequest: assessPullRequest,
  review: assessReview,
  goal: assessGoal,
  project: assessProject,
  meeting: assessMeeting,
  page: assessPage,
};

/**
 * @returns {{level: 'act'|'watch'|'fyi', reason: string, waiting?: object|null} | null}
 *   null when the item needs no handover at all (finished, declined, not theirs to host).
 */
export function assessItem(item, window, now = Date.now()) {
  const rule = RULES[item?.kind];
  return rule ? rule(item, window, now) : null;
}
