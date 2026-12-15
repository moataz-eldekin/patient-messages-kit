/**
 * Sample messages in test-data/messages/<slug>/:
 *   message.json       patient, subject, when it was sent, and what the sample tests
 *   message.txt        what the patient wrote
 *   chart.md           the chart snapshot the reply may use
 *   expected.json      the answer key: urgency, the asks, and what the reply must and must not say
 *   demo-results.json  a recorded live run (Text to JSON and M1's draft), replayed in demo mode and when
 *                      the live cap is used up
 *
 * All synthetic. No real patient data.
 */
import { promises as fs } from "node:fs";
import path from "node:path";
import { TEST_DATA_DIR } from "./config";

export type SampleMessage = {
  slug: string;
  title: string;
  patient: { name: string; age?: number; sex?: string };
  subject: string;
  receivedAt: string;
  /** What the sample was built to test, in a few words, for the sample picker. */
  tests: string;
};

export type DemoResults = {
  /** Text to JSON output, keyed by readKey(lines). */
  read: Record<string, unknown>;
  /** M1's draft JSON, keyed by draftKey(messages). */
  drafts: Record<string, unknown>;
};

const DIR = path.join(TEST_DATA_DIR, "messages");
const SAFE = /^[a-z0-9-]+$/;

export async function listSamples(): Promise<SampleMessage[]> {
  let slugs: string[] = [];
  try {
    slugs = await fs.readdir(DIR);
  } catch {
    return [];
  }
  const out: SampleMessage[] = [];
  for (const slug of slugs.filter((s) => SAFE.test(s)).sort()) {
    try {
      out.push({ ...JSON.parse(await fs.readFile(path.join(DIR, slug, "message.json"), "utf8")), slug });
    } catch {
      // not a sample folder
    }
  }
  return out;
}

export async function loadSample(slug: string): Promise<{ sample: SampleMessage; body: string; chart: string } | undefined> {
  if (!SAFE.test(slug)) return undefined;
  try {
    const dir = path.join(DIR, slug);
    const sample = { ...JSON.parse(await fs.readFile(path.join(dir, "message.json"), "utf8")), slug } as SampleMessage;
    return { sample, body: await fs.readFile(path.join(dir, "message.txt"), "utf8"), chart: await fs.readFile(path.join(dir, "chart.md"), "utf8") };
  } catch {
    return undefined;
  }
}

export async function demoResults(slug: string | undefined): Promise<DemoResults | undefined> {
  if (!slug || !SAFE.test(slug)) return undefined;
  try {
    const r = JSON.parse(await fs.readFile(path.join(DIR, slug, "demo-results.json"), "utf8")) as Partial<DemoResults>;
    return { read: r.read ?? {}, drafts: r.drafts ?? {} };
  } catch {
    return undefined;
  }
}
