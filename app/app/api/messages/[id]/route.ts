import { NextResponse } from "next/server";
import { requireMessageAccess } from "@/lib/auth";
import { deleteMessage } from "@/lib/store";

export async function GET(_request: Request, ctx: RouteContext<"/api/messages/[id]">) {
  const access = await requireMessageAccess((await ctx.params).id);
  if (access instanceof NextResponse) return access;
  return NextResponse.json({ message: access.message });
}

export async function DELETE(_request: Request, ctx: RouteContext<"/api/messages/[id]">) {
  const access = await requireMessageAccess((await ctx.params).id, true);
  if (access instanceof NextResponse) return access;
  await deleteMessage(access.message.id);
  return new NextResponse(null, { status: 204 });
}
