/** Publishes the handover as a Confluence page, with the current user's permissions. */

import { AppError } from './people.js';
import { rethrowIfConsentNeeded } from './graph.js';

export async function listSpaces({ confluence, route }) {
  let response;
  try {
    response = await confluence.request(route`/wiki/api/v2/spaces?limit=50&status=current&sort=name`);
  } catch (error) {
    rethrowIfConsentNeeded(error);
    // Confluence is optional: the app also installs on sites without it.
    return { available: false, spaces: [] };
  }
  if (!response.ok) return { available: false, spaces: [] };
  const body = await response.json();
  return {
    available: true,
    spaces: (body.results ?? []).map((s) => ({ id: String(s.id), key: s.key, name: s.name })),
  };
}

/**
 * Create the page. A page with the same title already existing is a real
 * outcome (the handover was published earlier), so the new page gets a time
 * suffix instead of overwriting what people may already have read.
 */
export async function publishPage({ confluence, route }, { spaceId, title, body }) {
  const create = (pageTitle) =>
    confluence.request(route`/wiki/api/v2/pages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ spaceId, status: 'current', title: pageTitle, body: { representation: 'storage', value: body } }),
    });

  let response = await create(title);
  if (response.status === 400) {
    const text = await response.text();
    if (/title/i.test(text) && /exist|same/i.test(text)) {
      const time = new Date().toISOString().slice(11, 16).replace(':', '');
      response = await create(`${title} (${time}Z)`.slice(0, 255));
    } else {
      throw new AppError('Confluence rejected the handover page.');
    }
  }
  if (response.status === 403 || response.status === 401) throw new AppError('You do not have permission to create pages in that space.');
  if (response.status === 404) throw new AppError('That Confluence space was not found.');
  if (!response.ok) throw new AppError(`Confluence returned an error creating the page (HTTP ${response.status}).`);

  const page = await response.json();
  const base = page._links?.base ?? '';
  const webui = page._links?.webui ?? '';
  return { id: String(page.id), title: page.title, url: base && webui ? `${base}${webui}` : null };
}
