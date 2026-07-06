import "server-only";

// Pull a title/caption out of a link a user pastes in chat (TikTok, YouTube,
// or any page with OGP tags), so a place mentioned only in a video caption
// still reaches the decision extractor instead of being ignored as plain text.

export type LinkPreview = { url: string; title?: string; description?: string };

const URL_RE = /(https?:\/\/[^\s]+)/;

export function firstUrl(text: string): string | null {
  const m = text.match(URL_RE);
  return m ? m[1].replace(/[)\].,、。]+$/, "") : null;
}

function isFetchableUrl(raw: string): URL | null {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return null;
  const host = u.hostname.toLowerCase();
  if (host === "localhost" || host.endsWith(".local")) return null;
  if (/^(127\.|10\.|192\.168\.|169\.254\.)/.test(host)) return null;
  if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(host)) return null;
  return u;
}

async function fetchJson(url: string): Promise<Record<string, unknown> | null> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) return null;
    return (await res.json()) as Record<string, unknown>;
  } catch {
    return null;
  }
}

async function fetchOEmbed(
  endpoint: string,
  targetUrl: string,
): Promise<LinkPreview | null> {
  const data = await fetchJson(`${endpoint}${encodeURIComponent(targetUrl)}`);
  const title = typeof data?.title === "string" ? data.title : undefined;
  const author = typeof data?.author_name === "string" ? data.author_name : undefined;
  if (!title && !author) return null;
  return { url: targetUrl, title, description: author ? `by ${author}` : undefined };
}

/** Best-effort OGP scrape: read only the first chunk of HTML (has <head>). */
async function fetchOgp(url: string): Promise<LinkPreview | null> {
  try {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(6000),
      headers: { "User-Agent": "Mozilla/5.0 (compatible; tabi-shiori-bot/1.0)" },
    });
    if (!res.ok || !res.body) return null;
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let html = "";
    while (html.length < 200_000) {
      const { done, value } = await reader.read();
      if (done) break;
      html += decoder.decode(value, { stream: true });
      if (/<\/head>/i.test(html)) break;
    }
    reader.cancel().catch(() => {});
    const title =
      html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i)?.[1] ??
      html.match(/<title>([^<]+)<\/title>/i)?.[1];
    const description = html.match(
      /<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']+)["']/i,
    )?.[1];
    if (!title && !description) return null;
    return { url, title: title?.trim(), description: description?.trim() };
  } catch {
    return null;
  }
}

/** Fetch a title/caption for a chat-pasted link. Null if it can't be read. */
export async function fetchLinkPreview(rawUrl: string): Promise<LinkPreview | null> {
  const u = isFetchableUrl(rawUrl);
  if (!u) return null;
  const host = u.hostname.replace(/^www\./, "");

  if (host.endsWith("tiktok.com")) {
    return (await fetchOEmbed("https://www.tiktok.com/oembed?url=", rawUrl)) ?? fetchOgp(rawUrl);
  }
  if (host === "youtube.com" || host === "youtu.be") {
    return (
      (await fetchOEmbed("https://www.youtube.com/oembed?format=json&url=", rawUrl)) ??
      fetchOgp(rawUrl)
    );
  }
  return fetchOgp(rawUrl);
}
