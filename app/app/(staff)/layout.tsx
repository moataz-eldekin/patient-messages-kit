import { TopBar } from "@/components/TopBar";
import { getCurrentUser } from "@/lib/auth";
import { isDemoMode } from "@/lib/config";

export default async function StaffLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  return (
    <>
      <TopBar demo={isDemoMode()} user={user} />
      <main className="flex flex-1 flex-col">{children}</main>
      <footer className="mx-auto w-full max-w-[1200px] px-6 py-10 text-[14px] text-graphite">
        Built on Sully Text to JSON and Sully M1. Plain code sets the urgency before any draft is written; M1 can raise it, never lower it. A message that needs care now gets no draft, only the clinic&apos;s fixed get-care-now reply. Plain code checks every draft against the chart and the message. Nothing is sent on its own: the clinician edits, then sends or hands it to the nurse or scheduling team. Not medical advice.
      </footer>
    </>
  );
}
