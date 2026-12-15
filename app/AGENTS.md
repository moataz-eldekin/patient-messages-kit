# Notes for coding agents

- Read `../README.md` and `README.md` first. The Sully docs this app follows are in `docs-sully/`.
- Every Sully request is billable. Never retry one automatically. Text to JSON's read is cached by the hash of the schema and the message's sentences (`readKey` in `lib/extract.ts`).
- Urgency is plain code (`lib/urgency.ts`, `config/red-flags.json`) and is set before M1 sees the message. M1 may raise it (the highest level across the draft and its rewrite counts, cited or not); it can never lower it. A call_now message never gets an M1 draft: it gets the fixed reply from `config/clinic.json`, and it cannot be closed until the clinician confirms the patient was called.
- Plain code checks every draft (`checkDraft` in `lib/draft.ts`): asks answered, numbers, medicines, dose changes and "stop / hold / keep taking" (deferred only when the sentence says who decides), every dose a chart dose, no emergency instructions in the body, pending results, length, reading grade, language, cited lines. A failed draft gets one rewrite; one that still fails is kept and marked, never hidden.
- The app never sends anything on its own. `setDecision` in `lib/pipeline.ts` records the clinician's decision; connect a portal there.
- Code the browser imports (`lib/format.ts`, `lib/types.ts`) must not import Node modules.
- Changing the schema or M1's prompt changes the demo replay keys. Run `python3 scripts/eval.py --record-demo` with live keys afterwards.
- In development, restart the dev server after editing files under `lib/` or `config/`: it can keep old code cached.
