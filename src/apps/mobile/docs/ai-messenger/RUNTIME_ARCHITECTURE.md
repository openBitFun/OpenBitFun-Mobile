# Runtime Architecture

## 1. Product requirement

The mobile product must be useful before any desktop device is paired. "Independent" describes the product's availability and workflow, not a requirement that every computation run on the handset.

A task declares an execution requirement. A runtime resolver chooses only a target that advertises the required capabilities. The UI always shows the effective target when it changes availability, permissions, cost or data location.

## 2. Execution classes (v1 scope)

**v1 decision:** Defer Cloud Runtime. v1 focuses strictly on **Mobile foreground** and **Connected runtime** so the product can ship cleanly without blocking on a new managed cloud worker backend.

| Target | Status | Owns execution | Good fit | Constraints |
|---|---|---|---|---|
| Mobile foreground | **v1 active** | Current handset process and platform APIs | Conversation, capture, lightweight foreground tasks, local previews | OS may suspend/kill the app; not a durable background Agent host |
| Connected runtime | **v1 active** | Explicitly paired desktop/CLI host | Repository access, workstation files, GPU workloads, long-running host jobs | Host must be online and advertise the requested capability; permissions are scoped to that host |
| Cloud runtime | *Deferred (post-v1)* | OpenBitFun-managed remote Agent worker | Scheduled follow-ups and device-independent durable background tasks | Deferred until cloud service, quota, tenant isolation and billing contracts are scoped |

**v1 default:** handset for interactive/foreground work and conversations (no desktop required to start); connected runtime for work that needs user-owned local resources or host tools.

## 3. Runtime resolution

A task request carries:
- required capabilities (e.g. web research, file read, repository write, GPU inference);
- data classification and allowed data locations;
- user-selected target preference (This phone, named connected host);
- permission scopes and budget/timeout policy.

Resolution order:
1. Reject targets that do not advertise all required capabilities.
2. Reject targets outside the task's data-location and permission policy.
3. Honor an explicit user target; never silently substitute another target.
4. Default to foreground Mobile for eligible conversational/lightweight work; request a Connected target (or explain why one is needed) when local files, repositories or host tools are required.
5. Before execution, show a confirmation if the chosen target changes data location, incurs a material cost, or accesses a new external resource.

No fallback from a failed Connected run to Mobile (or a future Cloud target) without a new user-visible decision.

## 4. Task and runtime lifecycle

A Task is durable and independent of any individual Run. A Run records one target and one attempt. Target loss marks the active Run interrupted and the Task blocked/waiting; it does not erase the Task or claim the work completed.

- Cloud run: server owns execution and durable state; mobile observes via authenticated event stream/poll recovery.
- Mobile run: explicitly foreground-bound unless a platform capability proves otherwise; backgrounding records interruption/paused state rather than pretending it continues.
- Connected run: selected host owns tools and local files. Host offline produces a waiting state; reconnect does not automatically re-run side effects.

## 5. Capability contract

Runtime descriptors should expose stable, user-independent capability IDs and operational facts:
- target ID/type and display metadata;
- online/available/busy state and last heartbeat;
- capability set and capability versions;
- supported task controls (pause, resume, cancel, retry, streaming);
- data residency / locality labels;
- quota/cost hints when available;
- authentication and permission requirements.

The UI must not infer support from device type or model name.

## 6. Service boundaries

Recommended service seams:
- Conversation service: durable thread, participants, message ordering and revisions.
- Agent directory: agent identity, capabilities, availability and policy.
- Task coordinator: task ownership, delegation, approval gates and lifecycle.
- Runtime registry/resolver: eligible targets and capability negotiation.
- Run executor: target-specific execution adapters.
- Artifact service: immutable artifact revisions and access control.
- Activity/notification service: deduplicated meaningful events and user preferences.
- Memory service: user-controlled memory scopes and provenance.

The current mobile KMP core exposes typed UiState/Intent through core-feature and keeps transport/persistence behind ports. A production integration should preserve that seam; do not expose repositories or wire DTOs directly to UI.

## 7. Failure and recovery

- Network lost: preserve local draft and last confirmed server revision; show stale/connecting state.
- Cloud worker lost: server remains source of truth; reconcile task/run status on reconnect.
- Connected host lost: mark only its active run interrupted; preserve output already acknowledged.
- App process killed: restore from persisted snapshot and server cursor; do not infer ongoing execution from a cached "running" label.
- Retry: create a new Run under the same Task and retain prior attempts.
- Target switch: explicit confirmation and a new Run; show what data/resource changes.

## 8. Delivery gates

Cloud runtime is not production-ready until service ownership, authentication, tenant isolation, quotas/billing, cancellation semantics, artifact storage, event replay, retention and abuse controls are specified and tested. Until then, the prototype uses deterministic local fixtures and labels all runtime statuses as demonstrations.
