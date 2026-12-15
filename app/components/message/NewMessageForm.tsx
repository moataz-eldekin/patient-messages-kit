"use client";

import { FileStack, LoaderCircle, MessageSquarePlus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { ErrorNotice } from "@/components/ui/ErrorNotice";
import { Field, Input, Select, Textarea } from "@/components/ui/Field";
import { asAppError, postJson } from "@/lib/client";
import type { SampleMessage } from "@/lib/samples";
import type { AppError } from "@/lib/types";

const CHART_PLACEHOLDER = `## Problems
- Hypertension
## Medications
- Lisinopril 10 mg once daily
## Allergies
- Penicillin (hives)
## Results
- Lipid panel ordered Dec 12, 2026: pending
## Upcoming visits
- Dec 22, 2026 10:30 AM with Dr. Rivera`;

export function NewMessageForm({ samples }: { samples: SampleMessage[] }) {
  const router = useRouter();
  const [f, setF] = useState({ patientName: "", age: "", sex: "", subject: "", body: "", chart: "" });
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<AppError | null>(null);
  const set = <K extends keyof typeof f>(k: K, v: string) => setF({ ...f, [k]: v });

  async function add(payload: object, key: string) {
    setError(null);
    setBusy(key);
    try {
      const { id } = await postJson<{ id: string }>("/api/messages", payload);
      router.push(`/messages/${id}`);
    } catch (err) {
      setError(asAppError(err));
      setBusy(null);
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!f.patientName.trim()) return setError({ title: "Check the form", message: "Add the patient's name." });
    add(f, "add");
  }

  return (
    <div className="grid gap-8 lg:grid-cols-[520px_1fr]">
      <form onSubmit={submit} className="flex h-fit flex-col gap-5 rounded-[16px] border border-fog bg-paper p-6 md:p-8">
        <h2 className="flex items-center gap-2 text-[20px] font-medium">
          <MessageSquarePlus aria-hidden className="h-5 w-5" strokeWidth={1.5} /> The message and the chart
        </h2>
        <Field label="Patient name" htmlFor="patientName">
          <Input id="patientName" value={f.patientName} onChange={(e) => set("patientName", e.target.value)} required />
        </Field>
        <div className="grid grid-cols-2 gap-4">
          <Field label="Age" htmlFor="age" hint="Optional.">
            <Input id="age" type="number" min={0} max={129} value={f.age} onChange={(e) => set("age", e.target.value)} />
          </Field>
          <Field label="Sex" htmlFor="sex">
            <Select id="sex" value={f.sex} onChange={(e) => set("sex", e.target.value)}>
              <option value="">Not given</option>
              <option value="female">Female</option>
              <option value="male">Male</option>
            </Select>
          </Field>
        </div>
        <Field label="Subject" htmlFor="subject" hint="Optional.">
          <Input id="subject" value={f.subject} onChange={(e) => set("subject", e.target.value)} />
        </Field>
        <Field label="What the patient wrote" htmlFor="body" hint="Any language. English and Spanish replies are checked for language and reading level.">
          <Textarea id="body" rows={6} value={f.body} onChange={(e) => set("body", e.target.value)} placeholder="Hi, can I get a refill of my lisinopril? Also my chest has felt tight when I climb stairs." />
        </Field>
        <Field label="Chart snapshot" htmlFor="chart" hint="Problems, medicines with doses, allergies, recent results (mark the ones not back yet as pending) and upcoming visits. One item per line under headings. The reply may only use what is here and in the message.">
          <Textarea id="chart" rows={10} value={f.chart} onChange={(e) => set("chart", e.target.value)} placeholder={CHART_PLACEHOLDER} className="font-mono text-[14px]" />
        </Field>
        <p className="text-[12px] text-graphite">Synthetic or de-identified messages only until you have a BAA in place.</p>
        {error ? <ErrorNotice error={error} /> : null}
        <Button type="submit" disabled={Boolean(busy)}>
          {busy === "add" ? <LoaderCircle aria-hidden className="h-4 w-4 animate-spin" strokeWidth={1.5} /> : null}
          {busy === "add" ? "Adding the message" : "Add the message"}
        </Button>
        <p className="text-[12px] text-graphite">Nothing goes to Sully yet. Reading and drafting is the next step.</p>
      </form>

      <section aria-labelledby="samples-title" className="flex flex-col gap-4">
        <h2 id="samples-title" className="flex items-center gap-2 text-[20px] font-medium">
          <FileStack aria-hidden className="h-5 w-5" strokeWidth={1.5} /> Or start from a sample message
        </h2>
        <p className="text-[14px] text-graphite">Synthetic messages with the traps a portal inbox sees every day: chest tightness tucked into a refill request, a patient who wants to double a dose, a result that is not back yet, a message in Spanish, a very high home blood pressure, a thank-you note that needs no reply.</p>
        <ul className="grid gap-3 md:grid-cols-2">
          {samples.map((s) => (
            <li key={s.slug}>
              <button
                type="button"
                onClick={() => add({ sample: s.slug }, s.slug)}
                disabled={Boolean(busy)}
                className="flex h-full w-full flex-col items-start gap-2 rounded-[16px] border border-fog bg-paper p-5 text-left hover:border-silver disabled:opacity-60"
              >
                <span className="flex w-full items-center justify-between gap-2">
                  <span className="text-[16px] font-medium">{s.title}</span>
                  {busy === s.slug ? <LoaderCircle aria-label="Loading" className="h-4 w-4 animate-spin" strokeWidth={1.5} /> : null}
                </span>
                <span className="text-[14px] text-graphite">
                  {s.patient.name}: &quot;{s.subject}&quot;
                </span>
                <Badge tone="outline">{s.tests}</Badge>
              </button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
