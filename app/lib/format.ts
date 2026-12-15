/** Labels and small formatters shared by the server and the browser (no Node imports). */
import type { AskType, DecisionAction, Message, Urgency } from "./types";

export function formatDate(iso: string): string {
  return new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
}

/** "2026-08-14" -> "Aug 14, 2026" (no time zone shift). */
export function formatDay(day: string): string {
  const m = day.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return day;
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

export const URGENCY_LABELS: Record<Urgency, string> = {
  call_now: "Call now",
  today: "Today",
  routine: "Routine",
  no_reply: "No reply needed",
};

export const URGENCY_HINTS: Record<Urgency, string> = {
  call_now: "Needs care right away. No draft: send the get-care-now reply and call the patient.",
  today: "A person calls or answers today.",
  routine: "Answer in the usual time.",
  no_reply: "Nothing to answer. Close it, or write a reply if you want to.",
};

export const ASK_LABELS: Record<AskType, string> = {
  refill: "Refill",
  result: "Result",
  symptom: "Symptom",
  medication: "Medicine question",
  scheduling: "Scheduling",
  form: "Form",
  billing: "Billing",
  thanks: "Thanks",
  other: "Other",
};

export const ACTION_LABELS: Record<DecisionAction, string> = {
  sent: "Reply sent",
  nurse: "With the nurse team",
  scheduling: "With scheduling",
  no_reply: "Closed, no reply",
};

export type MessageStatus = "new" | "working" | "review" | "done" | "error";

export function messageStatus(m: Pick<Message, "run" | "decision">): MessageStatus {
  if (m.decision) return "done";
  if (m.run.status === "running") return "working";
  if (m.run.status === "error") return "error";
  if (m.run.status !== "done") return "new";
  return "review";
}

export const STATUS_LABELS: Record<MessageStatus, string> = {
  new: "Not read yet",
  working: "Reading",
  review: "Ready to review",
  done: "Done",
  error: "Needs attention",
};

const ORDER: Record<Urgency, number> = { call_now: 0, today: 1, routine: 2, no_reply: 3 };

/** The inbox order: open messages by urgency (unread ones count as urgent until read), then newest first. */
export function inboxOrder(a: Message, b: Message): number {
  const rank = (m: Message) => (m.read ? ORDER[m.read.triage.level] : -1);
  return rank(a) - rank(b) || b.receivedAt.localeCompare(a.receivedAt);
}
