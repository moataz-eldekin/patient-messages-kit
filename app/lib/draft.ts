/**
 * Steps 4 and 5: Sully M1 drafts the reply, then plain code checks it.
 *
 * M1 gets the message (one sentence per id), the asks plain code read from it, the chart snapshot (one line per
 * id), the clinic's details and plain code's urgency with its reasons. It returns JSON: its own look at the
 * urgency (it may raise the level, never lower it), a short reply in the patient's language, which sentence of
 * the reply answers which ask, and the chart lines it used.
 *
 * Plain code then checks the reply: every ask answered; every number in the message, a cited chart line or the
 * clinic's details; no medicine that is not in the chart or the message; no dose change; a pending result
 * never given a value; at most MAX_REPLY_WORDS words and reading grade MAX_REPLY_GRADE; the patient's language;
 * cited lines exist. A reply that fails gets one rewrite with the problems listed. One that still fails is kept
 * but marked: the clinician sees every failed check before sending.
 *
 * A call_now message gets no M1 draft: the reply is the fixed text in config/clinic.json.
 */
import clinic from "@/config/clinic.json";
import medicines from "@/config/medicines.json";
import { MAX_REPLY_GRADE, MAX_REPLY_WORDS } from "./config";
import { findQuote } from "./quote";
import { M1_MODEL, SullyError, chat, type ChatMessage, type ChatRequest } from "./sully";
import { numbersIn } from "./terms";
import { higher, isSelfHarm, LEVEL_ORDER } from "./urgency";
import type { ApiCall, Ask, ChartLine, CheckId, CheckResult, Draft, Issue, Language, Mention, Message, MessageLine, Triage, Urgency } from "./types";

type Clinic = typeof clinic;
const C = clinic as Clinic;
const MEDS = medicines as { generic: Record<string, string[]>; endings: string[] };

const LANG_NAME: Record<Language, string> = { en: "English", es: "Spanish", other: "the patient's language" };
const LEVELS: Urgency[] = ["no_reply", "routine", "today", "call_now"];

export function systemPrompt(language: Language): string {
  return `You draft a reply to a patient's message in a clinic's patient portal. The clinician reads, edits and approves every reply before it is sent; nothing you write is sent on its own. Plain code read the message, listed what the patient asks for (A1, A2 ...) and decided how urgent it is. Plain code checks your reply after you write it.

First, urgency. Plain code's level and reasons are given. Read the whole message yourself. Levels: "call_now" (needs care right away: chest pain, trouble breathing, stroke signs, thoughts of self-harm, heavy bleeding, fainting, a severe allergic reaction), "today" (a person should call today: a new rash after a new medicine, a fever, high or low home readings, worsening symptoms), "routine" (an answer in the usual time), "no_reply" (thanks or an update that asks for nothing). You may raise the level when the message gives a reason; cite the sentence ids (S1, S2 ...). You can never lower it: if you think it is lower, say so in the reason and keep plain code's level.

Then the reply, unless the level is call_now (then "reply" is null) or no_reply (then "reply" is null).
- Write to the patient as their care team ("we"), in ${LANG_NAME[language]}, in plain words: short sentences, common words, at most ${MAX_REPLY_WORDS - 30} words. Start with a greeting in the patient's language ("Hi" or "Hola") and their first name. Refer to the clinician by name (Dr. and last name), never with he or she.
- Answer every ask listed, except thanks. For each ask, copy the exact sentence of your reply that answers it into "answers".
- Use only facts in the chart lines and the message. Put the id of every chart line you use in "cites". Every number, date, dose and medicine name in your reply must come from a line you cite, from the message, or from the clinic details.
- Never start, stop or change a medicine or a dose, and never diagnose. Never write a dose the chart does not have, even to repeat what the patient asked for. If the patient asks for a change, say the clinician will review it, or that it needs a visit. You may say a refill of a medicine in the chart, at the dose in the chart, will be sent to their pharmacy.
- A result marked pending in the chart is not back yet: say so and that we will message them when it is. Give a result value only when the chart line has it.
- For scheduling, use the visit details in the chart exactly; to change a visit, say our front desk will call them or give the clinic phone number.
- When the level is "today", say a nurse will call them today.
- Never promise a date, a time or an outcome the chart does not give (for example that a form will be done by a deadline, or that a refill is approved): say who will handle it.
- Never tell the patient to stop, hold, skip or keep taking a medicine: say a nurse or the clinician will tell them what to do.
- No signature and no emergency instructions (no 911, no "if it gets worse, call..."): the app adds the signature and a fixed safety line. No dashes between clauses; use a comma or a new sentence.

Return JSON only:
{"urgency": {"level": "routine", "reason": "one sentence, citing ids like S2", "lines": ["S2"]}, "reply": "Hi ...", "answers": [{"ask": "A1", "sentence": "..."}], "cites": ["C4"]}`;
}

export function userMessage(m: Message, asks: Ask[], mentions: Mention[], triage: Triage, language: Language): string {
  const first = m.patient.name.split(/\s+/)[0];
  const p = m.patient;
  const reasons = triage.reasons.length ? triage.reasons.map((r) => `- ${r.level}: ${r.text} (${r.lines.join(", ")})`).join("\n") : "- none";
  const named = mentions.length ? mentions.map((x) => `- ${x.kind} ${x.subject}${x.value ? ` (${x.value})` : ""}${x.kind === "symptom" ? `, ${x.status}` : ""}, ${x.line}`).join("\n") : "- none";
  return [
    `Patient: ${p.name}${p.age !== undefined ? `, ${p.age}` : ""}${p.sex ? `, ${p.sex}` : ""}. First name: ${first}. Writes in: ${LANG_NAME[language]}.`,
    `Clinician: ${m.provider.name}, ${m.provider.credentials} (${m.provider.specialty}).`,
    `Clinic: ${C.name}. Phone ${C.phone}. Nurse line ${C.nurseLine}. Open ${C.hours}.`,
    `Message received: ${m.receivedAt.slice(0, 10)}.`,
    "",
    "Message:",
    ...m.lines.map((l) => `[${l.id}] ${l.text}`),
    "",
    "What the patient asks for (plain code):",
    ...asks.map((a) => `${a.id} (${a.type}, ${a.line}): ${a.what}`),
    "",
    "Symptoms, medicines and readings named (plain code):",
    named,
    "",
    "Chart:",
    ...m.chart.filter((c) => !c.heading).map((c) => `[${c.id}] (${c.section || "Chart"}) ${c.text}`),
    "",
    `Urgency from plain code: ${triage.level}. Reasons:`,
    reasons,
  ].join("\n");
}

export function draftRequest(messages: ChatMessage[]): ChatRequest {
  return { model: M1_MODEL, messages, temperature: 0, response_format: { type: "json_object" }, reasoning_effort: "none", max_completion_tokens: 1500 };
}

export async function callDraft(messages: ChatMessage[], label: string): Promise<{ raw: unknown; call: ApiCall }> {
  const { content, call } = await chat(draftRequest(messages), label);
  const raw = parseJson(content);
  if (!raw) throw new SullyError({ title: "The draft could not be read", message: "M1 did not return valid JSON. Draft it again; the request is in the API calls panel.", requestId: call.requestId }, call);
  return { raw, call };
}

export function parseJson(text: string): unknown {
  const t = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "");
  try {
    return JSON.parse(t);
  } catch {
    const a = t.indexOf("{");
    const b = t.lastIndexOf("}");
    if (a >= 0 && b > a) {
      try {
        return JSON.parse(t.slice(a, b + 1));
      } catch {
        return undefined;
      }
    }
    return undefined;
  }
}

export function rewriteMessage(issues: Issue[]): string {
  return `Plain code checked your answer and found these problems:\n${issues.map((i) => `- ${i.text}`).join("\n")}\nWrite the whole JSON again with these fixed. Keep everything else the same.`;
}

// ---------- The fixed lines the app adds ----------

export function signature(m: Message): string {
  return `${m.provider.name}, ${m.provider.credentials}\n${C.name}`;
}

function lang(l: Language): "en" | "es" {
  return l === "es" ? "es" : "en";
}

/** The safety line goes under every reply to a message that names a symptom or needs a call today. */
export function footerFor(m: Message, mentions: Mention[], level: Urgency, language: Language, triage?: Triage): string {
  if (triage?.reasons.some((r) => r.rule === "self_harm_denied" || (r.rule === "words" && /self-harm/.test(r.text)))) return `${C.crisisLine[lang(language)]}\n\n${signature(m)}`;
  const safety = level === "today" || mentions.some((x) => x.kind === "symptom" && x.status !== "absent") ? `${C.safetyLine[lang(language)]}\n\n` : "";
  return `${safety}${signature(m)}`;
}

export function safetyDraft(m: Message, triage: Triage, language: Language): Draft {
  const text = (isSelfHarm(triage) ? C.callNowSelfHarm : C.callNow)[lang(language)];
  return { source: "safety", text, footer: signature(m), answers: [], cites: [], language, checks: [], issues: [], attempts: 0, passed: true };
}

// ---------- Plain-code checks ----------

const LABELS: Record<CheckId, string> = {
  urgency: "Urgency raised only with a reason in the message",
  answers: "Every ask is answered",
  numbers: "Every number is in the message, a cited chart line or the clinic's details",
  medicines: "No medicine that is not in the chart or the message",
  doses: "No dose or medicine change",
  pending: "A pending result is never given a value",
  length: `At most ${MAX_REPLY_WORDS} words`,
  grade: `Reading grade ${MAX_REPLY_GRADE} or lower`,
  language: "In the patient's language",
  cites: "Cites only chart lines that exist",
  safety: "No emergency instructions of its own (the app adds the safety line)",
};

type RawDraft = { urgency?: { level?: unknown; reason?: unknown; lines?: unknown }; reply?: unknown; answers?: unknown; cites?: unknown };

const ids = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").map((x) => x.toUpperCase().replace(/[[\]\s]/g, "")) : []);

export type CheckedDraft = {
  m1Level?: Urgency;
  m1Reason?: { text: string; lines: string[] };
  reply: string | null;
  answers: Draft["answers"];
  cites: string[];
  checks: CheckResult[];
  issues: Issue[];
};

/** Every number in the clinic's own words (phone numbers are taken out of the reply whole before numbers are read). */
const CLINIC_STRINGS = [C.phone, C.nurseLine, ...C.allowedNumbers].sort((a, b) => b.length - a.length);

const PENDING_WORDS = /(pending|not back|not in yet|not ready|not available yet|still waiting|still being|not resulted|todav[ií]a no|pendiente|a[uú]n no|no (han|ha) llegado)/i;
const DATES = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec|enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)[a-z]*\.?\s+\d{1,2}(st|nd|rd|th)?(,?\s+\d{4})?|\b\d{1,2}\s+de\s+[a-z]+|\b(19|20)\d{2}\b/gi;
const TEST_NAMES: Array<[RegExp, RegExp]> = [
  [/lipid|cholesterol/i, /cholesterol|lipid|ldl|hdl|triglycer|colesterol/i],
  [/a1c|hemoglobin a1c|glycated/i, /a1c|average sugar|az[uú]car promedio/i],
  [/tsh|thyroid/i, /thyroid|tsh|tiroides/i],
  [/cbc|blood count/i, /blood count|cbc|hemoglobin|recuento/i],
  [/cmp|bmp|metabolic|kidney|creatinine/i, /kidney|metabolic|creatinine|electrolyte|ri[ñn][oó]n/i],
  [/urine|urinalysis|ua\b/i, /urine|orina/i],
  [/x-?ray|imaging|ct|mri|ultrasound/i, /x-?ray|scan|imaging|ct|mri|ultrasound|radiograf/i],
];

const DOSE_CHANGE = /\b(increase|double|raise|decrease|lower|reduce|cut|halve|stop|start|switch|change|add|aumentar|aumente|duplicar|duplique|doblar|disminuir|disminuya|bajar|baje|suspender|suspenda|deje de tomar|dejar de tomar|empiece a tomar|cambiar|cambie)\b/gi;
const DOSE_OBJECT = /\b(dose|doses|dosage|mg|mcg|units|tablet|tablets|pill|pills|medicine|medication|dosis|pastilla|pastillas|medicamento|medicina|tableta|tabletas)\b/i;
/** Stopping, holding or skipping a medicine is a change too, even worded as "do not take". */
const HOLD = /(\b(do not|don't|stop|quit|hold|skip|pause)\s+(taking\s+|take\s+|using\s+|use\s+)?(your\s+|the\s+|any\s+|another\s+|more\s+|next\s+|this\s+|tonight's\s+|today's\s+|tomorrow's\s+|a\s+)?(dose|doses|pill|pills|tablet|tablets|medicine|medication|antibiotic|it)\b)|(\b(skip|hold|pause)\b[^.,]{0,25}\b(dose|doses|pill|pills|tablet|tablets)\b)|(\bkeep (taking|using)\b)|(\bno (tome|tomar|use|siga tomando)\b)|(\b(deje|dejar|dejen) de tomar\b)|(\bsiga tomando\b)|(\bcontin[uú]e tomando\b)|(\bsuspend(a|er)\b)|(\b(take|tome|tomar)\s+(twice|double|half|an extra|extra|another|el doble|la mitad|otra|una dosis extra)\b)/gi;
/** Clause breaks: a decision handed to someone in one clause does not cover the next ("..., so double it"). */
const CLAUSES = /[,;:]|\s(?:so|and|but|then|y|pero|así que|entonces)\s/i;
/** The clause hands the decision to someone: "Dr. Rivera will review whether to...". A bare "if" or "before" does not. */
const DEFERRED = /\b(whether|decide|decides|will decide|to decide|if any|any change|si debe|si necesita|si hay|decidir[aá]?|cualquier cambio)\b/i;
/** "Do not change your dose", "do not make any change", "no cambie la dosis": the negation sits right before the verb. */
const NEGATED = /\b(not|never|don't|do not|no|nunca)\s+((make|any|a|your|the|hacer|ning[uú]n|ninguna)\s+){0,2}$/i;
/** The clause restates what the patient asked ("we understand you would like to change your dose"). Not after "if", "since" or "so". */
const REPORTED = /\b(you would like to|you'd like to|you want to|you wish to|you asked (us )?(to|about|whether|if)|you are asking (to|about|whether|if)|your (request|question) (to|about)|asking (us )?(to|about|whether|if)|quiere|desea|le gustar[ií]a|pregunta si|pregunt[oó] si)\s+(\w+\s+){0,3}$/i;
const CONDITIONAL = /\b(if|since|as|because|so|si|como|ya que|porque|cuando|when)\b/i;
/** A dose in the reply: a number with a dose unit (not mg/dL). It must be a dose on a medicine line of the chart. */
const DOSE_NUM = /(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\s*(mg(?!\s*\/)|mcg|micrograms?|milligrams?|units?|ml(?!\s*\/)|tabs?|tablets?|pills?|puffs?|pastillas?|tabletas?)\b/gi;
const doseNumber = (t: string) => Number(t.replace(/,/g, ""));
/** Emergency instructions belong to the fixed safety line, not the drafted body. */
const EMERGENCY = /\b(911|988|emergency room|sala de emergencias|emergencias)\b|\b(if|si)\b[^.]*\b(breath(?!\w*\s+test)\w*|respirar|swell\w*|swollen|hinch\w*|chest|pecho|faint\w*|desmay\w*)\b[^.]*(?<!\b(will|'ll|to|va a|le|lo|la)\s)\b(call|llame|go to|vaya|seek|busque)\b(?!\s+you\b)/i;

function words(text: string): string[] {
  return text.match(/[A-Za-zÀ-ÿ0-9']+/g) ?? [];
}

/** Flesch-Kincaid grade, a rough syllable count. English only. */
export function readingGrade(text: string): number {
  const ws = words(text).filter((w) => /[a-z]/i.test(w));
  const sents = Math.max(1, (text.match(/[.!?]+(\s|$)/g) ?? []).length);
  if (!ws.length) return 0;
  const syl = ws.reduce((n, w) => {
    const v = w.toLowerCase().replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, "").replace(/^y/, "").match(/[aeiouy]{1,2}/g);
    return n + Math.max(1, v ? v.length : 1);
  }, 0);
  return 0.39 * (ws.length / sents) + 11.8 * (syl / ws.length) - 15.59;
}

const ES = new Set(["el", "la", "los", "las", "de", "que", "y", "en", "por", "para", "usted", "su", "sus", "le", "una", "es", "está", "gracias", "hola", "con", "su", "del", "nuestra", "nuestro", "le", "hoy", "si"]);
const EN = new Set(["the", "and", "you", "your", "to", "of", "is", "for", "we", "with", "will", "our", "today", "this", "that", "hi", "if", "be"]);
export function detectLanguage(text: string): Language {
  const ws = words(text.toLowerCase());
  const es = ws.filter((w) => ES.has(w)).length;
  const en = ws.filter((w) => EN.has(w)).length;
  if (es === 0 && en === 0) return "other";
  return es > en ? "es" : "en";
}

/** Medicine names (generic, brand, or a typical drug ending) in a text, as their generic names. */
export function medicinesIn(text: string): string[] {
  const t = ` ${text.toLowerCase().replace(/[^a-z0-9 -]+/g, " ").replace(/\s+/g, " ")} `;
  const found = new Set<string>();
  for (const [generic, brands] of Object.entries(MEDS.generic)) {
    for (const n of [generic, ...brands]) if (t.includes(` ${n} `)) found.add(generic);
  }
  for (const w of t.split(" ")) {
    if (w.length < 7) continue;
    if (MEDS.endings.some((e) => w.endsWith(e)) && ![...found].some((g) => g.includes(w) || w.includes(g))) found.add(w);
  }
  return [...found];
}

function nums(text: string): number[] {
  let t = text;
  for (const s of CLINIC_STRINGS) t = t.split(s).join(" ");
  return numbersIn(t.replace(/\b(\d{1,2}):(\d{2})\b/g, "$1 $2"));
}

export function checkDraft(raw: unknown, m: Message, asks: Ask[], triage: Triage, language: Language): CheckedDraft {
  const r = (raw && typeof raw === "object" ? raw : {}) as RawDraft;
  const issues: Issue[] = [];
  const fail = (check: CheckId, text: string) => issues.push({ check, text });
  const msgIds = new Set(m.lines.map((l) => l.id));
  const chartById = new Map(m.chart.filter((c) => !c.heading).map((c) => [c.id, c]));

  // Urgency: M1 may raise the level with a reason in the message. A lower level is noted and ignored.
  let m1Level: Urgency | undefined;
  let m1Reason: CheckedDraft["m1Reason"];
  const lvl = typeof r.urgency?.level === "string" && LEVELS.includes(r.urgency.level as Urgency) ? (r.urgency.level as Urgency) : undefined;
  if (!lvl) fail("urgency", 'Give "urgency.level" as one of call_now, today, routine, no_reply.');
  else {
    m1Level = lvl;
    const lines = ids(r.urgency?.lines).filter((x) => msgIds.has(x));
    const reason = typeof r.urgency?.reason === "string" ? r.urgency.reason.trim() : "";
    m1Reason = { text: reason, lines };
    if (LEVEL_ORDER[lvl] > LEVEL_ORDER[triage.level] && (!lines.length || !reason)) {
      fail("urgency", `You raised the level to ${lvl}: give the reason and the message sentence ids (S1, S2 ...) it rests on.`);
    }
  }
  const level = lvl ? higher(triage.level, lvl) : triage.level;

  // House style: no long dashes in a patient reply.
  const reply = typeof r.reply === "string" && r.reply.trim() ? r.reply.trim().replace(/\s*[\u2014\u2013]\s*/g, ", ") : null;
  const answers: Draft["answers"] = [];
  const cites = ids(r.cites);

  if (level === "call_now" || (level === "no_reply" && !reply)) {
    return { m1Level, m1Reason, reply: null, answers, cites: [], checks: summarize(issues, ["urgency"]), issues };
  }
  if (!reply) {
    fail("answers", "Write the reply: this message needs one.");
    return { m1Level, m1Reason, reply: null, answers, cites, checks: summarize(issues, ["urgency", "answers"]), issues };
  }

  // Every ask answered with a sentence that is really in the reply.
  const given = Array.isArray(r.answers) ? (r.answers as Array<Record<string, unknown>>) : [];
  for (const a of asks.filter((x) => x.type !== "thanks")) {
    const g = given.find((x) => typeof x.ask === "string" && x.ask.toUpperCase().trim() === a.id);
    const sentence = typeof g?.sentence === "string" ? g.sentence.trim() : "";
    const found = !!sentence && !!findQuote(reply, sentence);
    answers.push({ ask: a.id, sentence, found });
    if (!sentence) fail("answers", `${a.id} (${a.what}) has no answer. Answer it in the reply and copy that sentence into "answers".`);
    else if (!found) fail("answers", `The sentence given for ${a.id} is not in the reply word for word. Copy it exactly.`);
  }

  // Cited chart lines exist.
  const badCites = cites.filter((c) => !chartById.has(c));
  if (badCites.length) fail("cites", `Cited chart lines that do not exist: ${badCites.join(", ")}.`);
  const cited = cites.filter((c) => chartById.has(c)).map((c) => chartById.get(c)!.text);

  // Numbers: from the message, a cited chart line, or the clinic's details.
  const messageText = m.lines.map((l) => l.text).join(" ");
  const allowed = new Set([...nums(messageText), ...cited.flatMap(nums)]);
  const uncitedChart = new Set([...m.chart].filter((c) => !c.heading && !cites.includes(c.id)).flatMap((c) => nums(c.text)));
  const extra = [...new Set(nums(reply))].filter((n) => !allowed.has(n));
  for (const n of extra) {
    if (uncitedChart.has(n)) fail("numbers", `${n} is in the chart but its line is not in "cites". Cite the chart line it comes from.`);
    else fail("numbers", `${n} is not in the message, the chart or the clinic's details. Take it out.`);
  }

  // Medicines: only ones in the chart or the message.
  const known = new Set([...medicinesIn(m.chart.map((c) => c.text).join(" ")), ...medicinesIn(messageText)]);
  const newMeds = medicinesIn(reply).filter((x) => !known.has(x));
  if (newMeds.length) fail("medicines", `${newMeds.join(", ")} ${newMeds.length === 1 ? "is" : "are"} not in the chart or the message. Never suggest a medicine; the clinician decides.`);

  // No dose or medicine change (a change the clinician will review, or a "do not change", is fine).
  for (const s of reply.split(/(?<=[.!?])\s+/)) {
    const hold = [...s.matchAll(HOLD)].find((mt) => {
      // The clause that holds the words must hand the decision to someone ("a nurse will tell you whether to keep taking it").
      const upto = s.slice(0, mt.index! + mt[0].length);
      const clause = upto.split(CLAUSES).pop() ?? upto;
      return !DEFERRED.test(clause);
    });
    if (hold) {
      fail("doses", `"${s.trim()}" tells the patient to stop, hold or keep taking a medicine. Never decide that: say a nurse or the clinician will tell them what to do.`);
      continue;
    }
    const sentenceNamesMed = DOSE_OBJECT.test(s) || medicinesIn(s).length > 0;
    const clauses: string[] = [];
    for (const piece of s.split(CLAUSES)) if (piece !== undefined) clauses.push(piece);
    let flagged = false;
    for (const clause of clauses) {
      for (const mt of clause.matchAll(DOSE_CHANGE)) {
        const before = clause.slice(0, mt.index);
        const after = clause.slice(mt.index! + mt[0].length);
        // "double it", "take them": a pronoun counts when the sentence names a dose or a medicine.
        const pronoun = /^\s*(it|them|that|this one|la|lo|las|los)\b/i.test(after) && sentenceNamesMed;
        const object = DOSE_OBJECT.test(after.slice(0, 60)) || medicinesIn(after.slice(0, 60)).length > 0 || pronoun;
        if (!object) continue;
        if (NEGATED.test(before)) continue;
        if (DEFERRED.test(clause)) continue;
        if (REPORTED.test(before) && !CONDITIONAL.test(before)) continue;
        fail("doses", `"${s.trim()}" changes a medicine or a dose. Never change one: say the clinician will review it.`);
        flagged = true;
        break;
      }
      if (flagged) break;
    }
  }

  // Every dose in the reply is a dose in the chart (a dose the patient asked for is not one to repeat).
  // Doses are matched per medicine: a sentence about metformin may only give a metformin dose from the chart.
  const WORDS: Record<string, string> = { one: "1", two: "2", three: "3", four: "4", half: "0.5", una: "1", uno: "1", dos: "2", tres: "3" };
  const withDigits = (t: string) => t.replace(/\b(one|two|three|four|half|una|uno|dos|tres)\b(?=\s+(tablets?|pills?|puffs?|tabs?|pastillas?|tabletas?)\b)/gi, (w) => WORDS[w.toLowerCase()]);
  const medLines = m.chart.filter((c) => !c.heading && /medic|medicamento/i.test(c.section));
  const dosesOf = (lines: typeof medLines) => new Set(lines.flatMap((c) => [...withDigits(c.text).matchAll(DOSE_NUM)].map((d) => doseNumber(d[1]))));
  for (const s of reply.split(/(?<=[.!?])\s+/)) {
    const meds = medicinesIn(s);
    const own = meds.length ? medLines.filter((c) => medicinesIn(c.text).some((x) => meds.includes(x))) : medLines;
    const allowedDoses = dosesOf(own.length ? own : medLines);
    for (const mt of s.matchAll(DOSE_NUM)) {
      if (!allowedDoses.has(doseNumber(mt[1]))) fail("doses", `"${mt[0]}" is not a dose in the chart${meds.length ? ` for ${meds.join(", ")}` : ""}. Give only the chart's dose, never a dose the patient asked for.`);
    }
  }

  // Emergency instructions: the app adds a fixed safety line, so the drafted body must not give its own.
  for (const s of reply.split(/(?<=[.!?])\s+/)) {
    if (EMERGENCY.test(s)) fail("safety", `"${s.trim()}" gives emergency instructions. Leave them out: the app adds a fixed safety line under the reply.`);
  }

  // A pending result: never a value, and the reply says it is not back yet.
  const pending = m.chart.filter((c) => !c.heading && /pending|not resulted|in process|ordered/i.test(c.text) && !/\d+(\.\d+)?\s*(mg\/dl|%|mmol|u\/l|ng|pg|g\/dl)/i.test(c.text));
  for (const p of pending) {
    const names = TEST_NAMES.find(([chartName]) => chartName.test(p.text))?.[1];
    if (!names) continue;
    const asked = asks.some((a) => a.type === "result" && names.test(a.what));
    const sentences = reply.split(/(?<=[.!?])\s+/).filter((s) => names.test(s));
    // A value is any number left once dates are taken out ("Dec 11, 2026" is fine; "LDL 96" is not).
    const valueGiven = sentences.some((s) => !PENDING_WORDS.test(s) && /\d/.test(s.replace(DATES, " ")));
    const saysPending = sentences.some((s) => PENDING_WORDS.test(s));
    if (valueGiven || (asked && !saysPending)) {
      fail("pending", `${p.id} (${p.text}) is pending. Say it is not back yet and that we will message them when it is, with no value.`);
    }
  }

  const wc = words(reply).length;
  if (wc > MAX_REPLY_WORDS) fail("length", `The reply is ${wc} words. Keep it to ${MAX_REPLY_WORDS - 30} or fewer.`);
  if (language === "en") {
    const g = readingGrade(reply);
    if (g > MAX_REPLY_GRADE) fail("grade", `The reading grade is ${g.toFixed(1)}. Use shorter sentences and common words (grade ${MAX_REPLY_GRADE} or lower).`);
  }
  if (language !== "other" && detectLanguage(reply) !== language) fail("language", `The patient wrote in ${LANG_NAME[language]}. Write the reply in ${LANG_NAME[language]}.`);

  return { m1Level, m1Reason, reply, answers, cites, checks: summarize(issues), issues };
}

function summarize(issues: Issue[], only?: CheckId[]): CheckResult[] {
  return (only ?? (Object.keys(LABELS) as CheckId[])).map((id) => {
    const mine = issues.filter((i) => i.check === id);
    return { id, label: LABELS[id], pass: mine.length === 0, detail: mine.length ? mine.map((i) => i.text).join(" ") : "Passed" };
  });
}

/** The ids M1 is told about, for the eval. */
export function sentenceIds(lines: MessageLine[], chart: ChartLine[]): string[] {
  return [...lines.map((l) => l.id), ...chart.map((c) => c.id)];
}
