/**
 * The whole run for one message:
 *   1. the message was split into sentences and the chart into lines when it was added (lib/parse.ts)
 *   2. Sully Text to JSON reads the message: asks, symptoms, medicines, home readings (lib/extract.ts, cached)
 *   3. plain code sets the urgency from config/red-flags.json (lib/urgency.ts)
 *   4. call_now: no draft, the fixed "get care now" reply. Otherwise Sully M1 takes a second look at the urgency
 *      (it can only raise it) and drafts the reply (lib/draft.ts)
 *   5. plain code checks the draft; one rewrite; a draft that still fails is kept and marked
 *   6. the clinician edits, then sends it or hands the message to the nurse or scheduling team (setDecision)
 *
 * Never runs twice at once, and never retries a billable request.
 */
import { isDemoMode } from "./config";
import { footerFor, callDraft, checkDraft, type CheckedDraft, draftRequest, rewriteMessage, safetyDraft, systemPrompt, userMessage } from "./draft";
import { toAppError } from "./errors";
import { buildRead, hashText, MESSAGE_SCHEMA, messageBlock, readKey, readMessage } from "./extract";
import { demoResults } from "./samples";
import { demoCall, SullyError, TEXT_TO_JSON_PATH, type ChatMessage } from "./sully";
import { getMessage, updateMessage } from "./store";
import { higher, LEVEL_ORDER, plainTriage } from "./urgency";
import type { ApiCall, Decision, DecisionAction, Draft, Message, Read } from "./types";

const STALE_MS = 10 * 60_000;

export type RunHooks = {
  /** Called before each billable call. Return false to stop (for example a daily cap). */
  allowCall?: () => Promise<boolean>;
};

/** Marks the run as started. Returns false if one is already in progress. */
export async function claimRun(id: string): Promise<boolean> {
  let claimed = false;
  await updateMessage(id, (m) => {
    const running = m.run.status === "running" && m.run.startedAt && Date.now() - new Date(m.run.startedAt).getTime() < STALE_MS;
    if (running || m.decision) return;
    m.run = { status: "running", startedAt: new Date().toISOString(), progress: "Reading the message" };
    claimed = true;
  });
  return claimed;
}

/** The key M1's recorded draft is saved under: the exact messages it was sent. */
export function draftKey(messages: ChatMessage[]): string {
  return hashText(JSON.stringify(messages));
}

export async function runMessage(id: string, hooks: RunHooks = {}): Promise<Message | undefined> {
  const start = await getMessage(id);
  if (!start) return undefined;
  const demo = isDemoMode();
  const recorded = await demoResults(start.sample);
  const calls: ApiCall[] = [];
  let limited = false;
  const allow = async () => {
    if (demo) return false;
    if (!hooks.allowCall) return true;
    const ok = await hooks.allowCall();
    if (!ok) limited = true;
    return ok;
  };
  const cannot = () =>
    limited
      ? Object.assign(new Error("limit"), { appError: { title: "Today's live limit is used up", message: "This shared demo has used today's live Sully calls. Try a sample message, which replays a recorded run, or come back tomorrow." } })
      : Object.assign(new Error("demo"), { appError: { title: "Demo mode reads only the sample messages", message: "There are no Sully keys in .env.local, so nothing was read and no reply was drafted. Add your keys to read your own messages." } });

  try {
    // Step 2: Text to JSON reads the message (cached by the schema and the text).
    const key = readKey(start.lines);
    let raw = start.read?.key === key ? start.read.raw : undefined;
    if (raw === undefined) {
      const body = { text: messageBlock(start.lines), schema: MESSAGE_SCHEMA };
      if (await allow()) {
        try {
          const r = await readMessage(start.lines);
          raw = r.raw;
          calls.push(r.call);
        } catch (err) {
          if (err instanceof SullyError) calls.push(err.call);
          throw err;
        }
      } else if (recorded?.read[key] !== undefined) {
        raw = recorded.read[key];
        calls.push(recordedCall("Read the message", body, { data: raw }, TEXT_TO_JSON_PATH, demo));
      } else throw cannot();
    }
    const { language, asks, mentions } = buildRead(raw, start.lines);

    // Step 3: plain code's urgency.
    await updateMessage(id, (m) => void (m.run.progress = "Checking how urgent it is"));
    const triage = plainTriage(asks, mentions, start.lines, start.chart);

    // Steps 4 and 5: M1's second look and the draft, unless plain code already says call now.
    let draft: Draft | undefined;
    let m1: unknown;
    let dKey: string | undefined;
    if (triage.level === "call_now") {
      draft = safetyDraft(start, triage, language);
    } else {
      await updateMessage(id, (m) => void (m.run.progress = triage.level === "no_reply" ? "Asking M1 for a second look" : "Drafting the reply"));
      const messages: ChatMessage[] = [
        { role: "system", content: systemPrompt(language) },
        { role: "user", content: userMessage(start, asks, mentions, triage, language) },
      ];
      dKey = draftKey(messages);
      // A sample's recorded draft is keyed by the exact messages; one recorded draft also serves another provider.
      const recordedDrafts = Object.values(recorded?.drafts ?? {});
      const replay = recorded?.drafts[dKey] ?? (recordedDrafts.length === 1 ? recordedDrafts[0] : undefined);
      let attempts = 0;
      // M1's urgency from every attempt: a raise in the first draft counts even if the rewrite drops it.
      const looks: CheckedDraft[] = [];
      if (await allow()) {
        const first = await callDraft(messages, "Draft the reply");
        calls.push(first.call);
        m1 = first.raw;
        attempts = 1;
        const c = checkDraft(m1, start, asks, triage, language);
        looks.push(c);
        if (c.issues.length && (await allow())) {
          const again = await callDraft([...messages, { role: "assistant", content: JSON.stringify(m1) }, { role: "user", content: rewriteMessage(c.issues) }], "Draft the reply again");
          calls.push(again.call);
          m1 = again.raw;
          attempts = 2;
        }
      } else if (replay !== undefined) {
        m1 = replay;
        attempts = 1;
        calls.push(recordedCall("Draft the reply", draftRequest(messages), { choices: [{ message: { content: JSON.stringify(replay) } }] }, undefined, demo));
      } else throw cannot();

      const c = checkDraft(m1, start, asks, triage, language);
      looks.push(c);
      // Raising is always the safe direction: apply the highest level M1 gave, even without a cited sentence.
      for (const look of looks) {
        if (!look.m1Level) continue;
        triage.m1 = triage.m1 ? higher(triage.m1, look.m1Level) : look.m1Level;
        if (LEVEL_ORDER[look.m1Level] <= LEVEL_ORDER[triage.level]) continue;
        const lines = look.m1Reason?.lines ?? [];
        const text = look.m1Reason?.text || "M1 raised the level without giving a reason.";
        triage.reasons.push({ level: look.m1Level, rule: "m1", text: lines.length ? text : `${text} (M1 cited no sentence.)`, lines, source: "m1" });
        triage.level = higher(triage.level, look.m1Level);
      }
      if (triage.level === "call_now") draft = safetyDraft(start, triage, language);
      else if (c.reply) {
        draft = {
          source: "m1",
          text: c.reply,
          footer: footerFor(start, mentions, triage.level, language, triage),
          answers: c.answers,
          cites: c.cites,
          language,
          checks: c.checks,
          issues: c.issues,
          attempts,
          passed: c.issues.length === 0,
        };
      } else if (triage.level !== "no_reply") {
        draft = { source: "none", text: "", footer: footerFor(start, mentions, triage.level, language, triage), answers: [], cites: [], language, checks: c.checks, issues: c.issues, attempts, passed: false };
      }
    }

    const read: Read = { language, asks, mentions, triage, draft, raw, m1, draftKey: dKey, key, at: new Date().toISOString() };
    return await updateMessage(id, (m) => {
      m.read = read;
      m.run = {
        status: "done",
        startedAt: m.run.startedAt,
        finishedAt: new Date().toISOString(),
        result: { asks: asks.length, level: triage.level, drafted: draft?.source === "m1", passed: draft?.passed ?? true },
      };
      m.calls.push(...calls.splice(0));
      m.log.push({ at: new Date().toISOString(), by: "App", text: `Read the message: ${triage.level.replace("_", " ")}${draft ? (draft.source === "safety" ? ", get-care-now reply ready" : draft.source === "m1" ? `, draft ${draft.passed ? "passed" : "failed"} the checks` : ", no draft") : ", nothing to answer"}.` });
    });
  } catch (err) {
    return await updateMessage(id, (m) => {
      m.run = { ...m.run, status: "error", finishedAt: new Date().toISOString(), progress: undefined, error: toAppError(err) };
      m.calls.push(...calls.splice(0));
      if (err instanceof SullyError && !m.calls.some((x) => x.id === err.call.id)) m.calls.push(err.call);
    });
  }
}

const ACTION_LOG: Record<DecisionAction, string> = {
  sent: "Sent the reply",
  nurse: "Sent to the nurse team",
  scheduling: "Sent to the scheduling team",
  no_reply: "Closed with no reply",
};

/** Saves the clinician's decision. Sending is simulated: the kit records it; connect your portal to send it. */
export async function setDecision(id: string, input: { action: DecisionAction; text: string; note: string; called?: boolean }, by: string): Promise<Message | undefined> {
  return updateMessage(id, (m) => {
    if (!m.read || m.decision) return;
    const draft = m.read.draft;
    const original = draft ? [draft.text, draft.footer].filter(Boolean).join("\n\n") : "";
    const text = input.text.replace(/\r\n/g, "\n").trim().slice(0, 4000);
    const callNow = m.read.triage.level === "call_now";
    const decision: Decision = { action: input.action, text, edited: text !== original.trim(), note: input.note.trim().slice(0, 500), called: callNow ? Boolean(input.called) : undefined, by, at: new Date().toISOString() };
    m.decision = decision;
    m.log.push({ at: decision.at, by, text: `${ACTION_LOG[input.action]}${input.action === "sent" ? (decision.edited ? " (edited)" : " (as drafted)") : ""}${decision.called ? ". Confirmed the patient was called" : ""}${decision.note ? `: ${decision.note}` : ""}.` });
  });
}

/** Opens a closed message again (the decision is kept in the log). */
export async function reopen(id: string, by: string): Promise<Message | undefined> {
  return updateMessage(id, (m) => {
    if (!m.decision) return;
    delete m.decision;
    m.log.push({ at: new Date().toISOString(), by, text: "Opened the message again." });
  });
}

function recordedCall(label: string, body: unknown, response: unknown, path: string | undefined, demo: boolean): ApiCall {
  const call = demoCall(`${label}${demo ? "" : " (recorded)"}`, body, response, path);
  call.note = demo ? "Demo mode: this request was not sent. The response is a recorded live run." : "Today's live limit is used up, so this is a recorded live run. The request was not sent.";
  return call;
}
