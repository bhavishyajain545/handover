/**
 * Renders a handover pack as a Confluence page (storage format).
 *
 * Everything that came from Jira, a code host or a person is escaped; links
 * are emitted only for http(s) URLs.
 */

import { shortDay, parseDay } from './dates.js';

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    // Characters XML 1.0 does not allow make Confluence reject the whole page.
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
}

const LEVEL = {
  act: { label: 'Needs an owner', colour: 'Red' },
  watch: { label: 'Keep an eye on', colour: 'Yellow' },
  fyi: { label: 'Can wait', colour: 'Grey' },
};

function lozenge(level) {
  const { label, colour } = LEVEL[level] ?? LEVEL.fyi;
  return `<ac:structured-macro ac:name="status"><ac:parameter ac:name="title">${escapeHtml(label)}</ac:parameter><ac:parameter ac:name="colour">${colour}</ac:parameter></ac:structured-macro>`;
}

function link(item) {
  const label = escapeHtml(item.kind === 'work' ? `${item.ref}: ${item.title}` : item.title);
  return item.url && /^https?:\/\//i.test(item.url) ? `<a href="${escapeHtml(item.url)}">${label}</a>` : label;
}

function mention(person) {
  if (!person) return '<em>Nobody yet</em>';
  return person.id
    ? `<ac:link><ri:user ri:account-id="${escapeHtml(person.id)}" /></ac:link>`
    : escapeHtml(person.name);
}

function coverCell(item) {
  if (!item.needsCover) return '<em>Not needed</em>';
  if (!item.cover) return '<strong>Nobody yet</strong>';
  const state = item.coverSource === 'plan' ? 'confirmed' : 'suggested';
  const why = item.why.length ? `<br /><span style="color: #626f86;">${escapeHtml(item.why.join('. '))}.</span>` : '';
  return `${mention(item.cover)} (${state})${why}`;
}

function sectionTable(section) {
  const rows = section.items
    .map((item) => `<tr><td>${lozenge(item.level)}</td><td>${link(item)}<br /><span style="color: #626f86;">${escapeHtml(item.status)}</span></td><td>${escapeHtml(item.reason)}</td><td>${coverCell(item)}</td></tr>`)
    .join('');
  return `<h2>${escapeHtml(section.title)} (${section.items.length})</h2><table><tbody><tr><th>Urgency</th><th>Item</th><th>What happens if nobody picks it up</th><th>Cover</th></tr>${rows}</tbody></table>`;
}

/**
 * @returns {{title: string, body: string}}
 */
export function buildReport(pack, { generatedBy = null, now = Date.now() } = {}) {
  const from = shortDay(parseDay(pack.window.from), now);
  const to = shortDay(parseDay(pack.window.to), now);
  const title = `Handover: ${pack.person.name}, ${pack.window.from} to ${pack.window.to}`.slice(0, 250);

  const parts = [];
  parts.push(`<ac:structured-macro ac:name="info"><ac:rich-text-body><p><strong>${escapeHtml(pack.headline)}</strong></p><p>${mention(pack.person)} is away from ${escapeHtml(from)} to ${escapeHtml(to)} (${pack.window.days} ${pack.window.days === 1 ? 'day' : 'days'}).${pack.plan?.applies && pack.plan.note ? ` ${escapeHtml(pack.plan.note)}` : ''}</p></ac:rich-text-body></ac:structured-macro>`);

  if (pack.covers.length > 0) {
    const rows = pack.covers.map((c) => `<tr><td>${mention(c.person)}</td><td>${c.items}</td><td>${c.act}</td></tr>`).join('');
    parts.push(`<h2>Who is covering</h2><table><tbody><tr><th>Person</th><th>Items</th><th>Of which need an owner</th></tr>${rows}</tbody></table>`);
  }
  if (pack.counts.uncovered > 0) {
    parts.push(`<ac:structured-macro ac:name="warning"><ac:rich-text-body><p>${pack.counts.uncovered} ${pack.counts.uncovered === 1 ? 'item has' : 'items have'} no cover yet.</p></ac:rich-text-body></ac:structured-macro>`);
  }

  for (const section of pack.sections) parts.push(sectionTable(section));
  if (pack.sections.length === 0) parts.push('<p>Nothing in flight was found.</p>');

  const read = pack.sources.map((s) => `${escapeHtml(s.label)}: ${s.read ? s.count : 'could not be read'}`).join(' · ');
  const gaps = pack.dataGaps.length ? `<p><strong>Not included:</strong> ${pack.dataGaps.map(escapeHtml).join(' ')}</p>` : '';
  parts.push(`<hr /><p style="color: #626f86;">Built by Handover from the Atlassian Teamwork Graph on ${escapeHtml(new Date(now).toISOString().slice(0, 16).replace('T', ' '))} UTC${generatedBy ? ` by ${escapeHtml(generatedBy)}` : ''}. It lists only what that person has permission to see. Covers marked "suggested" have not been confirmed.</p><p style="color: #626f86;">${read}</p>${gaps}`);

  return { title, body: parts.join('') };
}
