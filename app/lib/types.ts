// Shared types used by the server and the browser.

export type Credential = "MD" | "DO" | "NP" | "PA" | "RN" | "Other";

/** admin manages accounts; provider works their own inbox. */
export type Role = "admin" | "provider";

export type ProviderProfile = {
  credentials: Credential;
  specialty: string;
  npi?: string;
};

/** A logged-in account as the app sees it (never includes the password hash). */
export type User = {
  id: string;
  role: Role;
  email: string;
  name: string;
  createdAt: string;
} & Partial<ProviderProfile>;

/** A provider account: a user with a profile. */
export type Provider = User & ProviderProfile & { role: "provider" };

/** What is saved in data/accounts.json. */
export type StoredAccount = User & { passwordHash: string };

/** A friendly error that is safe to show in the UI. */
export type AppError = {
  title: string;
  message: string;
  status?: number | null;
  code?: string;
  requestId?: string;
};

/** One request made to Sully, recorded for the developer panel. */
export type ApiCall = {
  id: string;
  label: string;
  method: string;
  path: string;
  requestHeaders: Record<string, string>;
  requestBody?: string; // truncated for display
  status: number | null;
  ok: boolean;
  latencyMs: number;
  requestId?: string;
  responsePreview?: string;
  error?: string;
  curl: string;
  demo: boolean;
  note?: string;
  usage?: { promptTokens: number; completionTokens: number };
  at: string;
};

export type ToolCall = { id: string; type: "function"; function: { name: string; arguments: string } };

// ---------- The message and the chart ----------

/** One sentence of the patient's message. `S3` = the 3rd. */
export type MessageLine = { id: string; n: number; text: string };

/** One line of the chart snapshot: a list item or a heading. `C4` = the 4th. */
export type ChartLine = { id: string; n: number; section: string; text: string; heading?: boolean };

export type Language = "en" | "es" | "other";

// ---------- Step 2: what Text to JSON read ----------

/**
 * refill      a refill of a medicine
 * result      a question about a test result
 * symptom     a new or ongoing symptom, or how they are doing
 * medication  a question about a medicine: a dose change, a side effect, how to take it
 * scheduling  book, move or cancel a visit
 * form        a form, letter or work note
 * billing     a bill or insurance question
 * thanks      thanks or an update that asks for nothing
 * other       anything else
 */
export type AskType = "refill" | "result" | "symptom" | "medication" | "scheduling" | "form" | "billing" | "thanks" | "other";

/** One thing the patient asks for. `A2` = the 2nd. */
export type Ask = { id: string; type: AskType; what: string; line: string; quote: string | null; found: boolean };

/** A symptom, medicine or home reading the message names. */
export type Mention = {
  id: string;
  kind: "symptom" | "medication" | "reading";
  /** As Text to JSON gave it ("chest tightness", "metformin", "blood pressure"). */
  subject: string;
  /** Plain code: the matching key (synonyms mapped: "chest tightness" -> "chest pain"). */
  key: string;
  value: string | null;
  /** Plain code: the numbers in the value ("192/118" -> [192, 118]). */
  numbers: number[];
  /** Symptoms: present = has it; absent = says they do not have it; uncertain = not sure. */
  status: "present" | "absent" | "uncertain";
  line: string;
  quote: string | null;
  /** True when the quote was found word for word in its sentence. */
  found: boolean;
};

// ---------- Step 3: urgency ----------

/** call_now = needs care right away, no draft; today = a person calls today; routine = a reply in the usual time; no_reply = nothing to answer. */
export type Urgency = "call_now" | "today" | "routine" | "no_reply";

export type UrgencyReason = {
  level: Urgency;
  /** The rule in config/red-flags.json, or "m1" when M1 raised it. */
  rule: string;
  text: string;
  lines: string[];
  source: "rule" | "m1";
};

export type Triage = {
  level: Urgency;
  /** What plain code decided before M1 looked. */
  plain: Urgency;
  /** What M1 said, when it was asked. It can raise the level, never lower it. */
  m1?: Urgency;
  reasons: UrgencyReason[];
};

// ---------- Steps 4 and 5: the draft and its checks ----------

export type CheckId = "answers" | "numbers" | "medicines" | "doses" | "pending" | "length" | "grade" | "language" | "cites" | "urgency" | "safety";
export type Issue = { check: CheckId; text: string };
export type CheckResult = { id: CheckId; label: string; pass: boolean; detail: string };

export type Draft = {
  /** safety = the fixed "get care now" reply from config/clinic.json; m1 = M1's draft; none = a reply is needed but M1 wrote none. */
  source: "m1" | "safety" | "none";
  /** The reply body (without the greeting's safety line and signature the app adds). */
  text: string;
  /** The fixed lines the app adds after the body: the safety line (when symptoms are named) and the signature. */
  footer: string;
  /** Which sentence of the reply answers which ask. */
  answers: Array<{ ask: string; sentence: string; found: boolean }>;
  /** Chart lines the reply uses. */
  cites: string[];
  language: Language;
  checks: CheckResult[];
  issues: Issue[];
  /** 1 = M1's first try passed, 2 = after the one rewrite, 0 = no M1 call. */
  attempts: number;
  passed: boolean;
};

export type Read = {
  language: Language;
  asks: Ask[];
  mentions: Mention[];
  triage: Triage;
  /** No draft when nothing needs an answer. */
  draft?: Draft;
  /** Text to JSON's output (cached by key). */
  raw: unknown;
  /** M1's JSON for the kept attempt (the eval saves it to replay the sample in demo mode). */
  m1?: unknown;
  /** The key M1's draft is replayed under in demo mode: a hash of the first messages M1 was sent. */
  draftKey?: string;
  key: string;
  at: string;
};

export type RunInfo = { asks: number; level: Urgency; drafted: boolean; passed: boolean };

export type Step<T> = {
  status: "idle" | "running" | "done" | "error";
  startedAt?: string;
  finishedAt?: string;
  progress?: string;
  result?: T;
  error?: AppError;
};

/** sent = the reply was approved and sent; nurse / scheduling = handed to that team; no_reply = closed without a reply. */
export type DecisionAction = "sent" | "nurse" | "scheduling" | "no_reply";
export type Decision = {
  action: DecisionAction;
  text: string;
  edited: boolean;
  note: string;
  /** Call now only: the clinician confirmed the patient was called (or a nurse is calling) before closing. */
  called?: boolean;
  by: string;
  at: string;
};

export type LogEntry = { at: string; by: string; text: string };

// ---------- Messages ----------

export type Message = {
  id: string;
  createdAt: string;
  updatedAt: string;
  demo: boolean;
  /** Whose inbox it is in. */
  provider: Pick<Provider, "id" | "name" | "credentials" | "specialty">;
  patient: { name: string; age?: number; sex?: string };
  subject: string;
  /** When the patient sent it (ISO date and time). */
  receivedAt: string;
  body: string;
  chartText: string;
  lines: MessageLine[];
  chart: ChartLine[];
  sample?: string;
  sourceName: string;
  read?: Read;
  /** Reading, urgency and the draft. */
  run: Step<RunInfo>;
  decision?: Decision;
  log: LogEntry[];
  calls: ApiCall[];
};
