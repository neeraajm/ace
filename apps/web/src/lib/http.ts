// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * Safely parses a Fetch Response body as JSON without throwing SyntaxError on
 * empty responses or non-JSON gateway/error payloads.
 */
export async function readJsonSafely<T = Record<string, unknown>>(
  res: Response
): Promise<T | null> {
  const raw = await res.text().catch(() => "");
  if (!raw.trim()) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}
