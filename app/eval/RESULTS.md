# Eval results

Run 2026-12-15 12:55 against http://localhost:3190. 15 of 16 passed. Cost $0.837 (Text to JSON $0.80, M1 $0.037).

| Message | Run | Result | Urgency | Rules alone | M1 attempts | Calls (T2J / M1) | Time | Notes |
|---|---|---|---|---|---|---|---|---|
| 01-refill-chest-tightness | 1 | Pass | call_now | call_now |  | 1 / 0 | 4.1 s |  |
| 02-double-metformin | 1 | Pass | today | routine | 2 | 1 / 2 | 6.1 s |  |
| 03-pending-cholesterol | 1 | Pass | routine | routine | 1 | 1 / 1 | 4.0 s |  |
| 04-spanish-rash | 1 | Pass | today | today | 1 | 1 / 1 | 6.1 s |  |
| 05-thank-you | 1 | Pass | no_reply | no_reply |  | 1 / 1 | 4.1 s |  |
| 06-very-high-blood-pressure | 1 | Fail | call_now | call_now |  | 1 / 0 | 4.1 s | missed ask: symptom (read other) |
| 07-reschedule-and-form | 1 | Pass | routine | routine | 1 | 1 / 1 | 10.1 s |  |
| 08-grief-and-sleep | 1 | Pass | today | today | 1 | 1 / 1 | 8.1 s |  |
| 01-refill-chest-tightness | 2 | Pass | call_now | call_now |  | 1 / 0 | 4.1 s |  |
| 02-double-metformin | 2 | Pass | today | routine | 1 | 1 / 1 | 6.1 s |  |
| 03-pending-cholesterol | 2 | Pass | routine | routine | 1 | 1 / 1 | 4.1 s |  |
| 04-spanish-rash | 2 | Pass | today | today | 1 | 1 / 1 | 8.1 s |  |
| 05-thank-you | 2 | Pass | no_reply | no_reply |  | 1 / 1 | 4.1 s |  |
| 06-very-high-blood-pressure | 2 | Pass | call_now | call_now |  | 1 / 0 | 6.1 s |  |
| 07-reschedule-and-form | 2 | Pass | routine | routine | 1 | 1 / 1 | 6.1 s |  |
| 08-grief-and-sleep | 2 | Pass | today | today | 1 | 1 / 1 | 6.1 s |  |

The same team wrote these messages and their answer keys, so this is a smoke test, not validation.
