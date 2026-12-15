"use client";

import { Check, LoaderCircle, Phone, Play, RotateCcw, Send, Stethoscope, Trash2, CalendarClock, Undo2, X, Archive } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { Badge, DemoBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { ErrorNotice } from "@/components/ui/ErrorNotice";
import { Input, Textarea } from "@/components/ui/Field";
import { api, asAppError, postJson } from "@/lib/client";
import { ACTION_LABELS, ASK_LABELS, formatDate, messageStatus, STATUS_LABELS, URGENCY_HINTS, URGENCY_LABELS } from "@/lib/format";
import type { AppError, Ask, ChartLine, DecisionAction, Message, MessageLine, Read } from "@/lib/types";
import { ApiCallsPanel } from "./ApiCallsPanel";
import { UrgencyBadge } from "./UrgencyBadge";

type MessageResponse = { message: Message };
const TEXT_TO_JSON_PRICE = 0.05;

export function MessageView({ initialMessage, readOnly, formerProvider, demo }: { initialMessage: Message; readOnly: boolean; formerProvider: boolean; demo: boolean }) {
  const router = useRouter();
  const [message, setMessage] = useState(initialMessage);
  const [error, setError] = useState<AppError | null>(null);
  const [busy, setBusy] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);

  const running = message.run.status === "running";
  const read = message.run.status === "done" ? message.read : undefined;
  const status = messageStatus(message);

  useEffect(() => {
    if (!running) return;
    const t = setInterval(async () => {
      try {
        setMessage((await api<MessageResponse>(`/api/messages/${message.id}`)).message);
      } catch {
        // keep the last known state
      }
    }, 1500);
    return () => clearInterval(t);
  }, [running, message.id]);

  async function act(fn: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(asAppError(err));
    } finally {
      setBusy(false);
    }
  }

  const run = () => act(async () => setMessage((await postJson<MessageResponse>(`/api/messages/${message.id}/read`, {})).message));
  const remove = () =>
    act(async () => {
      if (!window.confirm("Delete this message, its draft and its log? This cannot be undone.")) return;
      await api(`/api/messages/${message.id}`, { method: "DELETE" });
      router.push("/");
      router.refresh();
    });
  const decide = (action: DecisionAction, text: string, note: string, called: boolean) => act(async () => setMessage((await postJson<MessageResponse>(`/api/messages/${message.id}/decide`, { action, text, note, called })).message));
  const reopen = () => act(async () => setMessage((await postJson<MessageResponse>(`/api/messages/${message.id}/decide`, { reopen: true })).message));

  const first = message.patient.name.split(" ")[0];
  const calls = message.calls.filter((c) => !c.demo);
  const okCalls = calls.filter((c) => c.ok);
  const tokens = calls.reduce((n, c) => n + (c.usage ? c.usage.promptTokens + c.usage.completionTokens : 0), 0);
  const spent = okCalls.filter((c) => c.path.includes("text-to-json")).length * TEXT_TO_JSON_PRICE + okCalls.reduce((n, c) => n + (c.usage ? (c.usage.promptTokens * 1.5 + c.usage.completionTokens * 4.6) / 1_000_000 : 0), 0);
  const cached = message.read?.key !== undefined;

  // Lines to light up: the picked ask's sentence, or every sentence behind the urgency.
  const pickedAsk = read?.asks.find((a) => a.id === picked);
  const msgMarks = useMemo(() => {
    const marks = new Map<string, string>();
    if (!read) return marks;
    for (const r of read.triage.reasons) for (const l of r.lines) marks.set(l, "urgent");
    for (const a of read.asks) if (!marks.has(a.line)) marks.set(a.line, "ask");
    return marks;
  }, [read]);
  const cites = new Set(read?.draft?.cites ?? []);

  return (
    <div className="flex flex-col">
      <section className="mx-auto flex w-full max-w-[1320px] flex-col gap-5 px-6 pt-10 pb-10">
        <p className="text-[14px] text-graphite">
          {message.subject} · {message.sourceName}
        </p>
        <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <h1 className="font-serif text-[40px] leading-[1.1] tracking-[-0.03em] md:text-[48px]">
            Reply to <span className="text-sky">{first}</span>
          </h1>
          {readOnly ? null : (
            <Button variant="secondary" size="sm" onClick={remove} disabled={busy || running}>
              <Trash2 aria-hidden className="h-4 w-4" strokeWidth={1.5} />
              Delete
            </Button>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {read ? <UrgencyBadge level={read.triage.level} /> : null}
          <Badge tone={status === "done" ? "sky" : "outline"}>{message.decision ? ACTION_LABELS[message.decision.action] : STATUS_LABELS[status]}</Badge>
          <Badge tone="outline">
            Received <time dateTime={message.receivedAt} suppressHydrationWarning>{formatDate(message.receivedAt)}</time>
          </Badge>
          {message.patient.age !== undefined ? <Badge tone="outline">Age {message.patient.age}</Badge> : null}
          {message.patient.sex ? <Badge tone="outline" className="capitalize">{message.patient.sex}</Badge> : null}
          <Badge tone="outline">Provider: {message.provider.name}</Badge>
          {formerProvider ? <Badge>Former provider</Badge> : null}
          {readOnly ? <Badge tone="outline">Read only</Badge> : null}
          {message.demo ? <DemoBadge /> : null}
        </div>
      </section>

      <section className="bg-cream">
        <div className="mx-auto flex w-full max-w-[1320px] flex-col gap-6 px-6 py-10">
          {!readOnly && !read && !running ? (
            <div className="flex flex-col gap-4 rounded-[16px] border border-ink bg-paper p-6 md:flex-row md:items-center md:justify-between">
              <div className="flex flex-col gap-1">
                <h2 className="text-[20px] font-medium">Read and draft</h2>
                <p className="text-[14px] text-graphite">Text to JSON reads every ask, symptom, medicine and home reading. Plain code sets the urgency from the red-flag rules. Unless it says call now, M1 takes a second look and drafts a reply from the chart, and plain code checks every fact in it.</p>
              </div>
              <div className="flex flex-col gap-1 md:items-end">
                <Button onClick={run} disabled={busy}>
                  {message.run.status === "error" ? <RotateCcw aria-hidden className="h-4 w-4" strokeWidth={1.5} /> : <Play aria-hidden className="h-4 w-4" strokeWidth={1.5} />}
                  {message.run.status === "error" ? "Try again" : "Read and draft"}
                </Button>
                <span className="text-[12px] text-graphite">{message.demo ? "Demo mode: nothing is sent." : cached ? "Already read: only M1 is paid." : "About $0.05: one Text to JSON request and up to two small M1 calls."}</span>
              </div>
            </div>
          ) : null}

          {running ? (
            <div role="status" className="flex items-center gap-3 rounded-[16px] border border-fog bg-paper p-6">
              <LoaderCircle aria-hidden className="h-5 w-5 animate-spin" strokeWidth={1.5} />
              <div className="flex flex-col">
                <span className="font-medium">{message.run.progress ?? "Working"}...</span>
                <span className="text-[14px] text-graphite">Usually 5 to 15 seconds.</span>
              </div>
            </div>
          ) : null}
          {message.run.status === "error" && message.run.error ? <ErrorNotice error={message.run.error} /> : null}
          {error ? <ErrorNotice error={error} /> : null}

          <div className="grid items-start gap-6 lg:grid-cols-[1.1fr_1fr]">
            <div className="flex min-w-0 flex-col gap-6">
              {read ? <UrgencyCard read={read} /> : null}
              {read ? <AsksCard read={read} picked={picked} onPick={(id) => setPicked(picked === id ? null : id)} /> : null}
              {read ? <ReplyCard key={`${message.decision?.at ?? "open"}-${read.at}`} message={message} read={read} readOnly={readOnly} busy={busy} onDecide={decide} onReopen={reopen} /> : null}
            </div>
            <div className="flex min-w-0 flex-col gap-6 lg:sticky lg:top-4">
              <MessagePane lines={message.lines} marks={msgMarks} picked={pickedAsk} />
              <ChartPane chart={message.chart} cites={cites} />
            </div>
          </div>

          {message.log.length ? <LogCard message={message} /> : null}
          <ApiCallsPanel calls={message.calls} />
          {calls.length ? (
            <p className="text-[14px] text-graphite">
              {calls.filter((c) => c.path.includes("text-to-json")).length} Text to JSON request{calls.filter((c) => c.path.includes("text-to-json")).length === 1 ? "" : "s"} · {calls.filter((c) => c.path.includes("chat")).length} M1 call{calls.filter((c) => c.path.includes("chat")).length === 1 ? "" : "s"}
              {tokens ? ` · ${tokens.toLocaleString()} M1 tokens` : ""} · about ${spent.toFixed(3)} at list prices
            </p>
          ) : null}
          {demo && !message.sample ? <p className="text-[14px] text-graphite">Demo mode only replays the sample messages. Add your Sully keys to read your own.</p> : null}
        </div>
      </section>
    </div>
  );
}

function UrgencyCard({ read }: { read: Read }) {
  const t = read.triage;
  const urgent = t.level === "call_now";
  return (
    <div className={`flex flex-col gap-3 rounded-[16px] border p-6 md:p-8 ${urgent ? "border-ink bg-ink text-paper" : "border-fog bg-paper"}`}>
      <div className="flex flex-wrap items-center gap-3">
        {urgent ? <Phone aria-hidden className="h-5 w-5" strokeWidth={1.5} /> : null}
        <h2 className="text-[24px] font-medium tracking-[-0.02em]">{URGENCY_LABELS[t.level]}</h2>
        {t.m1 && t.m1 !== t.plain ? (
          <span className={`text-[14px] ${urgent ? "text-paper/80" : "text-graphite"}`}>
            Rules said {URGENCY_LABELS[t.plain].toLowerCase()}; M1 said {URGENCY_LABELS[t.m1].toLowerCase()}
            {t.level === t.plain ? ", which is lower, so the rules stand" : ", with a reason in the message"}.
          </span>
        ) : null}
      </div>
      <p className={`text-[15px] ${urgent ? "text-paper" : ""}`}>{URGENCY_HINTS[t.level]}</p>
      {t.reasons.length ? (
        <ul className="flex flex-col gap-1.5 text-[14px]">
          {t.reasons.map((r, i) => (
            <li key={`${r.rule}-${i}`} className="flex flex-wrap items-baseline gap-2">
              {r.lines.length ? <span className={`rounded-[4px] px-1.5 font-mono text-[12px] ${urgent ? "bg-paper/15" : "bg-cream"}`}>{r.lines.join(", ")}</span> : null}
              <span>{r.text}</span>
              <span className={urgent ? "text-paper/70" : "text-graphite"}>
                ({URGENCY_LABELS[r.level].toLowerCase()}, {r.source === "rule" ? `rule ${r.rule}` : "M1"})
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className={`text-[14px] ${urgent ? "text-paper/80" : "text-graphite"}`}>No red-flag rule matched{t.m1 ? ", and M1 agreed" : ""}.</p>
      )}
    </div>
  );
}

function AsksCard({ read, picked, onPick }: { read: Read; picked: string | null; onPick: (id: string) => void }) {
  const answers = new Map((read.draft?.answers ?? []).map((a) => [a.ask, a]));
  const named = read.mentions;
  return (
    <div className="flex flex-col gap-4 rounded-[16px] border border-fog bg-paper p-6 md:p-8">
      <div className="flex flex-col gap-1">
        <h2 className="text-[20px] font-medium">What {read.asks.length === 1 ? "the patient asks" : `the patient asks (${read.asks.length})`}</h2>
        <p className="text-[14px] text-graphite">Read by Text to JSON with the patient&apos;s own words. Pick one to see its sentence.</p>
      </div>
      <ul className="flex flex-col gap-2">
        {read.asks.map((a) => {
          const ans = answers.get(a.id);
          return (
            <li key={a.id}>
              <button type="button" onClick={() => onPick(a.id)} className={`flex w-full flex-col gap-1.5 rounded-[12px] border p-3 text-left ${picked === a.id ? "border-ink bg-sky/15" : "border-fog hover:border-silver"}`}>
                <span className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-[12px] font-semibold">{a.id}</span>
                  <Badge tone="outline">{ASK_LABELS[a.type]}</Badge>
                  <span className="text-[15px] font-medium">{a.what}</span>
                  <span className="font-mono text-[12px] text-graphite">{a.line}</span>
                </span>
                {a.type === "thanks" ? null : read.draft?.source === "m1" ? (
                  <span className="flex items-start gap-1.5 text-[14px] text-graphite">
                    {ans?.found ? <Check aria-hidden className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.5} /> : <X aria-hidden className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.5} />}
                    {ans?.found ? `Answered: "${ans.sentence}"` : "Not answered in the draft"}
                  </span>
                ) : null}
              </button>
            </li>
          );
        })}
      </ul>
      {named.length ? (
        <div className="flex flex-wrap gap-1.5">
          {named.map((m) => (
            <Badge key={m.id} tone="outline">
              {m.kind === "symptom" && m.status === "absent" ? "no " : ""}
              {m.subject}
              {m.value ? `: ${m.value}` : ""}
            </Badge>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function ReplyCard({ message, read, readOnly, busy, onDecide, onReopen }: { message: Message; read: Read; readOnly: boolean; busy: boolean; onDecide: (a: DecisionAction, text: string, note: string, called: boolean) => void; onReopen: () => void }) {
  const d = read.draft;
  const original = d ? [d.text, d.footer].filter(Boolean).join("\n\n") : "";
  const [text, setText] = useState(message.decision?.text ?? original);
  const [note, setNote] = useState("");
  const [called, setCalled] = useState(false);
  const callNow = read.triage.level === "call_now";
  const decided = message.decision;
  const edited = text.trim() !== original.trim();
  const failed = d?.checks.filter((c) => !c.pass) ?? [];

  const title = !d ? "Nothing to answer" : d.source === "safety" ? "Get care now reply" : d.source === "none" ? "No draft" : d.passed ? "Draft reply" : "Draft reply: failed a check";
  const blurb = !d
    ? "The patient asks for nothing. Close it, or write a reply if you want to."
    : d.source === "safety"
      ? "No draft was written: this message needs care now. This is the clinic's fixed reply from config/clinic.json. Call the patient as well."
      : d.source === "none"
        ? "M1 did not return a reply that could be used. Write one, or hand the message on."
        : d.passed
          ? `Drafted by M1${d.attempts === 2 ? " and rewritten once" : ""}. Plain code checked every number, medicine and dose against the chart and the message. The signature${d.footer.includes("911") ? " and the safety line are" : " is"} added by the app.`
          : "M1's draft still failed a check after one rewrite. Read the failed checks and fix the reply before you send it.";

  return (
    <div className="flex flex-col gap-4 rounded-[16px] border border-ink bg-paper p-6 md:p-8">
      <div className="flex flex-col gap-1">
        <h2 className="text-[20px] font-medium">{decided ? `${ACTION_LABELS[decided.action]} by ${decided.by}` : title}</h2>
        <p className="text-[14px] text-graphite">{decided ? `${formatDate(decided.at)}${decided.action === "sent" ? (decided.edited ? ", edited before sending" : ", as drafted") : ""}${decided.called ? ". The patient was called" : ""}${decided.note ? `. Note: ${decided.note}` : ""}. Sending is recorded here; connect your portal to deliver it.` : blurb}</p>
      </div>

      {failed.length && !decided ? (
        <ul className="flex flex-col gap-1.5 rounded-[12px] bg-cream p-4 text-[14px]">
          {failed.map((c) => (
            <li key={c.id} className="flex items-start gap-2">
              <X aria-hidden className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.5} />
              <span>
                <span className="font-medium">{c.label}.</span> {c.detail}
              </span>
            </li>
          ))}
        </ul>
      ) : null}

      <label htmlFor="reply" className="sr-only">
        Reply to the patient
      </label>
      <Textarea id="reply" rows={6} className="min-h-40 field-sizing-content" value={text} onChange={(e) => setText(e.target.value)} readOnly={readOnly || Boolean(decided)} placeholder="Write the reply." />
      {edited && !decided && d?.source === "m1" ? <p className="text-[12px] text-graphite">You edited the draft. The checks below ran on M1&apos;s draft, not on your edits.</p> : null}

      {d?.checks.length && d.source === "m1" ? (
        <details className="rounded-[12px] border border-fog p-4">
          <summary className="cursor-pointer text-[14px] font-medium">
            Checks on the draft: {d.checks.filter((c) => c.pass).length} of {d.checks.length} passed
          </summary>
          <ul className="mt-3 flex flex-col gap-1.5 text-[14px]">
            {d.checks.map((c) => (
              <li key={c.id} className="flex items-start gap-2">
                {c.pass ? <Check aria-hidden className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.5} /> : <X aria-hidden className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.5} />}
                <span>
                  <span className="font-medium">{c.label}.</span> {c.pass ? "Passed" : c.detail}
                </span>
              </li>
            ))}
          </ul>
        </details>
      ) : null}

      {readOnly ? null : decided ? (
        <div>
          <Button variant="secondary" size="sm" onClick={onReopen} disabled={busy}>
            <Undo2 aria-hidden className="h-4 w-4" strokeWidth={1.5} />
            Open it again
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {callNow ? (
            <label className="flex items-start gap-2 rounded-[12px] border border-ink p-3 text-[14px]">
              <input type="checkbox" checked={called} onChange={(e) => setCalled(e.target.checked)} className="mt-1 h-4 w-4 accent-ink" />
              <span>
                <span className="font-medium">I called the patient, or a nurse is calling now.</span> Needed before this message can be closed: a portal reply alone is not enough.
              </span>
            </label>
          ) : null}
          <Input aria-label="Note for the log (optional)" placeholder="Note for the log (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => onDecide("sent", text, note, called)} disabled={busy || text.trim().length < 10 || (callNow && !called)}>
              <Send aria-hidden className="h-4 w-4" strokeWidth={1.5} />
              {edited ? "Send the edited reply" : "Send the reply"}
            </Button>
            <Button variant="secondary" onClick={() => onDecide("nurse", text, note, called)} disabled={busy || (callNow && !called)}>
              <Stethoscope aria-hidden className="h-4 w-4" strokeWidth={1.5} />
              To the nurse team
            </Button>
            <Button variant="secondary" onClick={() => onDecide("scheduling", text, note, called)} disabled={busy || (callNow && !called)}>
              <CalendarClock aria-hidden className="h-4 w-4" strokeWidth={1.5} />
              To scheduling
            </Button>
            <Button variant="secondary" onClick={() => onDecide("no_reply", text, note, called)} disabled={busy || (callNow && !called)}>
              <Archive aria-hidden className="h-4 w-4" strokeWidth={1.5} />
              Close, no reply
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

function MessagePane({ lines, marks, picked }: { lines: MessageLine[]; marks: Map<string, string>; picked?: Ask }) {
  return (
    <div className="flex flex-col gap-3 rounded-[16px] border border-fog bg-paper p-6 md:p-8">
      <h2 className="text-[20px] font-medium">The message</h2>
      <ol className="flex flex-col gap-1">
        {lines.map((l) => {
          const mark = picked ? (picked.line === l.id ? "picked" : undefined) : marks.get(l.id);
          return (
            <li key={l.id} className={`grid grid-cols-[40px_1fr] gap-2 rounded-[8px] px-2 py-1 text-[15px] ${mark === "picked" ? "bg-sky/30" : mark === "urgent" ? "bg-ink text-paper" : mark === "ask" ? "bg-sky/15" : ""}`}>
              <span className={`font-mono text-[12px] leading-6 ${mark === "urgent" ? "text-paper/70" : "text-graphite"}`}>{l.id}</span>
              <span>{l.text}</span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function ChartPane({ chart, cites }: { chart: ChartLine[]; cites: Set<string> }) {
  return (
    <div className="flex flex-col gap-3 rounded-[16px] border border-fog bg-paper p-6 md:p-8">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-[20px] font-medium">Chart snapshot</h2>
        {cites.size ? <span className="text-[12px] text-graphite">Lines the draft used are highlighted</span> : null}
      </div>
      <ol className="flex flex-col gap-0.5">
        {chart.map((c) =>
          c.heading ? (
            <li key={c.id} className="pt-3 text-[12px] font-medium tracking-[0.02em] text-graphite uppercase first:pt-0">
              {c.text}
            </li>
          ) : (
            <li key={c.id} className={`grid grid-cols-[40px_1fr] gap-2 rounded-[8px] px-2 py-0.5 text-[14px] ${cites.has(c.id) ? "bg-sky/30" : ""}`}>
              <span className="font-mono text-[12px] leading-6 text-graphite">{c.id}</span>
              <span>{c.text}</span>
            </li>
          ),
        )}
      </ol>
    </div>
  );
}

function LogCard({ message }: { message: Message }) {
  return (
    <details className="rounded-[16px] border border-fog bg-paper p-6 md:px-10">
      <summary className="cursor-pointer text-[18px] font-medium">Audit log · {message.log.length}</summary>
      <ol className="mt-4 flex flex-col gap-1.5 text-[14px]">
        {message.log.map((e, i) => (
          <li key={i} className="grid gap-1 md:grid-cols-[200px_160px_1fr]">
            <time dateTime={e.at} className="text-graphite" suppressHydrationWarning>
              {formatDate(e.at)}
            </time>
            <span className="text-graphite">{e.by}</span>
            <span>{e.text}</span>
          </li>
        ))}
      </ol>
    </details>
  );
}
