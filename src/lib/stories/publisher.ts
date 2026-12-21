// Second-level suffixes under which the paper's own name is one label further
// left (dantri.com.vn, not com.vn).
const SECOND_LEVEL = new Set(['com', 'net', 'org', 'gov', 'edu']);

// Papers that publish under more than one domain, mapped to one name.
const ALIASES: Record<string, string> = { 'zingnews.vn': 'znews.vn' };

/** Newspaper of an article: its registrable domain without "www." (vnexpress.net, dantri.com.vn). */
export function publisherOf(url: string): string {
  try {
    const labels = new URL(url).hostname.replace(/^www\./, '').split('.');
    const keep = labels.length >= 3 && SECOND_LEVEL.has(labels[labels.length - 2]) ? 3 : 2;
    const domain = labels.slice(-keep).join('.');
    return ALIASES[domain] ?? domain;
  } catch {
    return url;
  }
}
