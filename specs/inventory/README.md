# Operation inventory

`operations.json` is the machine-readable amoCRM inventory for the documented evidence boundary.

## Identity

Each object key is the canonical compact JSON encoding of `[product, service, method, path]`. `id` is exactly the same canonical encoding, so changing any identity component changes the stable ID and cannot be hidden by source-operation naming.

Records with `record_kind: "operation"` have a callable-looking HTTP method and an absolute API path. Records with `record_kind: "family-summary"` use an `@family/<family>` placeholder to preserve coverage evidence when the exact path set is not locally materialized. `@family` entries are not dispatchable. An `operation_kind: "unresolved-operation"` entry is an explicitly retained route pattern whose method set is not known and must not be implemented as an `ANY` request.

## Status fields

The inventory deliberately keeps four independent status dimensions:

- `scope`: `included`, `deferred`, or `excluded-with-reason`.
- `implementation`: `missing`, `descriptor`, `custom-workflow`, or `implemented`.
- `verification`: `untested`, `schema-tested`, `wire-tested`, or `live-verified`.
- `availability`: `documented`, `feature-gated`, or `unknown`.

The inventory does not claim a runtime implementation. All current records are `implementation: missing` and `verification: untested`.

## Provenance

- `source.source_ids` points into [`../upstream/sources.json`](../upstream/sources.json).
- `source_operation_id` is preserved where the local operation extract supplied one.
- `provenance.source_revisions` binds each source claim to a source revision or historical secondary evidence.
- `source.official_kommo_snapshot_materialized` is always `false`: the official Kommo JSON files described by the research note are not present in this repository.
- `reconciliation` separates the reported Kommo OpenAPI family presence from the local amoCRM evidence.

### Date model

All acquisition and source dates use the RFC3339 `full-date` form `YYYY-MM-DD`; compact forms such as `20260911` are invalid. The authoritative relation is recorded in `operations.json.date_model`:

- `operations.json.generated_at` is the inventory acquisition date.
- Every operation `provenance.acquired_on` equals the inventory acquisition date.
- Every source `acquired_on` is less than or equal to the operation acquisition date.
- The Hexlet snapshot `source_acquired_on` equals its declared source `acquired_on`.
- The reconciliation `generated_at` and source catalog `generated_at` equal the inventory acquisition date.

The local Hexlet OpenAPI output is an MIT-licensed secondary schema donor and supplies 140 exact method/path/title rows. The official amoCRM PHP SDK is used for route and behavior corroboration and for supplemental rows that the Hexlet output does not enumerate. The official upstream JSON schemas are not copied into this repository.

## Risk and service origin

`auth` records the proposed credential mechanism, service origin, credential audience, and known scope state. `risk` records HTTP-independent effect classification, reversibility, blast radius, external effect, and confirmation requirement. HTTP method alone is not treated as a sufficient risk signal.

The inventory distinguishes the account CRM origin, dynamic Files drive origin, amojo channel origin, and account-domain/OAuth origin. Channel Chats and OAuth onboarding are retained as deferred family summaries. Amma agent routes are retained as feature-gated operations with unresolved schemas.

## Deterministic commands

The inventory and upstream evidence JSON files are checked-in generated artifacts. Rebuild them only from a reviewed evidence extraction. The validator applies the local `schema.json` with a standard-library JSON Schema subset covering every keyword used by that schema, then applies cross-document checks for row contents, provenance, reconciliation, stable IDs, and aggregates.

Validate the inventory and reconciliation artifacts without network access:

```text
python3 specs/inventory/validate.py
python3 specs/inventory/negative_mutations.py
```

The negative mutation suite copies the owned corpus to temporary directories and verifies rejection of compact dates, extra source revisions, incorrect snapshot-membership flags, and inconsistent acquisition ordering/equality without modifying the working corpus.
