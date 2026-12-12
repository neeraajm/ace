// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

export const ACE_LICENSE_SPDX = "AGPL-3.0-only" as const;
export const ACE_LICENSE_NAME = "GNU AGPL v3.0" as const;
export const ACE_PROVISIONAL_UPSTREAM_REPO = "https://github.com/neeraajm/ace";

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);
const SENSITIVE_QUERY_KEYS = new Set([
  "token",
  "access_token",
  "auth",
  "secret",
  "password",
  "passwd",
  "key",
  "api_key",
  "apikey",
  "pat",
  "sig",
  "signature",
  "private_token",
]);
const PLACEHOLDER_TOKENS = [
  "example.com",
  "example.org",
  "example.net",
  "your-org",
  "your-repo",
  "placeholder",
  "<",
  ">",
];

export type SourceCodeStatus = "configured" | "unconfigured" | "invalid";

export interface SourceCodeDisclosure {
  status: SourceCodeStatus;
  href: string | null;
  displayHost: string | null;
  isConfigured: boolean;
  reason: string | null;
}

/**
 * Resolves and strictly validates a deployment's Corresponding Source URL
 * (`NEXT_PUBLIC_SOURCE_CODE_URL`) for AGPL Section 13 compliance.
 *
 * Rejects unsafe schemes, remote non-TLS URLs, embedded credentials, token-bearing
 * query parameters, and unreplaced placeholder hosts cleanly without emitting a broken link.
 */
export function resolveSourceCodeDisclosure(
  rawUrl: string | undefined | null = process.env.NEXT_PUBLIC_SOURCE_CODE_URL,
  appVersion: string | undefined | null = process.env.NEXT_PUBLIC_APP_VERSION,
): SourceCodeDisclosure {
  const trimmed = typeof rawUrl === "string" ? rawUrl.trim() : "";
  if (!trimmed) {
    return {
      status: "unconfigured",
      href: null,
      displayHost: null,
      isConfigured: false,
      reason: "NEXT_PUBLIC_SOURCE_CODE_URL is not configured.",
    };
  }

  let candidate = trimmed;
  if (candidate.includes("{version}")) {
    const cleanVersion = typeof appVersion === "string" ? appVersion.trim() : "";
    if (!cleanVersion) {
      return {
        status: "invalid",
        href: null,
        displayHost: null,
        isConfigured: false,
        reason: "Source URL template contains {version} but application version is unavailable.",
      };
    }
    candidate = candidate.replaceAll("{version}", encodeURIComponent(cleanVersion));
  }

  const lowerCandidate = candidate.toLowerCase();
  if (PLACEHOLDER_TOKENS.some((tok) => lowerCandidate.includes(tok))) {
    return {
      status: "invalid",
      href: null,
      displayHost: null,
      isConfigured: false,
      reason: "Source URL appears to use an unconfigured placeholder.",
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return {
      status: "invalid",
      href: null,
      displayHost: null,
      isConfigured: false,
      reason: "Source URL is not a valid absolute URL.",
    };
  }

  const isLoopback = LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase());
  if (parsed.protocol !== "https:" && !(parsed.protocol === "http:" && isLoopback)) {
    return {
      status: "invalid",
      href: null,
      displayHost: null,
      isConfigured: false,
      reason:
        "Source URL must use https:// (http:// is allowed only for loopback addresses).",
    };
  }

  if (!parsed.hostname) {
    return {
      status: "invalid",
      href: null,
      displayHost: null,
      isConfigured: false,
      reason: "Source URL must include a hostname.",
    };
  }

  if (parsed.username !== "" || parsed.password !== "") {
    return {
      status: "invalid",
      href: null,
      displayHost: null,
      isConfigured: false,
      reason: "Source URL must not contain embedded username or password credentials.",
    };
  }

  for (const [key] of parsed.searchParams) {
    if (SENSITIVE_QUERY_KEYS.has(key.toLowerCase())) {
      return {
        status: "invalid",
        href: null,
        displayHost: null,
        isConfigured: false,
        reason: `Source URL must not expose sensitive query parameter "${key}".`,
      };
    }
  }

  return {
    status: "configured",
    href: parsed.toString(),
    displayHost: parsed.host,
    isConfigured: true,
    reason: null,
  };
}

/**
 * Validates deployment source configuration strictly when building/running in
 * official production mode (`NODE_ENV=production` & `ATTENDANCE_POC_MODE=false`).
 * Local dev and non-official POC/verify builds allow unconfigured source URLs gracefully,
 * while invalid/unsafe configured values always fail validation.
 */
export function validateDeploymentSourceConfiguration(
  env: Record<string, string | undefined> = process.env,
): SourceCodeDisclosure {
  const disclosure = resolveSourceCodeDisclosure(
    env.NEXT_PUBLIC_SOURCE_CODE_URL,
    env.NEXT_PUBLIC_APP_VERSION,
  );

  if (disclosure.status === "invalid") {
    throw new Error(`Invalid NEXT_PUBLIC_SOURCE_CODE_URL: ${disclosure.reason}`);
  }

  const appEnv = env.ACE_APP_ENV?.trim().toLowerCase() ?? "";
  const isPublicDeployment =
    appEnv === "preview" ||
    appEnv === "production" ||
    (env.NODE_ENV === "production" && env.ATTENDANCE_POC_MODE === "false");

  if (isPublicDeployment && !disclosure.isConfigured) {
    throw new Error(
      "NEXT_PUBLIC_SOURCE_CODE_URL must be configured with a valid https:// Corresponding Source URL when NODE_ENV=production and ATTENDANCE_POC_MODE=false (GNU AGPL v3.0 Section 13).",
    );
  }

  return disclosure;
}
