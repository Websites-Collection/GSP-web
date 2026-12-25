// POST /api/contact: validates the brief request form and emails it to the team
// through Resend. The page sends JSON from the same origin.
//
// Needs one Worker secret, RESEND_API_KEY (a Resend key that can send from
// solutionspartner.org). Without it the endpoint answers 503 and the page shows
// a fallback message with the email address.

const TO = "info@solutionspartner.org";
const FROM = "GSP Website <website@solutionspartner.org>";
const ALLOWED_ORIGINS = new Set(["https://solutionspartner.org"]);

const MAX_BODY = 16 * 1024;
const LIMITS = { name: 120, email: 254, vertical: 80, territory: 80, message: 4000 };
const EMAIL_RE = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]{2,}$/;

const BASE_HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
};

function reply(status, body, extra) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...BASE_HEADERS, ...extra },
  });
}

function fail(status, error, extra) {
  return reply(status, { ok: false, error }, extra);
}

// Collapses whitespace and drops control characters (keeps newlines out of subjects).
function oneLine(value) {
  return String(value).replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();
}

// Keeps line breaks in the message but drops other control characters.
function multiLine(value) {
  return String(value)
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "")
    .trim();
}

export async function handleContact(request, env) {
  if (request.method !== "POST") {
    return fail(405, "Method not allowed.", { Allow: "POST" });
  }

  const origin = request.headers.get("Origin");
  if (!origin || !ALLOWED_ORIGINS.has(origin)) {
    return fail(403, "Forbidden.");
  }

  if (!(request.headers.get("Content-Type") || "").toLowerCase().startsWith("application/json")) {
    return fail(415, "Send the form as JSON.");
  }

  if (env.CONTACT_LIMITER) {
    const key = request.headers.get("CF-Connecting-IP") || "unknown";
    const { success } = await env.CONTACT_LIMITER.limit({ key });
    if (!success) return fail(429, "Too many requests. Please try again in a minute.");
  }

  const raw = await request.text();
  if (raw.length > MAX_BODY) return fail(413, "That message is too long.");

  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    return fail(400, "Invalid request.");
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return fail(400, "Invalid request.");
  }

  // Honeypot: real visitors never fill this field. Pretend it worked.
  if (typeof data.website === "string" && data.website.trim() !== "") {
    return reply(200, { ok: true });
  }

  const name = oneLine(data.name ?? "");
  const email = oneLine(data.email ?? "");
  const vertical = oneLine(data.vertical ?? "");
  const territory = oneLine(data.territory ?? "");
  const message = multiLine(data.message ?? "");

  if (!name || !email || !message) return fail(400, "Please fill in your name, email and message.");
  if (
    name.length > LIMITS.name ||
    email.length > LIMITS.email ||
    vertical.length > LIMITS.vertical ||
    territory.length > LIMITS.territory ||
    message.length > LIMITS.message
  ) {
    return fail(400, "One of the fields is too long.");
  }
  if (!EMAIL_RE.test(email)) return fail(400, "Please enter a valid email address.");

  if (!env.RESEND_API_KEY) return fail(503, "The form is not available right now.");

  const subject = oneLine(
    `New brief request: ${name}${vertical ? " - " + vertical : ""}${territory ? " (" + territory + ")" : ""}`,
  ).slice(0, 200);

  const text = [
    "New intelligence brief request from the website.",
    "",
    `Name: ${name}`,
    `Email: ${email}`,
    `Vertical: ${vertical || "-"}`,
    `Territory: ${territory || "-"}`,
    "",
    "Pipeline today:",
    message,
    "",
    `Sent from solutionspartner.org on ${new Date().toISOString()}.`,
  ].join("\n");

  let response;
  try {
    response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY}`,
        "Content-Type": "application/json",
        "Idempotency-Key": crypto.randomUUID(),
      },
      body: JSON.stringify({ from: FROM, to: [TO], reply_to: email, subject, text }),
    });
  } catch {
    return fail(502, "We could not send your message. Please try again.");
  }

  if (!response.ok) {
    console.error("Resend rejected the contact email", response.status);
    return fail(502, "We could not send your message. Please try again.");
  }
  return reply(200, { ok: true });
}
