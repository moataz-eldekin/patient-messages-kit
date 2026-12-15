import { NextResponse } from "next/server";
import { requireApiUser } from "@/lib/auth";
import { ACTION_LABELS, URGENCY_LABELS } from "@/lib/format";
import { listMessages } from "@/lib/store";

const cell = (v: unknown) => {
  let s = v === null || v === undefined ? "" : String(v);
  // A cell starting with =, +, - or @ is read as a formula by spreadsheets: neutralize it.
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/**
 * GET /api/messages/export: one CSV row per message that was read, for whoever audits the inbox.
 * Providers get their own messages; the admin gets everyone's.
 */
export async function GET() {
  const user = await requireApiUser();
  if (user instanceof NextResponse) return user;
  const messages = (await listMessages()).filter((m) => m.read && (user.role === "admin" || m.provider.id === user.id));
  const head = ["received_at", "patient", "subject", "provider", "asks", "urgency", "urgency_from_rules", "urgency_from_m1", "urgency_reasons", "draft", "draft_checks", "decision", "patient_called", "edited", "decided_by", "decided_at"];
  const rows = messages.map((m) => {
    const r = m.read!;
    const d = r.draft;
    return [
      m.receivedAt,
      m.patient.name,
      m.subject,
      m.provider.name,
      r.asks.map((a) => `${a.type}: ${a.what}`).join("; "),
      URGENCY_LABELS[r.triage.level],
      URGENCY_LABELS[r.triage.plain],
      r.triage.m1 ? URGENCY_LABELS[r.triage.m1] : "",
      r.triage.reasons.map((x) => x.text).join("; "),
      d ? (d.source === "safety" ? "Get care now (fixed)" : d.source === "m1" ? "M1 draft" : "None") : "None (nothing to answer)",
      d?.source === "m1" ? (d.passed ? "Passed" : `Failed: ${d.issues.map((i) => i.check).join(", ")}`) : "",
      m.decision ? ACTION_LABELS[m.decision.action] : "Open",
      m.decision?.called === undefined ? "" : m.decision.called ? "yes" : "no",
      m.decision?.action === "sent" ? (m.decision.edited ? "yes" : "no") : "",
      m.decision?.by ?? "",
      m.decision?.at ?? "",
    ];
  });
  const csv = [head, ...rows].map((r) => r.map(cell).join(",")).join("\n") + "\n";
  return new NextResponse(csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="patient-messages-${new Date().toISOString().slice(0, 10)}.csv"` } });
}
