# 23. Document records, types, sets and reminders

Phase 4, slice 4, with the document records it needs ([docs/26](../docs/26-file-system.md), "Documents",
"Document records", "Document sets"). Owner decision 2026-12-18: documents are **not** encrypted, only
passwords and secrets are. Keep it small: no sealed fields, no task passes, no disclosure log, no import
or export here.

## Goal

Each uploaded document can say what it is: its type, group, dates and a few fields. Then the clone and
the owner can ask "what is missing for my 2025 tax return?" and "what ends soon?", and the answer is
worked out from the records, never stored.

## Document types are data

JSON files in `apps/api/document-types/` (shipped with the app, loaded at start, checked with zod; an
invalid file stops the start with a clear message naming the file). One file per type:

```json
{
  "id": "de.residence-permit@1",
  "name": "Residence permit",
  "group": "identity",
  "period": "none",
  "expires": true,
  "fields": [{ "name": "number", "label": "Number", "kind": "text", "class": "never_model" }]
}
```

- `group`: `work`, `tax`, `finance`, `housing`, `identity` or `personal`.
- `period`: `none`, `year` (such as `2025`) or `month` (such as `2025-03`).
- `expires`: whether `valid_until` is asked for.
- `fields[].kind`: `text`, `date` or `number`. `fields[].class`: `normal` or `never_model`.
  A `never_model` value is never given to the model: every tool and every prompt shows it as `(hidden)`.

Ship these types: `cv@1`, `certificate@1`, `reference-letter@1` (work); `payslip@1` (tax, month),
`de.wage-tax-certificate@1` (tax, year), `de.tax-return@1` (tax, year), `de.health-insurance-certificate@1`
(tax, year), `receipt@1` (tax, year); `bank-statement@1` (finance, month), `contract@1` (finance);
`rental-contract@1`, `credit-report@1` (housing, expires); `passport@1`, `id-card@1`,
`de.residence-permit@1` (identity, expires, `number` never_model); `letter@1` (personal).

## Document sets are data

JSON files in `apps/api/document-sets/`:

```json
{
  "id": "de.tax-return.employee@1",
  "name": "German tax return, employee",
  "for": "year",
  "slots": [
    { "label": "Wage tax certificate", "types": ["de.wage-tax-certificate@1"], "min": 1 },
    {
      "label": "Health insurance certificate",
      "types": ["de.health-insurance-certificate@1"],
      "min": 1
    },
    { "label": "Receipts", "types": ["receipt@1"], "min": 0 }
  ]
}
```

A slot is filled by confirmed records of one of its `types`; with `for: "year"`, only records whose
period is that year (a `month` period counts for its year). `validNow: true` on a slot counts only
records not expired today. Ship `de.tax-return.employee@1` and `apartment-application@1` (identity:
passport or id-card or residence permit, valid now, min 1; payslip min 3; credit report valid now, min 1).

**Missing** = for each slot, `max(0, min - count)`, with the slot label. Worked out on request, never stored.

## Records

Migration `023-document-records`, table `document_record`:

| Column                     | Notes                                                           |
| -------------------------- | --------------------------------------------------------------- |
| `id`                       | ULID                                                            |
| `document_id`              | references `document(id)`, unique: one record per document      |
| `doc_type`                 | a known type id                                                 |
| `group_name`               | from the type, may be changed by the owner                      |
| `title`                    | owner's title, nullable                                         |
| `issuer`                   | text, nullable                                                  |
| `issued`                   | `YYYY-MM-DD`, nullable                                          |
| `valid_until`              | `YYYY-MM-DD`, nullable, only for types that expire              |
| `period`                   | `YYYY` or `YYYY-MM` as the type says, nullable                  |
| `fields`                   | JSON object, checked against the type's fields                  |
| `review`                   | `proposed` (written by the clone) or `confirmed` (by the owner) |
| `created_at`, `updated_at` |                                                                 |

Deleting a document deletes its record. Only `confirmed` records count for sets and reminders.

## API (owner only, validated with zod contracts in `packages/shared/src/document-records.ts`)

- `GET /api/documents/types`: the types and sets (for the forms).
- `GET /api/documents/records`: all records.
- `PUT /api/documents/:documentId/record`: create or replace the record; from the screen it is
  `confirmed`.
- `DELETE /api/documents/:documentId/record`.
- `GET /api/documents/sets/:setId/missing?period=2025`: `{ set, period, slots: [{label, need, have, missing}] }`.
- `GET /api/documents/ending?days=90`: confirmed records whose `valid_until` is within the days, or past.

Plain sentences in errors, like the other routes. Every write is audited (`document_record.save`,
`document_record.delete`).

## The clone's tools (`assistant-tools.ts`)

- `documents_list` also returns each document's record, with `never_model` fields as `(hidden)`.
- `document_record_propose` (writes): propose a record for a document from what it read; saved as
  `proposed`, never `confirmed`; the owner confirms on the screen.
- `document_set_missing`: what is missing for a set and period.
- `documents_ending`: what ends within N days.

## Screen (Documents page, Cortex design)

Follow `design/cortex/` and the patterns already in the app (Settings panels, `TaskAttention` cards).

- Each document row shows its type and dates when it has a record, and a **Describe** button that opens
  a form: type (select), group, title, issuer, issued, valid until (only when the type expires), period
  (year or month as the type says), and the type's fields. **Save** stores it as confirmed. A proposed
  record shows "Proposed by your clone" with **Confirm** and **Edit**.
- An **Ends soon** block at the top lists records ending within 90 days or already ended, nearest first.
- A **What is missing** block: choose a set and a year; it lists each slot with have / need.
- Phone width without overflow; keyboard reachable; labels on every field.

## Tests

- Types and sets load and validate; a broken file is named in the error.
- A record with an unknown type or a field that does not fit is refused.
- Gate of slice 4: a planted 2025 tax year with one wage tax certificate and no health insurance
  certificate lists exactly "Health insurance certificate: missing 1", and the receipts slot is not
  missing.
- Month periods count for their year; `validNow` ignores expired records; proposed records do not count.
- `ending` lists only confirmed records inside the window, past ones included.
- `never_model` values never appear in any tool output.
- Deleting a document deletes its record.
- Web: the form helpers (which fields a type asks for, period input) as pure functions with tests.

## Docs

docs/26 (slice 4 built note), docs/15 (routes), docs/05 if retrieval changes, CHANGELOG (Unreleased,
Added), docs/memory-bank/activeContext.md.
