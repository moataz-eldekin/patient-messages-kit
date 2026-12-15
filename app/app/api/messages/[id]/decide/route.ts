import { NextResponse } from "next/server";
import { requireMessageAccess } from "@/lib/auth";
import { errorResponse, readJsonBody } from "@/lib/http";
import { reopen, setDecision } from "@/lib/pipeline";
import type { DecisionAction } from "@/lib/types";

const ACTIONS: DecisionAction[] = ["sent", "nurse", "scheduling", "no_reply"];

/**
 * POST /api/messages/[id]/decide
 *   {action: "sent" | "nurse" | "scheduling" | "no_reply", text, note?, called?}   the clinician's decision
 *   (a call-now message needs called: true, the patient was called or a nurse is calling)
 *   {reopen: true}                                                        open a closed message again
 * Sending is recorded, not delivered: connect your portal's API in lib/pipeline.ts setDecision.
 */
export async function POST(request: Request, ctx: RouteContext<"/api/messages/[id]/decide">) {
  const access = await requireMessageAccess((await ctx.params).id, true);
  if (access instanceof NextResponse) return access;
  const body = await readJsonBody(request);
  if (!body) return errorResponse({ title: "Check the request", message: "Send the decision as JSON." });
  const by = access.user.name;
  if (body.reopen === true) return NextResponse.json({ message: await reopen(access.message.id, by) });

  const action = String(body.action ?? "") as DecisionAction;
  if (!ACTIONS.includes(action)) return errorResponse({ title: "Check the request", message: "action must be sent, nurse, scheduling or no_reply." });
  if (!access.message.read) return errorResponse({ title: "Read it first", message: "Read the message before deciding." }, 409);
  if (access.message.decision) return errorResponse({ title: "Already done", message: "This message is already closed. Open it again to change the decision." }, 409);
  const text = String(body.text ?? "");
  if (action === "sent" && text.trim().length < 10) return errorResponse({ title: "Write the reply", message: "The reply is empty. Write it before sending." });
  // A call-now message is never closed on the inbox alone: someone must have called the patient.
  const called = body.called === true;
  if (access.message.read.triage.level === "call_now" && !called) {
    return errorResponse({ title: "Call the patient first", message: "This message needs care now. Confirm the patient was called, or a nurse is calling, before you close it." });
  }
  const message = await setDecision(access.message.id, { action, text, note: String(body.note ?? ""), called }, by);
  return NextResponse.json({ message });
}
