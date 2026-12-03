/**
 * App storage (Forge KVS). One key per saved plan:
 *   plan:<accountId>   the current handover plan for that person
 *
 * A person has one plan at a time. Saving a new one replaces it, the way a
 * new out-of-office replaces the old one.
 */

import { kvs, WhereConditions } from '@forge/kvs';
import { isAccountId } from '../engine/items.js';

const PREFIX = 'plan:';
// KVS keys allow a limited alphabet; account ids contain ':'.
const planKey = (accountId) => `${PREFIX}${accountId.replace(/[^0-9a-zA-Z_-]/g, '_')}`;

function assertAccountId(accountId) {
  if (!isAccountId(accountId)) throw new Error('Invalid account id.');
}

export const store = {
  async getPlan(accountId) {
    assertAccountId(accountId);
    const plan = await kvs.get(planKey(accountId));
    return plan && typeof plan === 'object' ? plan : null;
  },

  async setPlan(accountId, plan) {
    assertAccountId(accountId);
    await kvs.set(planKey(accountId), plan);
  },

  async deletePlan(accountId) {
    assertAccountId(accountId);
    await kvs.delete(planKey(accountId));
  },

  /** Every saved plan, newest absence first. Bounded: at most 300 are read. */
  async listPlans() {
    const plans = [];
    let cursor;
    for (let page = 0; page < 3; page += 1) {
      let query = kvs.query().where('key', WhereConditions.beginsWith(PREFIX)).limit(100);
      if (cursor) query = query.cursor(cursor);
      const { results, nextCursor } = await query.getMany();
      for (const result of results) if (result.value && typeof result.value === 'object') plans.push(result.value);
      if (!nextCursor || results.length === 0) break;
      cursor = nextCursor;
    }
    return plans.sort((a, b) => String(b.from).localeCompare(String(a.from)));
  },
};
