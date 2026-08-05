# Configurable serialization-rule engine (MSSQL)

Production unique codes for multi-format labels. **Visual templates** stay in the
designer (`{{generatedCode}}`). **Code construction + sequence allocation** live
in server-side profiles — never hard-coded per “Label A/B” in print UI code.

## Why this exists

Today’s Ramko serial path (`src/lib/serial.ts`) is a **single integer counter**
keyed by `{labelName}::{field}` (localStorage or Firestore Controlled). That
cannot express:

- Part + Julian + sequence composition
- Per-part / per-day / per-lot reset policies
- Different lengths and segment orders per label type

This engine adds that without replacing the legacy `{{serial}}` path.

## Inspection summary (existing stack)

| Area | Current behavior | Extension |
|------|------------------|-----------|
| `resolveTemplate` | `{{field}}` → row data | Templates use `{{generatedCode}}` once stamped |
| `allocateJobSerials` | local / Firestore integers | Unchanged for legacy labels |
| Relay `/serial/*` | simple counter API | Still valid for legacy; profile codes use MSSQL service |
| Tauri ZPL | substitutes stamped fields | Works if row already has `generatedCode` |
| MSSQL | not bundled (HTTP SQL stub only) | New schema + service; driver runs on print server |

**Rule:** Never generate production sequence numbers in the React frontend for
profile-bound labels. Browser only stamps server results.

## Schema

See [`server/serialization/schema.sql`](./server/serialization/schema.sql).

Tables: `LabelTypes`, `SerializationProfiles`, `SerializationSegments`,
`SerialCounters` (unique `SerializationProfileId + ScopeKey`),
`PrintJobs`, `PrintedLabels`, `GeneratedLabelCodes`.

Default uniqueness: **globally unique** `GeneratedCode`. Alternate
`LabelTypeId + GeneratedCode` is documented in the SQL file when business requires it.

## Service

```ts
allocateAndGenerateLabelCode(repo, {
  labelTypeCode: 'LABEL_A',
  sourceFields: { partNumber: '10382558' },
  now, // injectable
})
```

Steps: load type + active profile → validate fields → build `ScopeKey` from
`ResetPolicy` → transaction → lock/increment counter (`UPDLOCK`/`HOLDLOCK` or
memory mutex) → render segments by `Position` → validate lengths → block on
overflow → insert generated code + print records → return code + components +
`rowData` for `{{generatedCode}}`.

Overflow (e.g. 3-digit seq → max `999`) **blocks** with `SEQUENCE_OVERFLOW`.
No silent wrap. No `SELECT MAX(...) + 1`.

## Example profile (config data, not engine code)

Label Type A — 10 chars `PPPPJJJSSS`, reset `PER_PART_PER_DAY`:

| Pos | Type | Notes |
|-----|------|--------|
| 1 | FIELD `partNumber` | `PART_CODE_LAST4`, len 4 |
| 2 | JULIAN_DAY | len 3 |
| 3 | SEQUENCE | len 3, pad 0 |

Example: part `10384825` (LAST4 → `4825`), JDAY 215, seq 1 → `4825215001`.

Components JSON shape:

```json
{
  "partNumber": "10384825",
  "partCode": "4825",
  "julianYear": 2026,
  "julianDay": 215,
  "sequence": 1,
  "formattedSequence": "001",
  "finalCode": "4825215001"
}
```

Note: with default **GLOBAL** `GeneratedCode` uniqueness, segment layouts that reset
per day/part/lot should embed the discriminating fields in the printed code
(or use a documented non-global uniqueness model). Otherwise two scopes can
legally share sequence `1` but collide on the same digit string.

Seed helpers for tests only: `server/serialization/seedExamples.ts`.

## Client integration (preserve designer)

1. Optional `LabelDocument.serialization.labelTypeCode` ([`src/types/label.ts`](./src/types/label.ts)).
2. Stamp helper [`src/lib/generatedCode.ts`](./src/lib/generatedCode.ts) — `stampGeneratedCodes`.
3. Legacy `doc.serial` / `allocateJobSerials` unchanged when `serialization` is absent.
4. Designer may preview with sample `generatedCode` in `sampleData`; live values come from the server at print time.

## Tests

```bash
npm run test:serialization
```

Covers the 15 required scenarios (same scope, multi-part, multi-type, resets,
Julian/year boundaries, padding, overflow, bad transforms, missing fields,
duplicate rejection, 100× parallel same scope, 100× parallel multi-type).

## MSSQL deploy notes

1. Run `server/serialization/schema.sql` on the print database.
2. Insert LabelTypes / Profiles / Segments for each real label (not in app code).
3. Host `allocateAndGenerateLabelCode` behind a trusted print API using a
   `SerializationRepository` that runs `mssqlAllocate.sql` semantics inside a
   transaction.
4. Point shop-floor print orchestration at that API; Ramko UI stamps the response.
