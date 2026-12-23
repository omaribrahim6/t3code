/** The scripted work the demo thread shows: one lead reply that hands four parts to agents. */
export const DEMO_PROMPT = "Make drafts work offline. Split it up and run the parts in parallel.";
export const DEMO_TITLE = "Offline drafts";
export const DEMO_RELEASE_KEY = "demo-agents";

export const DEMO_INTRO = `This splits cleanly into four parts, so I'm running them side by side:

1. **Local draft store** keeps every draft on the device
2. **Sync queue** sends them once you're back online
3. **Conflict handling** covers edits made in two places
4. **Offline banner** shows what hasn't synced yet

I'll merge the pieces and run the full test suite when they report back.`;

export interface DemoAgent {
  readonly name: string;
  readonly task: string;
  /** Set for the agent that finishes on camera; the others run until released. */
  readonly finishesAfterMs?: number;
  readonly report: string;
}

export const DEMO_AGENTS: ReadonlyArray<DemoAgent> = [
  {
    name: "Local draft store",
    task: "Persist drafts on the device. Write on every change, debounced, and load them before the first network request. Keep the existing DraftRepository interface.",
    finishesAfterMs: 9_000,
    report: `Drafts now survive a restart with no network. The editor opens the copy on the device first and catches up with the server in the background, so nothing typed offline is lost.

## What changed

- \`DraftStore\` writes each draft to SQLite 300 ms after the last keystroke
- The editor reads the local copy first, then reconciles with the server
- \`DraftRepository\` keeps its interface, so no caller changed

## Checked

- 14 new store tests pass
- Killed the app mid-edit with networking off and the draft came back intact

The sync queue can read unsent rows from \`drafts.pending\`.`,
  },
  {
    name: "Sync queue",
    task: "Queue draft writes made offline and send them in order after reconnecting. Retry with backoff and never drop a write.",
    report: "Queued writes are sent in order after reconnecting.",
  },
  {
    name: "Conflict handling",
    task: "Handle a draft edited on two devices. Merge edits to different paragraphs and ask only when the same paragraph changed.",
    report: "Edits to different paragraphs merge on their own.",
  },
  {
    name: "Offline banner",
    task: "Show a quiet banner while offline with the number of unsynced drafts. Hide it as soon as the queue is empty.",
    report: "The banner shows the unsynced count and clears itself.",
  },
];

/** Uncommitted edits in the demo project, so its Changes row has something to count. */
export const DEMO_CHANGES: Readonly<Record<string, string>> = {
  "src/drafts/draft-store.ts":
    "export class DraftStore {\n  constructor(private readonly db: Database) {}\n\n  save(draft: Draft) {\n    return this.db.upsert('drafts', draft);\n  }\n}\n",
  "src/drafts/draft-store.test.ts":
    "test('a draft survives a restart', async () => {\n  await store.save(draft);\n  expect(await reopen().get(draft.id)).toEqual(draft);\n});\n",
  "src/editor/use-draft.ts":
    "export const useDraft = (id: string) => useLocalFirst(() => store.get(id), () => api.draft(id));\n",
};
