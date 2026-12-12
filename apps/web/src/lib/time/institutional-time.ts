// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * Pure TypeScript IANA timezone & civil calendar utilities shared across
 * ACE server services, domain logic, and client UI.
 *
 * Uses standard ECMA Intl APIs with strict validation (no silent fallbacks
 * to host local timezone or any hardcoded regional zone).
 */

export const ISO_CALENDAR_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export const ISO_CALENDAR_MONTH_RE = /^\d{4}-\d{2}$/;

/**
 * Accepts canonical IANA identifiers such as "UTC", "Etc/UTC", "Asia/Kolkata",
 * "Pacific/Honolulu", "America/New_York", "America/Argentina/Buenos_Aires",
 * while rejecting fixed numeric offsets ("+05:30", "-08:00"), POSIX forms
 * ("EST5EDT", "Etc/GMT+5"), and short abbreviations ("IST", "PST", "GMT").
 */
const IANA_TIMEZONE_FORMAT_RE =
  /^(?:UTC|Etc\/(?:UTC|GMT)|(?!(?:Etc|SystemV)\/)[A-Z][A-Za-z_-]+\/[A-Za-z0-9_+.-]+(?:\/[A-Za-z0-9_+.-]+)*)$/;

export class InvalidInstitutionTimezoneError extends Error {
  readonly timeZone: unknown;

  constructor(timeZone: unknown, context?: string) {
    const scope = context ? ` in ${context}` : "";
    const printable = typeof timeZone === "string" ? JSON.stringify(timeZone) : String(timeZone);
    super(
      `Invalid or missing institutional IANA timezone${scope}: ${printable}. Expected an IANA timezone identifier (e.g. "Pacific/Honolulu", "Asia/Kolkata", "America/New_York", "UTC").`
    );
    this.name = "InvalidInstitutionTimezoneError";
    this.timeZone = timeZone;
  }
}

export interface ZonedDateTimeParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

export interface LocalDateTimeResolution {
  kind: "exact" | "ambiguous" | "nonexistent";
  /** Matching UTC instants in ascending chronological order. */
  instants: Date[];
}

export type DstDisambiguation = "compatible" | "earlier" | "later";

const partsFormatterCache = new Map<string, Intl.DateTimeFormat>();
const dateFormatterCache = new Map<string, Intl.DateTimeFormat>();

function getPartsFormatter(validTimeZone: string): Intl.DateTimeFormat {
  let fmt = partsFormatterCache.get(validTimeZone);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat("en-US", {
      timeZone: validTimeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    partsFormatterCache.set(validTimeZone, fmt);
  }
  return fmt;
}

function getDateFormatter(validTimeZone: string): Intl.DateTimeFormat {
  let fmt = dateFormatterCache.get(validTimeZone);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat("en-CA", {
      timeZone: validTimeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
    dateFormatterCache.set(validTimeZone, fmt);
  }
  return fmt;
}

/**
 * Validates that a value is a genuine canonical IANA timezone string supported
 * by the JavaScript runtime's ICU tzdb. Rejects empty strings, whitespace,
 * fixed offsets (+05:30), POSIX zones (EST5EDT), and short abbreviations (IST).
 */
export function isValidIanaTimeZone(value: unknown): value is string {
  if (typeof value !== "string") return false;
  if (value.trim() !== value) return false;
  if (value.length < 2 || value.length > 64) return false;
  if (!IANA_TIMEZONE_FORMAT_RE.test(value)) return false;

  const segments = value.split("/");
  if (segments.some((seg) => seg === "." || seg === ".." || seg.length === 0)) {
    return false;
  }

  try {
    const resolved = new Intl.DateTimeFormat("en-US", { timeZone: value })
      .resolvedOptions()
      .timeZone;
    if (!resolved || resolved.startsWith("+") || resolved.startsWith("-")) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Ensures an institutional timezone string is valid; fails closed otherwise.
 */
export function assertValidIanaTimeZone(
  timeZone: string | null | undefined,
  context?: string
): string {
  if (!isValidIanaTimeZone(timeZone)) {
    throw new InvalidInstitutionTimezoneError(timeZone, context);
  }
  return timeZone;
}

export function isValidCivilDate(dateStr: string): boolean {
  if (!ISO_CALENDAR_DATE_RE.test(dateStr)) return false;
  const [y, m, d] = dateStr.split("-").map(Number);
  if (y < 1900 || y > 2200 || m < 1 || m > 12 || d < 1 || d > 31) return false;
  const probe = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  return (
    probe.getUTCFullYear() === y &&
    probe.getUTCMonth() === m - 1 &&
    probe.getUTCDate() === d
  );
}

/**
 * Extracts wall-clock date/time components in an explicit IANA timezone.
 */
export function getInstitutionalDateParts(
  date: Date,
  timeZone: string
): ZonedDateTimeParts {
  if (Number.isNaN(date.getTime())) {
    throw new RangeError("Invalid Date provided to getInstitutionalDateParts");
  }
  const tz = assertValidIanaTimeZone(timeZone, "getInstitutionalDateParts");
  const parts = getPartsFormatter(tz).formatToParts(date);

  const read = (type: Intl.DateTimeFormatPartTypes): number =>
    Number(parts.find((p) => p.type === type)?.value ?? "NaN");

  const year = read("year");
  const month = read("month");
  const day = read("day");
  const rawHour = read("hour");
  const hour = rawHour === 24 ? 0 : rawHour;
  const minute = read("minute");
  const second = read("second");

  if (
    !Number.isFinite(year) ||
    !Number.isFinite(month) ||
    !Number.isFinite(day) ||
    !Number.isFinite(hour) ||
    !Number.isFinite(minute) ||
    !Number.isFinite(second)
  ) {
    throw new Error(`Failed to resolve zoned date parts for timezone ${tz}`);
  }

  return { year, month, day, hour, minute, second };
}

/**
 * Formats an instant into YYYY-MM-DD in the institution's IANA timezone.
 */
export function getInstitutionalDateString(date: Date, timeZone: string): string {
  if (Number.isNaN(date.getTime())) {
    throw new RangeError("Invalid Date provided to getInstitutionalDateString");
  }
  const tz = assertValidIanaTimeZone(timeZone, "getInstitutionalDateString");
  return getDateFormatter(tz).format(date);
}

/**
 * Formats an instant into YYYY-MM in the institution's IANA timezone.
 */
export function getInstitutionalMonthString(date: Date, timeZone: string): string {
  return getInstitutionalDateString(date, timeZone).slice(0, 7);
}

/**
 * Returns minutes elapsed since local midnight (0..1439) in the given IANA timezone.
 */
export function getInstitutionalMinutesOfDay(date: Date, timeZone: string): number {
  const parts = getInstitutionalDateParts(date, timeZone);
  return parts.hour * 60 + parts.minute;
}

/**
 * Returns seconds elapsed since local midnight (0..86399) in the given IANA timezone.
 */
export function getInstitutionalSecondsOfDay(date: Date, timeZone: string): number {
  const parts = getInstitutionalDateParts(date, timeZone);
  return parts.hour * 3600 + parts.minute * 60 + parts.second;
}

/**
 * Returns ISO weekday (1 = Monday .. 7 = Sunday) for an already-resolved civil YYYY-MM-DD date.
 */
export function getCivilDayOfWeek(academicDate: string): number {
  if (!isValidCivilDate(academicDate)) {
    throw new RangeError(`Invalid civil calendar date: ${academicDate}`);
  }
  const [y, m, d] = academicDate.split("-").map(Number);
  const utcNoon = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  const jsDay = utcNoon.getUTCDay();
  return jsDay === 0 ? 7 : jsDay;
}

/**
 * Shifts a civil calendar date (YYYY-MM-DD) by `deltaDays` days cleanly across month/year/leap boundaries.
 */
export function shiftCivilDate(academicDate: string, deltaDays: number): string {
  if (!isValidCivilDate(academicDate)) {
    throw new RangeError(`Invalid civil calendar date: ${academicDate}`);
  }
  const [y, m, d] = academicDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays, 12, 0, 0));
  return dt.toISOString().slice(0, 10);
}

/**
 * Computes `localWallClockAsUtcMs - actualUtcMs` at a specific instant in `timeZone`.
 * Positive west-of-UTC gives negative ms (e.g. Pacific/Honolulu = -36_000_000);
 * east gives positive ms (e.g. Asia/Kolkata = +19_800_000).
 */
export function getTimezoneOffsetMsAt(date: Date, timeZone: string): number {
  const p = getInstitutionalDateParts(date, timeZone);
  const localAsUtcMs = Date.UTC(
    p.year,
    p.month - 1,
    p.day,
    p.hour,
    p.minute,
    p.second,
    date.getUTCMilliseconds()
  );
  return localAsUtcMs - date.getTime();
}

const PROBE_OFFSETS_MS = [
  -14_400_000,
  -7_200_000,
  -3_600_000,
  -1_800_000,
  0,
  1_800_000,
  3_600_000,
  7_200_000,
  14_400_000,
] as const;

/**
 * Finds all UTC instants matching a wall-clock local date & time in an explicit IANA timezone.
 * - Normal wall-clock time => `kind: "exact"`, `[instant]`
 * - DST fall-back overlap  => `kind: "ambiguous"`, `[earlierInstant, laterInstant]`
 * - DST spring-forward gap => `kind: "nonexistent"`, `[]`
 */
export function resolveLocalDateTimeCandidates(params: {
  academicDate: string;
  hour: number;
  minute: number;
  second?: number;
  millisecond?: number;
  timeZone: string;
}): LocalDateTimeResolution {
  const tz = assertValidIanaTimeZone(params.timeZone, "resolveLocalDateTimeCandidates");
  if (!isValidCivilDate(params.academicDate)) {
    throw new RangeError(`Invalid civil calendar date: ${params.academicDate}`);
  }

  const second = params.second ?? 0;
  const millisecond = params.millisecond ?? 0;
  if (
    !Number.isInteger(params.hour) ||
    params.hour < 0 ||
    params.hour > 23 ||
    !Number.isInteger(params.minute) ||
    params.minute < 0 ||
    params.minute > 59 ||
    !Number.isInteger(second) ||
    second < 0 ||
    second > 59 ||
    !Number.isInteger(millisecond) ||
    millisecond < 0 ||
    millisecond > 999
  ) {
    throw new RangeError("Invalid local wall-clock time components");
  }

  const [year, month, day] = params.academicDate.split("-").map(Number);
  const targetAsUtcMs = Date.UTC(
    year,
    month - 1,
    day,
    params.hour,
    params.minute,
    second,
    millisecond
  );

  const roughOffset = getTimezoneOffsetMsAt(new Date(targetAsUtcMs), tz);
  const baseEstimateMs = targetAsUtcMs - roughOffset;

  const uniqueOffsets = new Set<number>([roughOffset]);
  for (const delta of PROBE_OFFSETS_MS) {
    uniqueOffsets.add(getTimezoneOffsetMsAt(new Date(baseEstimateMs + delta), tz));
  }

  const matches = new Set<number>();
  for (const offset of uniqueOffsets) {
    const candidateMs = targetAsUtcMs - offset;
    const p = getInstitutionalDateParts(new Date(candidateMs), tz);
    if (
      p.year === year &&
      p.month === month &&
      p.day === day &&
      p.hour === params.hour &&
      p.minute === params.minute &&
      p.second === second
    ) {
      matches.add(candidateMs);
    }
  }

  const sorted = Array.from(matches).sort((a, b) => a - b);
  if (sorted.length === 1) {
    return { kind: "exact", instants: [new Date(sorted[0])] };
  }
  if (sorted.length > 1) {
    return { kind: "ambiguous", instants: sorted.map((ms) => new Date(ms)) };
  }
  return { kind: "nonexistent", instants: [] };
}

/**
 * Resolves a local wall-clock date/time in an explicit IANA timezone to a single UTC Date,
 * applying ES Temporal disambiguation ("compatible", "earlier", or "later") across DST transitions.
 */
export function resolveLocalDateTimeInstant(params: {
  academicDate: string;
  hour: number;
  minute: number;
  second?: number;
  millisecond?: number;
  timeZone: string;
  disambiguation?: DstDisambiguation;
}): Date {
  const tz = assertValidIanaTimeZone(params.timeZone, "resolveLocalDateTimeInstant");
  const resolution = resolveLocalDateTimeCandidates(params);
  const mode: DstDisambiguation = params.disambiguation ?? "compatible";

  if (resolution.kind === "exact") {
    return resolution.instants[0];
  }
  if (resolution.kind === "ambiguous") {
    return mode === "later"
      ? resolution.instants[resolution.instants.length - 1]
      : resolution.instants[0];
  }

  // Nonexistent local wall-clock time (DST spring-forward gap):
  // Derive pre-gap and post-gap projected instants and resolve per disambiguation mode.
  const [year, month, day] = params.academicDate.split("-").map(Number);
  const second = params.second ?? 0;
  const millisecond = params.millisecond ?? 0;
  const targetAsUtcMs = Date.UTC(
    year,
    month - 1,
    day,
    params.hour,
    params.minute,
    second,
    millisecond
  );
  const roughOffset = getTimezoneOffsetMsAt(new Date(targetAsUtcMs), tz);
  const baseEstimateMs = targetAsUtcMs - roughOffset;

  const fallbackMs = PROBE_OFFSETS_MS.map((delta) => {
    const off = getTimezoneOffsetMsAt(new Date(baseEstimateMs + delta), tz);
    return targetAsUtcMs - off;
  }).sort((a, b) => a - b);

  // "compatible" shifts a nonexistent time forward into post-transition local time (later UTC instant).
  return new Date(
    mode === "earlier" ? fallbackMs[0] : fallbackMs[fallbackMs.length - 1]
  );
}

/**
 * Computes the UTC ISO cutoff representing the final millisecond of `academicDate`
 * in the institution's explicit IANA timezone: `(start of next civil day in timeZone) - 1ms`.
 *
 * Properly accounts for fractional offsets (+05:30, +05:45), negative offsets (-10:00),
 * dateline zones (+13:00), and 23-hour / 25-hour / midnight DST transition days.
 */
export function computeInstitutionalDayEndUtcIso(
  academicDate: string,
  timeZone: string
): string {
  const tz = assertValidIanaTimeZone(timeZone, "computeInstitutionalDayEndUtcIso");
  const nextAcademicDate = shiftCivilDate(academicDate, 1);
  const nextDayStart = resolveLocalDateTimeInstant({
    academicDate: nextAcademicDate,
    hour: 0,
    minute: 0,
    second: 0,
    millisecond: 0,
    timeZone: tz,
    disambiguation: "compatible",
  });
  return new Date(nextDayStart.getTime() - 1).toISOString();
}

export function formatInstitutionalTime(
  iso: string | null | undefined,
  timeZone?: string | null,
  opts?: { hour12?: boolean }
): string {
  if (!iso) return "—";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "—";
  if (!timeZone || !isValidIanaTimeZone(timeZone)) {
    return "—";
  }
  return new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hour12: opts?.hour12 ?? false,
  }).format(dt);
}

export function formatInstitutionalDateTime(
  iso: string | null | undefined,
  timeZone?: string | null,
  opts?: { hour12?: boolean }
): string {
  if (!iso) return "—";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "—";
  if (!timeZone || !isValidIanaTimeZone(timeZone)) {
    return "—";
  }
  return new Intl.DateTimeFormat("en-GB", {
    timeZone,
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: opts?.hour12 ?? false,
  }).format(dt);
}
