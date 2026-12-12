// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

const DATABASE_ERROR_CODES = new Set([
  "42P01", // undefined_table (empty uninitialized schema)
  "3D000", // invalid_catalog_name
  "28P01", // invalid_password
  "ECONNREFUSED",
  "ENOTFOUND",
  "ETIMEDOUT",
  "ECONNRESET",
]);

function extractErrorCode(err: unknown): string | null {
  if (!err || typeof err !== "object") return null;
  const candidate = err as { code?: unknown; cause?: unknown };
  if (typeof candidate.code === "string" && candidate.code.length > 0) {
    return candidate.code;
  }
  if (candidate.cause) {
    return extractErrorCode(candidate.cause);
  }
  return null;
}

export function isDatabaseInitializationOrConnectionError(err: unknown): boolean {
  const code = extractErrorCode(err);
  if (code && DATABASE_ERROR_CODES.has(code)) {
    return true;
  }
  const message =
    err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
  return (
    message.includes("postgresql database is empty or uninitialized") ||
    message.includes("no class found in database") ||
    message.includes("failed to load or seed institution record") ||
    message.includes("postgresql connection unavailable") ||
    (message.includes("relation") && message.includes("does not exist")) ||
    message.includes("connect econnrefused") ||
    message.includes("connection terminated") ||
    message.includes("ace_storage_mode")
  );
}

export function isDatabaseUniqueViolationError(err: unknown): boolean {
  return extractErrorCode(err) === "23505";
}

/**
 * Converts unhandled runtime/storage errors into structured, non-leaking JSON HTTP
 * responses so client fetch() callers never receive an empty HTTP 500 body.
 */
export function toSafeApiErrorResponse(
  err: unknown,
  fallbackMessage: string = "Service temporarily unavailable"
): Response {
  if (isDatabaseUniqueViolationError(err)) {
    return Response.json(
      {
        error: "A conflicting record already exists.",
        code: "CONFLICT",
      },
      { status: 409 }
    );
  }

  if (isDatabaseInitializationOrConnectionError(err)) {
    return Response.json(
      {
        error:
          "Database is not initialized or temporarily unavailable. Verify ACE_STORAGE_MODE and database setup.",
        code: "DATABASE_UNAVAILABLE",
      },
      { status: 503 }
    );
  }

  return Response.json(
    {
      error: fallbackMessage,
      code: "INTERNAL_ERROR",
    },
    { status: 500 }
  );
}
