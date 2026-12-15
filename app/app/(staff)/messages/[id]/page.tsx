import { notFound } from "next/navigation";
import { connection } from "next/server";
import { MessageView } from "@/components/message/MessageView";
import { canView, requirePageUser } from "@/lib/auth";
import { isDemoMode } from "@/lib/config";
import { getMessage, getProvider } from "@/lib/store";

export default async function MessagePage({ params }: PageProps<"/messages/[id]">) {
  await connection();
  const user = await requirePageUser();
  const { id } = await params;
  const message = await getMessage(id);
  // Another provider's message looks exactly like a missing one.
  if (!message || !canView(user, message)) notFound();
  const formerProvider = !(await getProvider(message.provider.id));
  return <MessageView initialMessage={message} readOnly={message.provider.id !== user.id} formerProvider={formerProvider} demo={isDemoMode()} />;
}
