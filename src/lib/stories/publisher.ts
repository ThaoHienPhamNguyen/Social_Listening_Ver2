/** Newspaper of an article: the URL's last two host labels, without "www." (vnexpress.net, tuoitre.vn). */
export function publisherOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '').split('.').slice(-2).join('.');
  } catch {
    return url;
  }
}
