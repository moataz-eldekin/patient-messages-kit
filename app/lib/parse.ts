/**
 * Step 1, in plain code: split the patient's message into sentences (S1, S2 ...) and the chart snapshot into
 * lines (C1, C2 ...), so every ask, every urgency reason and every fact in the reply can point at its source.
 *
 * The chart snapshot is plain text or markdown: a heading ("## Medications", "Allergies:") starts a section and
 * every list item or sentence under it is one line. Paste it from the EHR, or build it from FHIR resources.
 * Browser-safe: no Node imports.
 */
import type { ChartLine, MessageLine } from "./types";

const ABBREV = /\b(Dr|Mr|Mrs|Ms|St|vs|approx|e\.g|i\.e|etc|No|Pt|pt|mg|mL|ml|mcg|tab|tabs|cap|hr|hrs|min|wk|wks|mo|mos|yr|yrs|Jr|Sr|Sra|Sr|Dra)\.(?=\s)/g;

/** Sentences in a block of text. Abbreviations and decimals do not end a sentence. */
export function sentences(text: string): string[] {
  const guarded = text.replace(ABBREV, (m) => m.replace(".", "\u0000"));
  return guarded
    .split(/(?<=[.!?])\s+(?=[A-Z0-9¿¡ÁÉÍÓÚÑ("])/)
    .map((s) => s.replace(/\u0000/g, ".").replace(/\s+/g, " ").trim())
    .filter((s) => s.length > 1);
}

/** The message, one sentence per line. A line break also ends a sentence. */
export function parseMessage(raw: string): MessageLine[] {
  const out: MessageLine[] = [];
  for (const para of raw.replace(/\r\n/g, "\n").split("\n")) {
    if (!para.trim()) continue;
    for (const s of sentences(para.trim())) out.push({ id: `S${out.length + 1}`, n: out.length + 1, text: s });
  }
  return out;
}

const HEADING_MD = /^#{1,6}\s+(.+)$/;
const HEADING_COLON = /^\**([A-Za-z][A-Za-z0-9 /&,()-]{1,48}?)\**\s*:\s*\**$/;
const HEADING_INLINE = /^\**([A-Z][A-Za-z /&()-]{1,40}?)\**\s*:\s+(.+)$/;
const KNOWN = /^(problems?|problem list|active problems|diagnoses|medications?|current medications|meds|allergies|results|labs|lab results|recent results|imaging|vitals|vital signs|upcoming visits?|appointments?|upcoming appointments|last visit|recent visits?|visits|care team|orders|pending orders|immunizations|notes?|plan|instructions|pharmacy|patient|demographics|insurance|forms?)$/i;

/** The chart snapshot, one line per list item or sentence, each under its section. */
export function parseChart(raw: string): ChartLine[] {
  const out: ChartLine[] = [];
  let section = "";
  const push = (text: string, heading = false) => {
    const clean = text.replace(/\*\*/g, "").trim();
    if (!clean) return;
    out.push({ id: `C${out.length + 1}`, n: out.length + 1, section, text: clean, heading: heading || undefined });
  };
  for (let line of raw.replace(/\r\n/g, "\n").split("\n")) {
    line = line.trim();
    if (!line || /^[-=_*]{3,}$/.test(line)) continue;
    const md = line.match(HEADING_MD);
    const colon = line.match(HEADING_COLON);
    if (md || colon) {
      section = (md ? md[1] : colon![1]).replace(/[*:]/g, "").trim();
      push(section, true);
      continue;
    }
    const inline = line.match(HEADING_INLINE);
    if (inline && KNOWN.test(inline[1].trim())) {
      section = inline[1].trim();
      push(section, true);
      line = inline[2];
    }
    const item = line.replace(/^(?:[-*•]|\d{1,2}[.)])\s+/, "");
    // A list item is one line (a medicine with its dose and directions stays together); prose is split into sentences.
    if (item !== line) push(item);
    else for (const s of sentences(item)) push(s);
  }
  return out;
}
