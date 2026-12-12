// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * Formats a class-scoped student roll number display identifier (e.g. "301_01")
 * while keeping the class identifier and underlying numeric roll number distinct.
 */
export function formatStudentRollNumber(
  classCode: string | null | undefined,
  rollNumber: number | null | undefined,
): string {
  const safeRoll =
    typeof rollNumber === "number" && Number.isFinite(rollNumber) && rollNumber >= 0
      ? Math.floor(rollNumber)
      : null;
  const formattedRoll =
    safeRoll === null ? "—" : String(safeRoll).padStart(2, "0");
  const cleanClass = classCode?.trim() ?? "";
  return cleanClass ? `${cleanClass}_${formattedRoll}` : formattedRoll;
}

const STOP_WORDS = new Set(["of", "and", "the", "for", "in", "at", "on", "&"]);

/**
 * Derives a compact institutional short name from configured metadata or the
 * institutional full name without hardcoding any specific college name.
 */
export function resolveInstitutionShortName(params: {
  name?: string | null;
  shortName?: string | null;
}): string {
  const explicit = params.shortName?.trim();
  if (explicit) return explicit;

  const full = params.name?.trim() ?? "";
  if (!full) return "";

  // Use explicit alphabetic acronym inside trailing parentheses if present, e.g. "College (ABC)"
  const parenAlpha = full.match(/\(([A-Za-z][A-Za-z0-9&.-]{1,10})\)\s*$/);
  if (parenAlpha?.[1]) {
    return parenAlpha[1];
  }

  const stripped = full.replace(/\([^)]*\)/g, " ").trim();
  const words = stripped
    .split(/\s+/)
    .map((w) => w.replace(/[^A-Za-z0-9]/g, ""))
    .filter((w) => w.length > 0 && !STOP_WORDS.has(w.toLowerCase()));

  if (words.length >= 2) {
    const acronym = words.map((w) => w[0].toUpperCase()).join("");
    if (acronym.length >= 2 && acronym.length <= 8) {
      return acronym;
    }
  }

  return stripped || full;
}

export interface StudentAcademicContext {
  classCode: string;
  programmeLabel: string;
  semesterLabel: string | null;
  batchLabel: string | null;
}

/**
 * Resolves human-readable programme, semester, admission batch, and class code
 * dynamically from existing classroom metadata.
 */
export function resolveStudentAcademicContext(classroom: {
  code?: string | null;
  displayCode?: string | null;
  name?: string | null;
  classCode?: string | null;
  program?: string | null;
  semesterLabel?: string | null;
  batchLabel?: string | null;
}): StudentAcademicContext {
  const rawCode = classroom.code?.trim() ?? "";
  const rawName = classroom.name?.trim() ?? "";

  const explicitClassCode =
    classroom.classCode?.trim() || classroom.displayCode?.trim() || "";
  const parenNumericMatch = rawName.match(/\((\d{2,8})\)/);
  const classCode = explicitClassCode || parenNumericMatch?.[1] || rawCode;

  const explicitSemester = classroom.semesterLabel?.trim() || null;
  const semMatch =
    rawName.match(/\bsem(?:ester)?\.?\s*(\d+)\b/i) ??
    rawCode.match(/-S(\d+)\b/i);
  const semesterLabel =
    explicitSemester ?? (semMatch?.[1] ? `Semester ${semMatch[1]}` : null);

  const explicitBatch = classroom.batchLabel?.trim() || null;
  const batchMatch =
    rawName.match(/\bbatch(?:\s+of)?\s*(\d{4})\b/i) ??
    rawCode.match(/-(20\d{2})-/);
  const batchLabel =
    explicitBatch ?? (batchMatch?.[1] ? `Batch of ${batchMatch[1]}` : null);

  const cleanedName = rawName
    .replace(/\(\d{2,8}\)/g, " ")
    .replace(/[—–-]\s*batch(?:\s+of)?\s*\d{4}.*$/i, "")
    .replace(/\bsem(?:ester)?\.?\s*\d+\b/gi, "")
    .replace(/\((?:sem(?:ester)?\.?\s*\d+)\)/gi, "")
    .replace(/\s+/g, " ")
    .trim();

  let programmeLabel = classroom.program?.trim() || cleanedName || rawCode;
  if (!classroom.program && /\bFYUGP\b/i.test(cleanedName)) {
    const codePrefix = rawCode.match(/^([A-Za-z]{2,8})(?:-|$)/)?.[1];
    if (codePrefix) {
      programmeLabel = `FYUGP ${codePrefix.toUpperCase()}`;
    }
  }

  return {
    classCode,
    programmeLabel,
    semesterLabel,
    batchLabel,
  };
}
