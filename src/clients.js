/** Forge-bound dependencies. The only file besides store.js that imports Forge APIs for data access. */

import api, { getAppContext, route } from '@forge/api';
import { store } from './services/store.js';

/** The site this invocation is running for. */
function cloudId() {
  try {
    return getAppContext().installation?.contexts?.find((c) => c.cloudId)?.cloudId ?? null;
  } catch {
    return null;
  }
}

/**
 * Calls made with the current user's permissions. Handover has no other
 * mode: the Teamwork Graph answers only as a user, and a handover must never
 * show someone work they could not already open.
 */
export function asUser() {
  return {
    graph: {
      request: (query, variables, operationName) => api.asUser().requestTeamworkGraph(query, variables, operationName),
      cloudId,
    },
    jira: { request: (path, options) => api.asUser().requestJira(path, options) },
    confluence: { request: (path, options) => api.asUser().requestConfluence(path, options) },
    route,
    store,
  };
}
