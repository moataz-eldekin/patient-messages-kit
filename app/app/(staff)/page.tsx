import Link from "next/link";
import { connection } from "next/server";
import { ArrowRight, Download, Inbox } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { ButtonLink, buttonClass } from "@/components/ui/Button";
import { PageHeading } from "@/components/ui/Card";
import { UrgencyBadge } from "@/components/message/UrgencyBadge";
import { requirePageUser } from "@/lib/auth";
import { ACTION_LABELS, ASK_LABELS, formatDate, inboxOrder, messageStatus, STATUS_LABELS } from "@/lib/format";
import { listMessages, listProviders } from "@/lib/store";
import type { Message, Urgency } from "@/lib/types";

export default async function InboxPage() {
  await connection();
  const user = await requirePageUser();
  const isAdmin = user.role === "admin";
  const all = await listMessages();
  // Providers see only their own inbox; the admin sees everyone's (read only).
  const messages = isAdmin ? all : all.filter((m) => m.provider.id === user.id);
  const open = messages.filter((m) => !m.decision).sort(inboxOrder);
  const done = messages.filter((m) => m.decision).sort((a, b) => (b.decision!.at > a.decision!.at ? 1 : -1));
  const activeIds = new Set((await listProviders()).map((p) => p.id));
  const count = (u: Urgency) => open.filter((m) => m.read?.triage.level === u).length;

  return (
    <div className="flex flex-col">
      <section className="mx-auto flex w-full max-w-[1200px] flex-col gap-6 px-6 pt-10 pb-12 md:flex-row md:items-end md:justify-between">
        <PageHeading before={isAdmin ? "Every inbox," : "Your patient"} highlight={isAdmin ? "read only" : "messages"}>
          Plain code sets each message&apos;s urgency from red-flag rules before any reply is drafted, so the urgent ones come first. Sully M1 drafts a short reply from the chart and plain code checks every fact in it. You edit, then send it or hand it to the nurse or scheduling team. Nothing is sent on its own.
        </PageHeading>
        {isAdmin ? null : <ButtonLink href="/messages/new">Add a message</ButtonLink>}
      </section>

      <section className="bg-cream">
        <div className="mx-auto flex w-full max-w-[1200px] flex-col gap-10 px-6 py-12">
          {messages.length === 0 ? (
            <EmptyState isAdmin={isAdmin} />
          ) : (
            <>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
                <Stat label="Call now" value={count("call_now")} strong />
                <Stat label="Today" value={count("today")} />
                <Stat label="Routine" value={count("routine")} />
                <Stat label="No reply needed" value={count("no_reply")} />
                <Stat label="Not read yet" value={open.filter((m) => !m.read).length} />
              </div>
              <MessageList title="Open" messages={open} activeIds={activeIds} empty="Nothing open. Every message has a decision." />
              {done.length ? <MessageList title="Done" messages={done} activeIds={activeIds} /> : null}
              <div className="flex flex-wrap gap-2">
                {messages.some((m) => m.read) ? (
                  <a href="/api/messages/export" download className={buttonClass("secondary", "sm")}>
                    <Download aria-hidden className="h-4 w-4" strokeWidth={1.5} />
                    Download the audit CSV
                  </a>
                ) : null}
              </div>
            </>
          )}
        </div>
      </section>
    </div>
  );
}

function Stat({ label, value, strong = false }: { label: string; value: number; strong?: boolean }) {
  return (
    <div className={`flex flex-col gap-1 rounded-[16px] border bg-paper p-5 ${strong && value ? "border-ink" : "border-fog"}`}>
      <span className="text-[14px] text-graphite">{label}</span>
      <span className="text-[28px] font-medium">{value}</span>
    </div>
  );
}

function MessageList({ title, messages, activeIds, empty }: { title: string; messages: Message[]; activeIds: Set<string>; empty?: string }) {
  return (
    <section aria-label={title} className="flex flex-col gap-3">
      <h2 className="text-[24px] font-medium tracking-[-0.02em]">
        {title} <span className="text-graphite">· {messages.length}</span>
      </h2>
      {messages.length === 0 ? <p className="text-[14px] text-graphite">{empty}</p> : null}
      <ul className="flex flex-col gap-2">
        {messages.map((m) => {
          const status = messageStatus(m);
          return (
            <li key={m.id}>
              <Link href={`/messages/${m.id}`} className="grid gap-3 rounded-[16px] border border-fog bg-paper p-5 hover:border-silver md:grid-cols-[140px_1fr_auto] md:items-center">
                <span>{m.read ? <UrgencyBadge level={m.read.triage.level} /> : <Badge tone="outline">{STATUS_LABELS[status]}</Badge>}</span>
                <span className="flex min-w-0 flex-col gap-1">
                  <span className="flex flex-wrap items-baseline gap-x-2">
                    <span className="text-[16px] font-medium">{m.patient.name}</span>
                    <span className="truncate text-[14px] text-graphite">{m.subject}</span>
                  </span>
                  <span className="truncate text-[14px] text-graphite">{m.body.replace(/\s+/g, " ").slice(0, 140)}</span>
                  <span className="flex flex-wrap gap-1.5">
                    {[...new Set(m.read?.asks.map((a) => a.type))].map((t) => (
                      <Badge key={t} tone="outline">
                        {ASK_LABELS[t]}
                      </Badge>
                    ))}
                    {m.decision ? <Badge>{ACTION_LABELS[m.decision.action]}</Badge> : status === "review" && m.read?.draft?.source === "m1" && !m.read.draft.passed ? <Badge>Draft failed a check</Badge> : null}
                    {activeIds.has(m.provider.id) ? null : <Badge>Former provider</Badge>}
                  </span>
                </span>
                <span className="flex items-center gap-2 text-[14px] text-graphite">
                  <time dateTime={m.receivedAt} suppressHydrationWarning>{formatDate(m.receivedAt)}</time>
                  <ArrowRight aria-hidden className="h-4 w-4" strokeWidth={1.5} />
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function EmptyState({ isAdmin }: { isAdmin: boolean }) {
  return (
    <div className="flex flex-col items-start gap-4 rounded-[16px] border border-fog bg-paper p-8">
      <Inbox aria-hidden className="h-6 w-6" strokeWidth={1.5} />
      <h2 className="text-[24px] font-medium">No messages yet</h2>
      <p className="max-w-xl text-graphite">
        {isAdmin ? "Providers add messages from their own login." : "Add a message from a sample patient, or paste one with its chart snapshot. The samples include chest tightness tucked into a refill request, a patient who asks to double a dose and a result that is not back yet."}
      </p>
      {isAdmin ? null : <ButtonLink href="/messages/new">Add a message</ButtonLink>}
    </div>
  );
}
