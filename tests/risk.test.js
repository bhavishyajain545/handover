import test from 'node:test';
import assert from 'node:assert/strict';

import { assessItem } from '../src/engine/risk.js';
import { resolveWindow } from '../src/engine/dates.js';
import { workItemFrom, authoredPullRequestFrom, reviewRequestFrom, goalFrom, projectFrom, pageFrom, meetingFrom } from '../src/engine/items.js';
import { NOW, PRIYA, SAM, LEE, user, workNode, prNode, goalNode, projectNode, pageNode, meetingNode } from './fixtures.js';

const twoWeeks = resolveWindow({ from: '2026-12-08', to: '2026-12-19' }, NOW).window;
const twoDays = resolveWindow({ from: '2026-12-08', to: '2026-12-09' }, NOW).window;
const todo = { name: 'To Do', statusCategory: { key: 'new' } };
const work = (over, window = twoWeeks) => assessItem(workItemFrom(workNode(over)), window, NOW);

test('finished work needs no handover', () => {
  assert.equal(work({ status: { name: 'Done', statusCategory: { key: 'done' } } }), null);
});

test('work due during the absence needs an owner', () => {
  const v = work({ status: todo, dueAt: '2026-12-10' });
  assert.equal(v.level, 'act');
  assert.match(v.reason, /Due 10 Dec, during the absence/);
});

test('overdue work needs an owner', () => {
  const v = work({ status: todo, dueAt: '2026-11-30' });
  assert.equal(v.level, 'act');
  assert.match(v.reason, /Already overdue \(was due 30 Nov\)/);
});

test('work due before the absence starts is watched, in case it slips', () => {
  const v = work({ status: todo, dueAt: '2026-12-07' });
  assert.equal(v.level, 'watch');
  assert.match(v.reason, /Due 7 Dec, before the absence starts/);
});

test('work due right after the return needs an owner, because there is no time left to do it', () => {
  assert.match(work({ status: todo, dueAt: '2026-12-20' }).reason, /Due 20 Dec, the day of the return/);
  assert.match(work({ status: todo, dueAt: '2026-12-21' }).reason, /the day after the return/);
  const v = work({ status: todo, dueAt: '2026-12-22' });
  assert.equal(v.level, 'act');
  assert.match(v.reason, /2 days after the return/);
  assert.equal(work({ status: todo, dueAt: '2026-12-23' }).level, 'fyi');
});

test('in-progress work stalls in a long absence but survives a short one', () => {
  assert.equal(work({}).level, 'act');
  assert.match(work({}).reason, /stand still for 12 days/);
  assert.equal(work({}, twoDays).level, 'watch');
});

test('work that has not started and has no date can wait', () => {
  const v = work({ status: todo });
  assert.equal(v.level, 'fyi');
  assert.match(v.reason, /can wait/);
});

test('an approved pull request needs someone to merge it', () => {
  const pr = (over) => assessItem(authoredPullRequestFrom(prNode(over)), twoWeeks, NOW);
  assert.match(pr({ reviewers: [{ approvalStatus: 'APPROVED', user: user(SAM, 'Sam') }] }).reason, /ready to merge/);
  assert.equal(pr({ reviewers: [{ approvalStatus: 'APPROVED', user: user(SAM, 'Sam') }] }).level, 'act');
  // A request for changes outranks an approval: the work is not finished.
  assert.match(pr({ reviewers: [{ approvalStatus: 'APPROVED', user: user(SAM, 'Sam') }, { approvalStatus: 'NEEDSWORK', user: user(LEE, 'Lee') }] }).reason, /asked for changes/);
  assert.equal(pr({ reviewers: [{ approvalStatus: 'UNAPPROVED', user: user(SAM, 'Sam') }] }).level, 'watch');
  assert.match(pr({}).reason, /no reviewer/);
  assert.equal(pr({ status: 'DRAFT' }).level, 'fyi');
  assert.equal(pr({ status: 'MERGED' }), null);
  assert.equal(pr({ status: 'DECLINED' }), null);
});

test('a review they owe names the person who is waiting', () => {
  const node = (reviewers) => prNode({ author: user(SAM, 'Sam Okafor'), reviewers });
  const only = assessItem(reviewRequestFrom(node([{ approvalStatus: 'UNAPPROVED', user: user(PRIYA, 'Priya') }]), PRIYA), twoWeeks, NOW);
  assert.equal(only.level, 'act');
  assert.match(only.reason, /Sam Okafor is waiting on this review, and there is no other reviewer/);
  assert.deepEqual(only.waiting, { id: SAM, name: 'Sam Okafor', role: 'author' });

  const shared = assessItem(reviewRequestFrom(node([{ approvalStatus: 'UNAPPROVED', user: user(PRIYA, 'Priya') }, { approvalStatus: 'UNAPPROVED', user: user(LEE, 'Lee') }]), PRIYA), twoWeeks, NOW);
  assert.equal(shared.reason, 'Sam Okafor is waiting on this review.');

  // Already approved, or already merged: nobody is waiting.
  assert.equal(assessItem(reviewRequestFrom(node([{ approvalStatus: 'APPROVED', user: user(PRIYA, 'Priya') }]), PRIYA), twoWeeks, NOW), null);
  assert.equal(assessItem(reviewRequestFrom({ ...node([]), status: 'MERGED' }, PRIYA), twoWeeks, NOW), null);
});

test('goals and projects need an acting owner in a long absence', () => {
  assert.equal(assessItem(goalFrom(goalNode()), twoWeeks, NOW).level, 'watch');
  assert.equal(assessItem(goalFrom(goalNode()), twoDays, NOW).level, 'fyi');
  assert.equal(assessItem(goalFrom(goalNode({ dueDateEndedAt: '2026-12-15' })), twoWeeks, NOW).level, 'act');
  assert.equal(assessItem(goalFrom(goalNode({ archived: true })), twoWeeks, NOW), null);

  assert.equal(assessItem(projectFrom(projectNode()), twoWeeks, NOW).level, 'watch');
  const risky = assessItem(projectFrom(projectNode({ state: 'AT_RISK' })), twoDays, NOW);
  assert.equal(risky.level, 'act');
  assert.match(risky.reason, /At risk and losing its owner for 2 days/);
  assert.equal(assessItem(projectFrom(projectNode({ state: 'PAUSED' })), twoWeeks, NOW).level, 'fyi');
  assert.equal(assessItem(projectFrom(projectNode({ state: 'DONE' })), twoWeeks, NOW), null);
});

test('only meetings they organise, inside the absence, with other people, need a host', () => {
  const v = assessItem(meetingFrom(meetingNode(), PRIYA), twoWeeks, NOW);
  assert.equal(v.level, 'watch');
  assert.match(v.reason, /Organises this on 10 Dec for 3 other people/);
  assert.equal(assessItem(meetingFrom(meetingNode({ creator: user(SAM, 'Sam') }), PRIYA), twoWeeks, NOW), null);
  assert.equal(assessItem(meetingFrom(meetingNode({ startedAt: '2026-12-21T10:00:00Z' }), PRIYA), twoWeeks, NOW), null);
  assert.equal(assessItem(meetingFrom(meetingNode({ attendeeCount: 1, attendees: [] }), PRIYA), twoWeeks, NOW), null);
});

test('recent pages are for information; unknown kinds are ignored', () => {
  assert.equal(assessItem(pageFrom(pageNode()), twoWeeks, NOW).level, 'fyi');
  assert.equal(assessItem(pageFrom(pageNode({ status: 'TRASHED' })), twoWeeks, NOW), null);
  assert.equal(assessItem({ kind: 'mystery' }, twoWeeks, NOW), null);
  assert.equal(assessItem(null, twoWeeks, NOW), null);
});
