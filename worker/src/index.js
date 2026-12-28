// Cloudflare Worker that serves the GSP site with its files embedded in the script.
//
// Why: the site is a single static page plus a few media files. Embedding them
// means a deploy is one script upload (no separate asset-upload step), so it works
// from any environment that can reach the Cloudflare API.
//
// To publish another file, import it below and add it to ASSETS. The `rules` in
// wrangler.jsonc decide how each import is bundled (text or binary).

import { handleContact } from "./contact.js";
import indexHtml from "../../index.html";
import notFoundHtml from "../../404.html";
import privacyHtml from "../../privacy.html";
import cookiesHtml from "../../cookies.html";
import robotsTxt from "../../robots.txt";
import sitemapXml from "../../sitemap.xml";
import ogImage from "../../public/images/og-image.jpg";
import faviconSvg from "../../public/images/favicon.svg";
import favicon48 from "../../public/images/favicon-48x48.png";
import appleTouchIcon from "../../public/images/apple-touch-icon.png";
import llmsTxt from "../../llms.txt";
import stage01 from "../../public/videos/stage-01-prospect-map.mp4";
import stage02 from "../../public/videos/stage-02-campaign.mp4";
import stage03 from "../../public/videos/stage-03-funnel.mp4";
import stage04 from "../../public/videos/stage-04-calendar.mp4";
import territoryNyc from "../../public/videos/territory-nyc.mp4";

const REVALIDATE = "public, max-age=0, must-revalidate";
const MEDIA_CACHE = "public, max-age=86400";

// path -> { body, type, cache }. A string body is text; an ArrayBuffer is binary.
const ASSETS = new Map([
  ["/", { body: indexHtml, type: "text/html; charset=utf-8", cache: REVALIDATE }],
  ["/privacy", { body: privacyHtml, type: "text/html; charset=utf-8", cache: REVALIDATE }],
  ["/cookies", { body: cookiesHtml, type: "text/html; charset=utf-8", cache: REVALIDATE }],
  ["/robots.txt", { body: robotsTxt, type: "text/plain; charset=utf-8", cache: REVALIDATE }],
  ["/sitemap.xml", { body: sitemapXml, type: "application/xml; charset=utf-8", cache: REVALIDATE }],
  ["/llms.txt", { body: llmsTxt, type: "text/plain; charset=utf-8", cache: REVALIDATE }],
  ["/favicon.svg", { body: faviconSvg, type: "image/svg+xml", cache: MEDIA_CACHE }],
  ["/favicon-48x48.png", { body: favicon48, type: "image/png", cache: MEDIA_CACHE }],
  ["/favicon.ico", { body: favicon48, type: "image/png", cache: MEDIA_CACHE }],
  ["/apple-touch-icon.png", { body: appleTouchIcon, type: "image/png", cache: MEDIA_CACHE }],
  ["/public/images/og-image.jpg", { body: ogImage, type: "image/jpeg", cache: MEDIA_CACHE }],
  ["/public/videos/stage-01-prospect-map.mp4", { body: stage01, type: "video/mp4", cache: MEDIA_CACHE }],
  ["/public/videos/stage-02-campaign.mp4", { body: stage02, type: "video/mp4", cache: MEDIA_CACHE }],
  ["/public/videos/stage-03-funnel.mp4", { body: stage03, type: "video/mp4", cache: MEDIA_CACHE }],
  ["/public/videos/stage-04-calendar.mp4", { body: stage04, type: "video/mp4", cache: MEDIA_CACHE }],
  ["/public/videos/territory-nyc.mp4", { body: territoryNyc, type: "video/mp4", cache: MEDIA_CACHE }],
]);

// The first four match the headers the previous deployment of this Worker set on
// every response (its _headers rules); X-Frame-Options is new.
// www.solutionspartner.org redirects to the bare domain, keeping the path and query.
const CANONICAL_HOST = "solutionspartner.org";
const WWW_HOST = "www." + CANONICAL_HOST;

const SECURITY_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "geolocation=(), microphone=(), camera=()",
  "Strict-Transport-Security": "max-age=31536000",
  "X-Frame-Options": "SAMEORIGIN",
};

function withHeaders(headers) {
  return { ...SECURITY_HEADERS, ...headers };
}

// Parses a single "bytes=start-end" range. Returns null when absent or unsupported,
// "invalid" when it cannot be satisfied.
function parseRange(header, size) {
  if (!header) return null;
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!m || (m[1] === "" && m[2] === "")) return null;
  let start;
  let end;
  if (m[1] === "") {
    const suffix = Number(m[2]);
    if (suffix === 0) return "invalid";
    start = Math.max(size - suffix, 0);
    end = size - 1;
  } else {
    start = Number(m[1]);
    end = m[2] === "" ? size - 1 : Math.min(Number(m[2]), size - 1);
  }
  if (start >= size || start > end) return "invalid";
  return { start, end };
}

function serveAsset(request, asset) {
  const isBinary = typeof asset.body !== "string";
  const headers = {
    "Content-Type": asset.type,
    "Cache-Control": asset.cache,
  };
  const head = request.method === "HEAD";

  if (!isBinary) {
    return new Response(head ? null : asset.body, { headers: withHeaders(headers) });
  }

  const size = asset.body.byteLength;
  headers["Accept-Ranges"] = "bytes";
  const range = parseRange(request.headers.get("Range"), size);

  if (range === "invalid") {
    return new Response(null, {
      status: 416,
      headers: withHeaders({ "Content-Range": `bytes */${size}` }),
    });
  }
  if (range) {
    const { start, end } = range;
    headers["Content-Range"] = `bytes ${start}-${end}/${size}`;
    headers["Content-Length"] = String(end - start + 1);
    return new Response(head ? null : asset.body.slice(start, end + 1), {
      status: 206,
      headers: withHeaders(headers),
    });
  }
  headers["Content-Length"] = String(size);
  return new Response(head ? null : asset.body, { headers: withHeaders(headers) });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.hostname === WWW_HOST) {
      const safe = request.method === "GET" || request.method === "HEAD";
      return new Response(null, {
        status: safe ? 301 : 308,
        headers: withHeaders({
          Location: `https://${CANONICAL_HOST}${url.pathname}${url.search}`,
        }),
      });
    }

    if (url.pathname === "/api/contact") return handleContact(request, env);

    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response("Method Not Allowed", {
        status: 405,
        headers: withHeaders({ Allow: "GET, HEAD" }),
      });
    }

    let path = url.pathname;
    try {
      path = decodeURIComponent(path);
    } catch {
      return new Response("Bad Request", { status: 400, headers: withHeaders({}) });
    }

    // /index.html and /index.htm are the same page as "/".
    if (path === "/index.html" || path === "/index.htm") {
      return new Response(null, {
        status: 301,
        headers: withHeaders({ Location: "/" + url.search }),
      });
    }
    if (path.length > 1 && path.endsWith("/")) path = path.slice(0, -1);

    const asset = ASSETS.get(path);
    if (asset) return serveAsset(request, asset);

    return new Response(request.method === "HEAD" ? null : notFoundHtml, {
      status: 404,
      headers: withHeaders({
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "public, max-age=300",
      }),
    });
  },
};
