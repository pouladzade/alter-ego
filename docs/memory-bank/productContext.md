# Product context — alter-ego

Last updated **2026-12-17**. Canonical: [`../01-product.md`](../01-product.md).

## User needs the product serves

- One owner, one authoritative local installation ([`../01-product.md`](../01-product.md)).
- Correct, current answers with provenance — every claim carries its source and
  status ([`../03-memory-knowledge-graph.md`](../03-memory-knowledge-graph.md)).
- No unauthorized context or actions: four checks evaluated at the moment of use
  and before dispatch ([`../06-security-authority.md`](../06-security-authority.md)).
- Full autonomy within limits the owner defines; approval only outside them.
- New skills by installing a file, never by changing code.
- Secrets (credentials, cards, passport, deeds) in one sealed vault; documents, photos, and videos by rules.
- Messages in the owner's own voice, written for one recipient.
- Visible activity and usage accounting.
- Rebuildable, searchable access to the owner's documents without treating
  search indexes as the source of truth ([`../05-documents-retrieval.md`](../05-documents-retrieval.md)).

## First usable workflow

Jobs and email: queue an application, reply, or search; the agent works inside the owner's limits
in the signed-in browser and confirms the outcome without blind retries ([`../09-domains.md`](../09-domains.md)).

## Authority constraints on development

- Existing AI subscriptions are required; no silent paid API fallback or token
  scraping ([`../02-architecture.md`](../02-architecture.md)).
- Real-account submissions are **not** authorized during development; use
  synthetic fixtures and tests only.
- The legacy prototype and its personal data were removed; do not reintroduce it
  ([`../README.md`](../README.md)).
