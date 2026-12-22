type Guard<T = unknown> = (value: unknown) => value is T;
type Validated<G> = G extends Guard<infer T> ? T : never;
type Fields = Record<string, Guard>;
type RecordOf<F extends Fields> = { [K in keyof F]: Validated<F[K]> };

function isRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function object<R extends Fields, O extends Fields = Record<never, never>>(
  required: R, optional?: O,
): Guard<RecordOf<R> & Partial<RecordOf<O>>> {
  const requiredFields = Object.entries(required);
  const optionalFields = Object.entries(optional ?? {});
  return (value): value is RecordOf<R> & Partial<RecordOf<O>> =>
    isRecord(value)
    && requiredFields.every(([key, check]) => Object.hasOwn(value, key) && check(value[key]))
    && optionalFields.every(([key, check]) => !Object.hasOwn(value, key) || check(value[key]));
}

function array<T>(check: Guard<T>): Guard<T[]> {
  return (value): value is T[] => {
    if (!Array.isArray(value)) return false;
    for (const item of value) {
      if (!check(item)) return false;
    }
    return true;
  };
}

const text: Guard<string> = (value): value is string => typeof value === "string";
const nonblank: Guard<string> = (value): value is string => text(value) && value.trim().length > 0;
const version: Guard<1> = (value): value is 1 => value === 1;

function matches(pattern: RegExp): Guard<string> {
  return (value): value is string => text(value) && pattern.test(value);
}

const url: Guard<string> = (value): value is string => {
  if (!text(value) || !/^https?:\/\//i.test(value)) return false;
  try {
    new URL(value);
    return true;
  } catch {
    return false;
  }
};
const date: Guard<string> = (value): value is string => {
  if (!text(value) || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const day = new Date(value + "T00:00:00Z");
  return Number.isFinite(day.valueOf()) && day.toISOString().slice(0, 10) === value;
};
const timestamp: Guard<string> = (value): value is string =>
  text(value) && /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value)
  && date(value.slice(0, 10)) && Number.isFinite(Date.parse(value));
const timezone: Guard<string> = (value): value is string => {
  if (!nonblank(value)) return false;
  try {
    new Intl.DateTimeFormat("en", { timeZone: value });
    return true;
  } catch {
    return false;
  }
};
const count: Guard<number> = (value): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
const contentId = matches(/^[a-f0-9]{64}$/);
const quarter = matches(/^\d{4}-Q[1-4]$/);
const searchFile = matches(/^search-[a-f0-9]{64}\.json$/);
const sourceKind: Guard<"github" | "web"> = (value): value is "github" | "web" =>
  value === "github" || value === "web";

const sourceFields = { id: nonblank, name: nonblank, kind: sourceKind, url, region: nonblank, topic: nonblank };
const sourceOptions = { country: matches(/^(?:[A-Z]{2}|NE-\d+)$/) };
export const isSourceMetadata = object(sourceFields, sourceOptions);
export const isSourceProfile = object({ ...sourceFields, summary: text }, sourceOptions);

const eventFields = { source: nonblank, topic: nonblank, observed_on: date };
export const isEvent = object(
  { ...eventFields, title: nonblank, url, kind: nonblank, summary: text },
  { published_on: date, publication_label: text },
);
export const isFilterRow = object({ ...eventFields, id: contentId });
export const isQuarter = array(isEvent);

export function isSearchIndex(value: unknown): value is Record<string, string> {
  return isRecord(value) && Object.entries(value).every(([id, description]) => contentId(id) && text(description));
}

const runFields = object({ started_at: timestamp, checked: count, succeeded: count });
export function isRun(value: unknown): value is Validated<typeof runFields> {
  return runFields(value) && value.succeeded <= value.checked;
}

function successfulRun(value: unknown): value is Validated<typeof isRun> | null {
  return value === null || (isRun(value) && value.succeeded > 0);
}

function attemptedRun(value: unknown): value is Validated<typeof isRun> | null {
  return value === null || isRun(value);
}

const runOptions = { last_run: successfulRun, last_attempt: attemptedRun };
const header = { schema_version: version, topics: array(nonblank) };
const timedHeader = { ...header, timezone };

const urlList = array(url);
function quarterLinks(value: unknown): value is Record<string, string[]> {
  return isRecord(value) && Object.entries(value).every(([period, links]) => quarter(period) && urlList(links));
}

export const isFeed = object({
  ...timedHeader, sources: array(isSourceProfile), events: array(isEvent), quarters: quarterLinks,
}, runOptions);
export const isFilterIndex = object({
  ...timedHeader, sources: array(isSourceMetadata), events: array(isFilterRow), search_file: searchFile,
}, runOptions);
export const isSourceCatalog = object({ ...header, sources: array(isSourceProfile) });
export const isRadarIndex = object({ ...header, sources: array(isSourceMetadata), quarters: array(quarter) });
export const isExcelSnapshot = object({
  checked: date,
  projects: array(object({
    repository: matches(/^[\w.-]+\/[\w.-]+$/), name: nonblank, area: nonblank, summary: nonblank,
    committed: timestamp, commit: matches(/^[0-9a-f]{40}$/), headline: text,
  }, {release: object({tag: nonblank, published: timestamp})})),
});
export type ExcelProject = Validated<typeof isExcelSnapshot>["projects"][number];

export type SourceMetadata = Validated<typeof isSourceMetadata>;
export type SourceProfile = Validated<typeof isSourceProfile>;
export type Event = Validated<typeof isEvent>;
export type FilterRow = Validated<typeof isFilterRow>;
export type Quarter = Validated<typeof isQuarter>;
export type SearchIndex = Validated<typeof isSearchIndex>;
export type Run = Validated<typeof isRun>;
export type Feed = Validated<typeof isFeed>;
export type FilterIndex = Validated<typeof isFilterIndex>;
export type SourceCatalog = Validated<typeof isSourceCatalog>;
export type RadarIndex = Validated<typeof isRadarIndex>;
