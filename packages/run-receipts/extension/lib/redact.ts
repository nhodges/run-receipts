// Pattern-based credential scrubbing. Receipts are meant to be shared, so every string that reaches a
// receipt, transcript or live snapshot goes through redact() before it is shortened or rendered.

const SECRET_WORD = String.raw`(?:password|passwd|pwd|passphrase|secret|token|api[_-]?key|access[_-]?key|private[_-]?key|client[_-]?secret|credentials?|auth[_-]?token|session[_-]?key|signing[_-]?key)`;

interface Rule {
  re: RegExp;
  /** Keep capture group 1 (the label) and redact only the value after it. */
  keep?: boolean;
  /** Text to put back after the marker. */
  tail?: string;
}

const RULES: Rule[] = [
  // Private keys, including ones cut off before their END line.
  { re: /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g },
  // Provider token formats.
  { re: /\b(?:sk|pk|rk)-(?:live|test|proj|ant)?[-_A-Za-z0-9]{16,}\b/g },
  { re: /\b(?:sk|pk|rk)_(?:live|test)_[A-Za-z0-9]{10,}\b/g },
  { re: /\bwhsec_[A-Za-z0-9]{16,}\b/g },
  { re: /\bgh[pousr]_[A-Za-z0-9]{20,}\b/g },
  { re: /\bgithub_pat_[A-Za-z0-9_]{20,}\b/g },
  { re: /\bglpat-[A-Za-z0-9_-]{20,}\b/g },
  { re: /\bnpm_[A-Za-z0-9]{30,}\b/g },
  { re: /\bxox[abprs]-[A-Za-z0-9-]{10,}\b/g },
  { re: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g },
  { re: /\bAIza[0-9A-Za-z_-]{30,}\b/g },
  { re: /\bya29\.[0-9A-Za-z_-]{20,}/g },
  { re: /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g },
  // Credentials inside URLs: user:pass@host, and sensitive query parameters.
  { re: /(\b[a-z][a-z0-9+.-]*:\/\/)[^\s/?#@:]+:[^\s/?#@]+@/gi, keep: true, tail: "@" },
  // A token used as the whole userinfo (https://<token>@github.com/...). Short names such as git@ are kept.
  { re: /(\b[a-z][a-z0-9+.-]*:\/\/)[^\s/?#@:]{16,}@/gi, keep: true, tail: "@" },
  { re: /([?&](?:access_token|refresh_token|id_token|token|key|api_key|apikey|sig|signature|password|secret|client_secret|code|x-amz-signature|x-amz-credential|x-amz-security-token|x-goog-signature|x-goog-credential)=)[^&\s#"'<>]+/gi, keep: true },
  // Authorization headers.
  { re: /(bearer\s+)[A-Za-z0-9._~+/=-]{12,}/gi, keep: true },
  { re: /(basic\s+)[A-Za-z0-9+/]{8,}={0,2}/gi, keep: true },
  // Authorization with other schemes (Token, ApiKey, Digest, ...) or a bare opaque value.
  { re: /(\bauthorization["']?\s*[:=]\s*["']?(?:token|apikey|api-key|negotiate|hmac|sso-key)\s+)[^\s"']+/gi, keep: true },
  // Digest carries several comma-separated fields (username, nonce, response): take the rest of the line.
  { re: /(\bauthorization["']?\s*[:=]\s*["']?digest\s+)[^\r\n]+/gi, keep: true },
  { re: /(\bauthorization["']?\s*[:=]\s*["']?)(?!(?:bearer|basic|token|apikey|api-key|digest|negotiate|hmac|sso-key|\[redacted)\b)[^\s"']{12,}/gi, keep: true },
  // Uppercase env-style names ending in _KEY or _AUTH (ENCRYPTION_KEY=…, STRIPE_KEY=…) and X-Auth / X-Api-Key style headers.
  { re: /(\b[A-Z][A-Z0-9]*_(?:KEY|AUTH)\s*=\s*)("[^"]*"|'[^']*'|[^\s"',;&]+)/g, keep: true },
  { re: /(\bx-(?:auth|api-key|api-token|access-token)[\w-]*\s*:\s*)[^\r\n"']+/gi, keep: true },
  // Cookie headers carry session credentials.
  { re: /(\b(?:set-)?cookie\s*:\s*)[^\r\n"']+/gi, keep: true },
  // The same header as a quoted JSON key: "Cookie": "a=b; c=d"
  { re: /(["'](?:set-)?cookie["']\s*:\s*)("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')/gi, keep: true },
  // curl -b / --cookie "name=value; ..." and COOKIE=... assignments
  { re: /((?:^|\s)--cookie(?:\s+|=))("[^"]*"|'[^']*'|[^\s"']+)/g, keep: true },
  // -b means a cookie only for curl (tar -b is a block size), so it needs curl earlier in the same command.
  { re: /(\bcurl\b[^\n|;&]*?\s-b(?:\s+|=))("[^"]*"|'[^']*'|[^\s"']+)/g, keep: true },
  { re: /(\b(?:set-)?cookies?\s*=\s*)("[^"]*"|'[^']*'|[^\s"';]+)/gi, keep: true },
  // curl -u / --user user:password
  { re: /((?:^|\s)(?:-u|--user)(?:\s+|=))("[^"]*:[^"]*"|'[^']*:[^']*'|[^\s"':]+:[^\s"']+)/g, keep: true },
  // Quoted keys: "api_key": "…", 'password': '…'
  { re: new RegExp(String.raw`(["'](?:[\w.-]*[_.-])?${SECRET_WORD}(?:[_.-][\w.-]*)?["']\s*:\s*)("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|[^\s,}\]]+)`, "gi"), keep: true },
  // Assignments: PASSWORD=…, AWS_SECRET_ACCESS_KEY=…, db-password: …, --token=…
  { re: new RegExp(String.raw`(\b(?:[\w.-]*[_.-])?${SECRET_WORD}(?:[_.-][\w.-]*)?\s*[=:]\s*)("[^"]*"|'[^']*'|[^\s"',;&]+)`, "gi"), keep: true },
  // Flags with a separate value: --password hunter2, --token abc
  { re: new RegExp(String.raw`(--?(?:[\w-]*-)?${SECRET_WORD}(?:-[\w-]*)?\s+)(?!-)("[^"]*"|'[^']*'|\S+)`, "gi"), keep: true },
];

/** Replace things that look like credentials with a marker. Pattern-based: read a receipt before you post it. */
export function redact(text: string): string {
  let out = text;
  for (const { re, keep, tail = "" } of RULES) {
    out = out.replace(re, (_match, p1) => (keep && typeof p1 === "string" ? `${p1}[redacted]${tail}` : "[redacted]"));
  }
  return out;
}

/**
 * A link that is safe to put in a shared receipt: http(s) only, no user:pass, no query or fragment
 * (signed URLs and tokens live there). Returns undefined when the URL can't be made safe.
 */
export function safeLink(href: string | undefined): string | undefined {
  if (!href) return undefined;
  let u: URL;
  try {
    u = new URL(href);
  } catch {
    return undefined;
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return undefined;
  u.username = "";
  u.password = "";
  u.search = "";
  u.hash = "";
  const out = u.href;
  return redact(out) === out ? out : undefined;
}
