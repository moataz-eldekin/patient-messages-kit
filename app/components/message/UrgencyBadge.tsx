import { Badge } from "@/components/ui/Badge";
import { URGENCY_LABELS } from "@/lib/format";
import type { Urgency } from "@/lib/types";

/** Call now is the one ink-filled badge; today uses the accent. No red anywhere. */
export function UrgencyBadge({ level }: { level: Urgency }) {
  if (level === "call_now") return <Badge className="!bg-ink !text-paper">{URGENCY_LABELS.call_now}</Badge>;
  if (level === "today") return <Badge tone="sky">{URGENCY_LABELS.today}</Badge>;
  return <Badge tone="outline">{URGENCY_LABELS[level]}</Badge>;
}
