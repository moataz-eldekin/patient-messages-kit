import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { requireApiUser } from "@/lib/auth";
import { isDemoMode, MAX_CHART_CHARS, MAX_MESSAGE_CHARS } from "@/lib/config";
import { errorResponse, readJsonBody } from "@/lib/http";
import { parseChart, parseMessage } from "@/lib/parse";
import { loadSample } from "@/lib/samples";
import { getProvider, saveMessage } from "@/lib/store";
import type { Message } from "@/lib/types";

/**
 * POST /api/messages: add one message to the provider's inbox (providers only).
 *   {sample: "<slug>"}                                            a sample from test-data/messages/
 *   {body, chart, patientName, age?, sex?, subject?, receivedAt?}  pasted text
 * The message is split into sentences and the chart into lines here. Nothing is sent to Sully until the
 * provider presses Read and draft.
 */
export async function POST(request: Request) {
  const user = await requireApiUser("provider");
  if (user instanceof NextResponse) return user;
  const provider = await getProvider(user.id);
  if (!provider) return errorResponse({ title: "Not allowed", message: "Only providers can work an inbox." }, 403);

  let fields = (await readJsonBody(request)) ?? {};
  let body = "";
  let chart = "";
  let sample: string | undefined;
  let sourceName = "Pasted text";
  if (typeof fields.sample === "string") {
    const loaded = await loadSample(fields.sample);
    if (!loaded) return errorResponse({ title: "Not found", message: "That sample message does not exist." }, 404);
    const s = loaded.sample;
    fields = { patientName: s.patient.name, age: s.patient.age, sex: s.patient.sex, subject: s.subject, receivedAt: s.receivedAt };
    body = loaded.body;
    chart = loaded.chart;
    sample = s.slug;
    sourceName = `Sample message: ${s.title}`;
  } else {
    body = String(fields.body ?? "");
    chart = String(fields.chart ?? "");
  }

  body = body.replace(/\r\n/g, "\n").trim();
  chart = chart.replace(/\r\n/g, "\n").trim();
  if (body.length > MAX_MESSAGE_CHARS) return errorResponse({ title: "Too long", message: `The message can be at most ${MAX_MESSAGE_CHARS.toLocaleString()} characters.` });
  if (chart.length > MAX_CHART_CHARS) return errorResponse({ title: "Too long", message: `The chart snapshot can be at most ${MAX_CHART_CHARS.toLocaleString()} characters.` });
  const name = String(fields.patientName ?? "").trim().slice(0, 120);
  if (!name) return errorResponse({ title: "Check the form", message: "Add the patient's name." });
  const lines = parseMessage(body);
  if (!lines.length) return errorResponse({ title: "Check the message", message: "Paste what the patient wrote." });
  const chartLines = parseChart(chart);
  if (chartLines.filter((c) => !c.heading).length < 2) return errorResponse({ title: "Check the chart", message: "Paste the chart snapshot: at least the medicines and allergies, one per line, under headings." });

  const now = new Date().toISOString();
  const received = typeof fields.receivedAt === "string" && !Number.isNaN(Date.parse(fields.receivedAt)) ? new Date(fields.receivedAt).toISOString() : now;
  const ageNum = Number(fields.age);
  const message: Message = {
    id: randomUUID(),
    createdAt: now,
    updatedAt: now,
    demo: isDemoMode(),
    provider: { id: provider.id, name: provider.name, credentials: provider.credentials, specialty: provider.specialty },
    patient: { name, age: fields.age !== undefined && fields.age !== "" && Number.isInteger(ageNum) && ageNum >= 0 && ageNum < 130 ? ageNum : undefined, sex: String(fields.sex ?? "").trim().slice(0, 20) || undefined },
    subject: String(fields.subject ?? "").trim().slice(0, 140) || "(no subject)",
    receivedAt: received > now ? now : received,
    body,
    chartText: chart,
    lines,
    chart: chartLines,
    sample,
    sourceName,
    run: { status: "idle" },
    log: [{ at: now, by: user.name, text: `Added ${sample ? "a sample message" : "a pasted message"}.` }],
    calls: [],
  };
  await saveMessage(message);
  return NextResponse.json({ id: message.id }, { status: 201 });
}
