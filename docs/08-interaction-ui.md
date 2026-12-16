# Interaction and UI

Specification established 2026-12-12; reviewed 2026-12-13. Intended behavior,
not an implemented product feature.

## Entry points

One chat conversation is the primary entry point. Tasks, approvals, memory, and
activity are first-class views, not hidden debug screens. Internal worker
transcripts are optional diagnostics ([01](01-product.md)).

```mermaid
flowchart TD
    Root[Application shell] --> Chat[Chat]
    Root --> Tasks[Tasks per goal/case]
    Root --> Approvals[Approval queue]
    Root --> Memory[Memory editor]
    Root --> Activity[Activity and usage]
    Root --> Settings[Settings and operations]
```

## Views

**Chat** — the owner asks and directs; the coordinator answers, routes, and
surfaces structured questions as items the owner can answer directly. Messages
link to the runs, cases, and evidence behind them.

**Agent board** — the landing view for the browser agent
([20](20-browser-agent.md)): autopilot switch, Start and Stop, a live timeline of
every step and error, a chat box that talks to the central agent, the queue and
finished lists, today's capacity against the limits, forms to add tasks, the
owner's profile ("About you", with paste-to-fill), and the limits. Clicking a task
opens a detail drawer with what was asked, the result, the answers the agent
chose itself, errors, per-task activity, cost, and "Run again".

**Tasks** — goals and cases with state, progress, blocked reasons, and
pause/stop controls. A paused goal keeps its state and stops scheduling
([07](07-agents-workflows.md)).

**Approvals** — each pending approval shows exactly what would happen: payload
content (diff-style against the previous version), recipient, target, purpose,
and expiry. Actions: approve, reject, or edit (an edit creates a new snapshot
and requires a fresh decision). Expired or revoked approvals are visibly
invalid, not silently retried.

**Memory** — claims browsable by subject with review state filters
(proposed, accepted, disputed, superseded, withdrawn). The owner can accept,
dispute, or correct claims; corrections show supersession history and list the
summaries and drafts that will be invalidated or revalidated as a result
([03](03-memory-knowledge-graph.md)).

**Activity** — a timeline of runs, actions, disclosures, and questions, plus
usage accounting: elapsed time, provider usage, and blocked work
([01](01-product.md)).

**Settings** — accounts, active grants with purpose and expiry (revocable in
one action), provider authentication state, backup controls, and diagnostics.

## Interaction requirements

- Local desktop-first UI served by the application; usable on laptop screens.
  Phone access is a later authenticated client of the same installation
  ([02](02-architecture.md)).
- The UI reflects authority state: stale grants, failed dispatches, and
  pending handovers are visible, with no silent fallback anywhere.
- No telemetry. Logs and diagnostics redact personal content
  ([11](11-installation-operations.md)).

## Non-goals for the first release

No native mobile app, no multi-user interface, no marketplace of domains.
