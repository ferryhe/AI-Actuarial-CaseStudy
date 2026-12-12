import {
  isFeed, isFilterIndex, isSearchIndex, type Event, type Feed, type SourceProfile,
} from "../contracts/v1.ts";

export function narrow(value: unknown): Event | undefined {
  // @ts-expect-error unknown JSON needs validation first
  value.events;
  if (isFeed(value)) {
    const feed: Feed = value;
    const version: 1 = feed.schema_version;
    const run: number | null | undefined = feed.last_run === null ? null : feed.last_run?.succeeded;
    const source: SourceProfile | undefined = feed.sources[0];
    // @ts-expect-error absence and present undefined are distinct
    const invalid: Feed = { ...feed, last_run: undefined };
    return feed.events[0];
  }
  if (isFilterIndex(value)) {
    // @ts-expect-error filter rows do not contain details
    return value.events[0]?.summary;
  }
  if (isSearchIndex(value)) {
    // @ts-expect-error absent search keys are possible
    const missing: string = value.unknownId;
  }
}
