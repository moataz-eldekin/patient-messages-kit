/**
 * Step 3, in plain code: how fast does this message need a person? Checked before any draft is written.
 *
 *   call_now  needs care right away. No draft: the app offers the fixed "get care now" reply from
 *             config/clinic.json and a nurse calls.
 *   today     a person calls or answers today (a rash on a new medicine, high home readings, a patient who
 *             mentions self-harm and says they have no such thoughts).
 *   routine   a reply in the usual time.
 *   no_reply  thanks or an update that asks for nothing.
 *
 * The rules live in config/red-flags.json: symptoms by key (synonyms mapped by config/terms.json), symptoms
 * that matter more with a medicine in the chart (bleeding on a blood thinner), home readings by their numbers,
 * and a backstop of words that raise any message that mentions them to "today". M1 takes a second look in
 * step 4; it can raise the level, never lower it. Browser-safe: no Node imports.
 */
import flags from "@/config/red-flags.json";
import medicines from "@/config/medicines.json";
import { containsSubject, subjectKey } from "./terms";
import type { Ask, ChartLine, Mention, MessageLine, Triage, Urgency, UrgencyReason } from "./types";

type SymptomRule = { rule: string; level: Urgency; absentLevel?: Urgency; text: string; keys: string[] };
type MedicineRule = { rule: string; level: Urgency; text: string; keys: string[]; medicines: string[] };
type ReadingRule = { rule: string; level: Urgency; text: string; subject: string; systolicAtLeast?: number; diastolicAtLeast?: number; atLeast?: number; below?: number };
type WordRule = { text: string; pattern: string };

const RULES = flags as unknown as { symptoms: SymptomRule[]; withMedicine: MedicineRule[]; readings: ReadingRule[]; words: WordRule[] };
const BRANDS = (medicines as { generic: Record<string, string[]> }).generic;

export const LEVEL_ORDER: Record<Urgency, number> = { no_reply: 0, routine: 1, today: 2, call_now: 3 };
export const higher = (a: Urgency, b: Urgency): Urgency => (LEVEL_ORDER[b] > LEVEL_ORDER[a] ? b : a);

/** The symptom's key names the rule's key as whole words ("left chest pain" names "chest pain"). */
function matches(key: string, ruleKeys: string[]): boolean {
  return ruleKeys.some((k) => {
    const rk = subjectKey(k);
    return key === rk || containsSubject(key, rk);
  });
}

/** A medicine (or one of its brand names) appears in the chart or the message. */
function onMedicine(names: string[], text: string): string | null {
  const t = ` ${text.toLowerCase().replace(/[^a-z0-9 -]+/g, " ")} `;
  for (const n of names) {
    for (const alias of [n, ...(BRANDS[n] ?? [])]) if (t.includes(` ${alias.toLowerCase()} `)) return n;
  }
  return null;
}

function readingHit(rule: ReadingRule, m: Mention): boolean {
  if (!m.numbers.length) return false;
  let nums = m.numbers;
  // A temperature written in Celsius (37.8) is compared in Fahrenheit.
  if (rule.subject === "temperature") nums = nums.map((n) => (n < 46 ? n * 1.8 + 32 : n));
  if (rule.systolicAtLeast !== undefined || rule.diastolicAtLeast !== undefined) {
    const [sys, dia] = nums;
    return (rule.systolicAtLeast !== undefined && sys >= rule.systolicAtLeast) || (rule.diastolicAtLeast !== undefined && dia !== undefined && dia >= rule.diastolicAtLeast);
  }
  if (rule.atLeast !== undefined) return Math.max(...nums) >= rule.atLeast;
  if (rule.below !== undefined) return Math.min(...nums) < rule.below;
  return false;
}

export function plainTriage(asks: Ask[], mentions: Mention[], lines: MessageLine[], chart: ChartLine[]): Triage {
  const reasons: UrgencyReason[] = [];
  const add = (level: Urgency, rule: string, text: string, line: string) => {
    const same = reasons.find((r) => r.rule === rule && r.level === level);
    if (same) {
      if (!same.lines.includes(line)) same.lines.push(line);
    } else reasons.push({ level, rule, text, lines: [line], source: "rule" });
  };
  const chartText = chart.map((c) => c.text).join("\n");
  const messageText = lines.map((l) => l.text).join("\n");
  const symptoms = mentions.filter((m) => m.kind === "symptom");

  for (const m of symptoms) {
    for (const rule of RULES.symptoms) {
      if (!matches(m.key, rule.keys)) continue;
      // "Not sure" counts as having it: urgency never waits on a maybe.
      if (m.status !== "absent") add(rule.level, rule.rule, rule.text, m.line);
      else if (rule.absentLevel) add(rule.absentLevel, `${rule.rule}_denied`, rule.text, m.line);
    }
    if (m.status === "absent") continue;
    for (const rule of RULES.withMedicine) {
      if (!matches(m.key, rule.keys)) continue;
      const med = onMedicine(rule.medicines, `${chartText}\n${messageText}`);
      if (med) add(rule.level, rule.rule, `${rule.text} (${med})`, m.line);
    }
  }
  for (const m of mentions.filter((x) => x.kind === "reading")) {
    for (const rule of RULES.readings) {
      if (subjectKey(rule.subject) !== m.key) continue;
      if (readingHit(rule, m)) {
        add(rule.level, rule.rule, `${rule.text}: the patient wrote ${m.value}`, m.line);
        break; // the rules for one subject run from most to least urgent
      }
    }
  }

  let level: Urgency = reasons.reduce<Urgency>((a, r) => higher(a, r.level), "routine");
  const nothingAsked = asks.every((a) => a.type === "thanks") && !symptoms.some((m) => m.status !== "absent");
  if (!reasons.length && nothingAsked) level = "no_reply";

  // Backstop: Text to JSON can miss a symptom. These words raise the message to at least "today".
  if (LEVEL_ORDER[level] < LEVEL_ORDER.today) {
    for (const w of RULES.words) {
      const re = new RegExp(w.pattern, "i");
      const hit = lines.find((l) => re.test(l.text));
      if (hit) {
        add("today", "words", `The message mentions ${w.text}. A person reads it today.`, hit.id);
        level = "today";
      }
    }
  }
  return { level, plain: level, reasons };
}

/** The reason that sets the level (the first at that level). */
export function mainReason(t: Triage): UrgencyReason | undefined {
  return t.reasons.find((r) => r.level === t.level);
}

/** A self-harm reason gets the crisis-line reply instead of the general one. */
export function isSelfHarm(t: Triage): boolean {
  return t.reasons.some((r) => r.level === "call_now" && (r.rule === "self_harm" || (r.source === "m1" && /suicid|self-harm|hurt(ing)? (him|her|them)?self|988/i.test(r.text))));
}
