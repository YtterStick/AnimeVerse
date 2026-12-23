/**
 * AniVerse Standalone Stream Proxy (Deno Deploy)
 * Zero-dependency non-AWS (Google Cloud) edge proxy for HLS playlists (.m3u8),
 * video segments (.ts / .m4s / .mp4), storyboards, and WebVTT/SRT subtitles.
 */

declare const Deno: {
  serve: (handler: (req: Request) => Response | Promise<Response>) => unknown;
};

const CHROME_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Safari/537.36";
const FIREFOX_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0";

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
  "Access-Control-Allow-Headers": "Range, Content-Type, Accept, Origin",
  "Access-Control-Expose-Headers":
    "Content-Length, Content-Range, Accept-Ranges, Content-Type, X-Proxy-Source",
};

function sanitizeRemoteUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (trimmed.startsWith("//")) {
    return `https:${trimmed.replace(/^\/+/, "//")}`;
  }
  return trimmed
    .replace(/^https?:\/{3,}/i, "https://")
    .replace(/^https:https:\/\//i, "https://")
    .replace(/^http:\/\//i, "https://");
}

function isBlockedHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (
    lower === "localhost" ||
    lower === "127.0.0.1" ||
    lower === "0.0.0.0" ||
    lower === "[::1]" ||
    lower.endsWith(".local") ||
    lower.endsWith(".internal")
  ) {
    return true;
  }
  if (
    /^10\./.test(lower) ||
    /^192\.168\./.test(lower) ||
    /^169\.254\./.test(lower) ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(lower)
  ) {
    return true;
  }
  return false;
}

function resolveUrl(url: string, base: string): string {
  const cleaned = sanitizeRemoteUrl(url);
  if (cleaned.startsWith("https://") || cleaned.startsWith("http://")) {
    return cleaned.replace(/^http:\/\//i, "https://");
  }
  try {
    return new URL(cleaned, base).toString();
  } catch {
    return cleaned;
  }
}

function stripWatermarkCues(vtt: string): string {
  const [header, ...blocks] = vtt.split(/\n{2,}/);
  const watermark = /\b(?:kaa\.lt|kickassanime|kaa\.to|animeheaven\.me)\b/i;
  const kept = blocks.filter((block) => {
    if (!block.includes("-->")) return true;
    const text = block
      .split("\n")
      .filter((line) => !line.includes("-->") && !/^\d+$/.test(line.trim()))
      .join(" ")
      .replace(/<[^>]+>/g, "")
      .trim();
    return !(text && watermark.test(text) && text.length < 40);
  });
  return [header, ...kept].join("\n\n").trimEnd() + "\n";
}

function ensureWebVtt(content: string): string {
  const normalized = content.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").trim();
  if (normalized.startsWith("WEBVTT")) {
    return stripWatermarkCues(normalized);
  }
  const vttBody = normalized
    .replace(
      /(\d{2}:\d{2}:\d{2}),(\d{3})\s*-->\s*(\d{2}:\d{2}:\d{2}),(\d{3})/g,
      "$1.$2 --> $3.$4"
    )
    .replace(/(\d{2}:\d{2}),(\d{3})\s*-->\s*(\d{2}:\d{2}),(\d{3})/g, "$1.$2 --> $3.$4");
  return stripWatermarkCues(`WEBVTT\n\n${vttBody}`);
}

function rewriteThumbnailVtt(
  content: string,
  parentUrl: string,
  proxyBaseUrl: string,
  referer?: string
): string {
  const parentBase = parentUrl.substring(0, parentUrl.lastIndexOf("/") + 1);
  return content.replace(/^([^\r\n]*?\.(?:jpg|jpeg|png|webp)[^\r\n]*?)$/gim, (line) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("WEBVTT") || trimmed.startsWith("NOTE")) return line;
    const [imgPart, hash] = trimmed.split("#");
    const absoluteImgUrl = imgPart.startsWith("http")
      ? imgPart
      : new URL(imgPart, parentBase).toString();
    let proxied = `${proxyBaseUrl}?url=${encodeURIComponent(absoluteImgUrl)}`;
    if (referer) {
      proxied += `&referer=${encodeURIComponent(referer)}`;
    }
    return hash ? `${proxied}#${hash}` : proxied;
  });
}

function rewriteM3U8(
  content: string,
  parentUrl: string,
  proxyBaseUrl: string,
  audioPref?: string,
  customReferer?: string,
  qualityPref?: string
): string {
  let rawLines = content.replace(/\r\n/g, "\n").split("\n");
  const parentBase = parentUrl.substring(0, parentUrl.lastIndexOf("/") + 1);

  if (audioPref === "eng" || audioPref === "jpn") {
    const audioLines = rawLines.filter((l) => l.trim().startsWith("#EXT-X-MEDIA:TYPE=AUDIO"));
    if (audioLines.length > 1) {
      const matcher =
        audioPref === "eng"
          ? /LANGUAGE="(?:en|eng|en-US|en-GB)"|NAME="[^"]*(?:English|Eng)[^"]*"/i
          : /LANGUAGE="(?:ja|jpn|ja-JP)"|NAME="[^"]*(?:Japanese|Jpn|Original)[^"]*"/i;

      const matchingAudio = audioLines.filter((l) => matcher.test(l));
      if (matchingAudio.length > 0) {
        rawLines = rawLines
          .filter((l) => {
            const t = l.trim();
            if (!t.startsWith("#EXT-X-MEDIA:TYPE=AUDIO")) return true;
            return matcher.test(t);
          })
          .map((l) => {
            const t = l.trim();
            if (!t.startsWith("#EXT-X-MEDIA:TYPE=AUDIO")) return l;
            const updated = t
              .replace(/,DEFAULT=(?:YES|NO)/gi, "")
              .replace(/,AUTOSELECT=(?:YES|NO)/gi, "");
            return updated.replace(
              /#EXT-X-MEDIA:TYPE=AUDIO/i,
              "#EXT-X-MEDIA:TYPE=AUDIO,DEFAULT=YES,AUTOSELECT=YES"
            );
          });
      }
    }
  }

  if (qualityPref) {
    const targetHeight = qualityPref.replace(/[^0-9]/g, "");
    if (targetHeight) {
      const hasMatch = rawLines.some(
        (l) =>
          l.startsWith("#EXT-X-STREAM-INF:") &&
          (l.includes(`x${targetHeight}`) || l.includes(`RESOLUTION=${targetHeight}`))
      );
      if (hasMatch) {
        const filteredLines: string[] = [];
        let skippingVariant = false;
        for (const line of rawLines) {
          const t = line.trim();
          if (t.startsWith("#EXT-X-STREAM-INF:")) {
            const matchesHeight =
              t.includes(`x${targetHeight}`) || t.includes(`RESOLUTION=${targetHeight}`);
            if (matchesHeight) {
              filteredLines.push(line);
              skippingVariant = false;
            } else {
              skippingVariant = true;
            }
          } else if (skippingVariant && !t.startsWith("#")) {
            skippingVariant = false;
          } else {
            filteredLines.push(line);
          }
        }
        rawLines = filteredLines;
      }
    }
  }

  const buildProxyLink = (targetUrl: string): string => {
    let link = `${proxyBaseUrl}?url=${encodeURIComponent(targetUrl)}`;
    if (customReferer) {
      link += `&referer=${encodeURIComponent(customReferer)}`;
    }
    return link;
  };

  return rawLines
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed) return line;
      if (trimmed.startsWith("#")) {
        return line.replace(/URI="([^"]+)"/g, (_match, uri) => {
          const absoluteUri = resolveUrl(uri, parentBase);
          return `URI="${buildProxyLink(absoluteUri)}"`;
        });
      }
      const absoluteUrl = resolveUrl(trimmed, parentBase);
      return buildProxyLink(absoluteUrl);
    })
    .join("\n");
}

function buildHeaderAttempts(
  targetUrl: URL,
  referer: string,
  rangeHeader?: string
): Array<Record<string, string>> {
  const refererOrigin = (() => {
    try {
      return new URL(referer).origin;
    } catch {
      return referer;
    }
  })();

  const baseRange: Record<string, string> = rangeHeader ? { Range: rangeHeader } : {};
  const extraHeaders: Record<string, string> = {};
  if (targetUrl.hostname.includes("animeheaven")) {
    const hexTokens = targetUrl.search.match(/([a-f0-9]{32})/g);
    if (hexTokens && hexTokens.length > 0) {
      extraHeaders["Cookie"] = `key=${hexTokens[hexTokens.length - 1]}`;
    }
  }

  const acceptHeaders: Record<string, string> = {
    Accept: "*/*",
    "Accept-Language": "en-US,en;q=0.9",
  };

  return [
    {
      Referer: referer,
      Origin: refererOrigin,
      "User-Agent": CHROME_UA,
      ...acceptHeaders,
      ...extraHeaders,
      ...baseRange,
    },
    {
      Referer: referer,
      "User-Agent": FIREFOX_UA,
      ...acceptHeaders,
      ...extraHeaders,
      ...baseRange,
    },
    {
      Referer: referer,
      "User-Agent": CHROME_UA,
      ...acceptHeaders,
      ...extraHeaders,
      ...baseRange,
    },
    {
      "User-Agent": CHROME_UA,
      ...acceptHeaders,
      ...extraHeaders,
      ...baseRange,
    },
  ];
}

function resolveDefaultReferer(targetUrl: URL, customReferer?: string): string {
  if (customReferer) return customReferer;
  const host = targetUrl.hostname.toLowerCase();
  if (host.includes("dramahot")) return "https://zokoanime.video/";
  if (host.includes("animeheaven")) return "https://animeheaven.me/";
  if (host.includes("krussdomi") || host.endsWith(".xyz")) return "https://krussdomi.com/";
  return `${targetUrl.origin}/`;
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: {
        ...CORS_HEADERS,
        "Access-Control-Max-Age": "86400",
      },
    });
  }

  if (req.method !== "GET" && req.method !== "HEAD") {
    return new Response("Method Not Allowed", {
      status: 405,
      headers: { ...CORS_HEADERS, "X-Proxy-Source": "deno-deploy" },
    });
  }

  try {
    const reqUrl = new URL(req.url);
    if (reqUrl.pathname !== "/" && reqUrl.pathname !== "/api/stream/proxy") {
      return new Response("Not Found", {
        status: 404,
        headers: { ...CORS_HEADERS, "X-Proxy-Source": "deno-deploy" },
      });
    }

    const rawUrl = reqUrl.searchParams.get("url");
    if (!rawUrl) {
      return new Response("AniVerse Deno Stream Proxy: Ready", {
        status: 200,
        headers: {
          ...CORS_HEADERS,
          "Content-Type": "text/plain; charset=utf-8",
          "X-Proxy-Source": "deno-deploy",
        },
      });
    }

    const audioPref = reqUrl.searchParams.get("audio") || undefined;
    const qualityPref = reqUrl.searchParams.get("quality") || undefined;
    const customReferer = reqUrl.searchParams.get("referer") || undefined;

    const url = sanitizeRemoteUrl(rawUrl);
    let targetUrl: URL;
    try {
      targetUrl = new URL(url);
    } catch {
      return new Response("Invalid target URL", {
        status: 400,
        headers: { ...CORS_HEADERS, "X-Proxy-Source": "deno-deploy" },
      });
    }

    if (
      (targetUrl.protocol !== "https:" && targetUrl.protocol !== "http:") ||
      isBlockedHost(targetUrl.hostname)
    ) {
      return new Response("Blocked target host", {
        status: 403,
        headers: { ...CORS_HEADERS, "X-Proxy-Source": "deno-deploy" },
      });
    }

    const proxyBaseUrl = `${reqUrl.origin}/api/stream/proxy`;
    const referer = resolveDefaultReferer(targetUrl, customReferer);
    const isSubtitle = /\.(vtt|srt|ass|ssa)(?:[?#]|$)/i.test(url);
    const isPlaylist =
      !isSubtitle &&
      !/\.(?:jpg|jpeg|png|webp|ts|m4s|mp4)(?:[?#]|$)/i.test(url) &&
      /(?:\.m3u8(?:[?#]|$)|\/playlist\/|\/manifest\/)/i.test(url);
    const isMp4 = /video\.mp4|\.mp4(?:[?#]|$)/i.test(url);

    let rangeHeader = req.headers.get("range") || undefined;
    if (isMp4 && !rangeHeader) {
      rangeHeader = "bytes=0-";
    }

    const attempts = buildHeaderAttempts(targetUrl, referer, rangeHeader);
    let lastStatus = 502;

    for (let i = 0; i < attempts.length; i++) {
      let upstream: Response;
      try {
        upstream = await fetch(url, {
          method: req.method,
          headers: attempts[i],
          redirect: "follow",
          signal: AbortSignal.timeout(15000),
        });
      } catch {
        if (i < attempts.length - 1) continue;
        return new Response("Upstream fetch failed", {
          status: 502,
          headers: { ...CORS_HEADERS, "X-Proxy-Source": "deno-deploy" },
        });
      }

      if (!upstream.ok) {
        lastStatus = upstream.status;
        await upstream.body?.cancel?.().catch(() => {});
        const retryable =
          upstream.status === 403 ||
          upstream.status === 404 ||
          upstream.status === 429 ||
          upstream.status >= 500;
        if (i < attempts.length - 1 && retryable) {
          continue;
        }
        return new Response("Upstream streaming source rejected request", {
          status: lastStatus,
          headers: {
            ...CORS_HEADERS,
            "X-Proxy-Source": "deno-deploy",
          },
        });
      }

      if (isSubtitle) {
        const rawText = await upstream.text();
        const isThumbVtt = /#xywh=|\.(?:jpg|jpeg|png|webp)/i.test(rawText);
        const body = isThumbVtt
          ? rewriteThumbnailVtt(rawText, url, proxyBaseUrl, referer)
          : ensureWebVtt(rawText);
        return new Response(req.method === "HEAD" ? null : body, {
          status: 200,
          headers: {
            ...CORS_HEADERS,
            "Content-Type": "text/vtt; charset=utf-8",
            "Cache-Control": "public, max-age=86400",
            "X-Proxy-Source": "deno-deploy",
          },
        });
      }

      if (isPlaylist) {
        const rawText = await upstream.text();
        const body = rewriteM3U8(
          rawText,
          url,
          proxyBaseUrl,
          audioPref,
          referer,
          qualityPref
        );
        return new Response(req.method === "HEAD" ? null : body, {
          status: 200,
          headers: {
            ...CORS_HEADERS,
            "Content-Type": "application/vnd.apple.mpegurl",
            "Cache-Control": "no-cache, no-store, must-revalidate",
            "X-Proxy-Source": "deno-deploy",
          },
        });
      }

      const upstreamType = upstream.headers.get("content-type") || "";
      const isImage =
        /\.(jpg|jpeg|png|webp)(?:[?#]|$)/i.test(url) || upstreamType.startsWith("image/");
      const contentType = isMp4
        ? "video/mp4"
        : isImage
          ? upstreamType.startsWith("image/")
            ? upstreamType
            : "image/jpeg"
          : upstreamType && !upstreamType.includes("image/")
            ? upstreamType
            : "video/mp2t";

      const resHeaders = new Headers(CORS_HEADERS);
      resHeaders.set("Content-Type", contentType);
      resHeaders.set("X-Proxy-Source", "deno-deploy");
      if (!isMp4) {
        resHeaders.set("Cache-Control", "public, max-age=86400, immutable");
      }
      const cl = upstream.headers.get("content-length");
      if (cl) resHeaders.set("Content-Length", cl);
      const cr = upstream.headers.get("content-range");
      if (cr) resHeaders.set("Content-Range", cr);
      const ar = upstream.headers.get("accept-ranges");
      if (ar) resHeaders.set("Accept-Ranges", ar);
      else if (isMp4) resHeaders.set("Accept-Ranges", "bytes");

      return new Response(req.method === "HEAD" ? null : upstream.body, {
        status: upstream.status,
        headers: resHeaders,
      });
    }

    return new Response("Failed to proxy streaming resource", {
      status: lastStatus,
      headers: { ...CORS_HEADERS, "X-Proxy-Source": "deno-deploy" },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Unknown error";
    return new Response(`Deno Streaming Proxy error: ${msg}`, {
      status: 502,
      headers: { ...CORS_HEADERS, "X-Proxy-Source": "deno-deploy" },
    });
  }
});
