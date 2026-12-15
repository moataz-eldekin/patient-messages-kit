import { after, NextResponse } from "next/server";
import { requireMessageAccess } from "@/lib/auth";
import { errorResponse } from "@/lib/http";
import { claimRun, runMessage } from "@/lib/pipeline";
import { getMessage } from "@/lib/store";

export const maxDuration = 300;

/**
 * POST /api/messages/[id]/read: Text to JSON reads the message (cached), plain code sets the urgency, M1 takes a
 * second look and drafts the reply, plain code checks it. Returns at once; the page polls GET /api/messages/[id].
 * Owner only. A second request while one is running gets 409.
 */
export async function POST(_request: Request, ctx: RouteContext<"/api/messages/[id]/read">) {
  const access = await requireMessageAccess((await ctx.params).id, true);
  if (access instanceof NextResponse) return access;
  if (access.message.decision) return errorResponse({ title: "Already done", message: "Open the message again before reading it again." }, 409);
  if (!(await claimRun(access.message.id))) return errorResponse({ title: "Already running", message: "This message is already being read." }, 409);
  after(() => runMessage(access.message.id));
  return NextResponse.json({ message: await getMessage(access.message.id) });
}
