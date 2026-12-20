<!-- GENERATED FILE. Run: node scripts/docs/generate-operation-index.mjs -->
<!-- Source: amocli structured JSON help; do not edit entries by hand. -->

# CLI resource commands

This reference lists 172 resource commands from structured help. Commands include aliases and workflows, so their count differs from the 160 callable operations in the [operation index](operations.md).

Use `--dry-run` to validate a write. Use `--confirm` only when you intend to execute it. Required complete-input fields apply to `--input` and `--stdin`. Replace example values with your own. For constraints and optional flags, run `amocli <resource> <action> --help --json`.

## Find a resource

[leads](#leads) · [account](#account) · [users](#users) · [pipelines](#pipelines) · [statuses](#statuses) · [fields](#fields) · [notes](#notes) · [tasks](#tasks) · [contacts](#contacts) · [companies](#companies) · [currencies](#currencies) · [customers](#customers) · [customer-statuses](#customer-statuses) · [customer-segments](#customer-segments) · [webhooks](#webhooks) · [widgets](#widgets) · [ai-agents](#ai-agents) · [talks](#talks) · [calls](#calls) · [short-links](#short-links) · [salesbot](#salesbot) · [events](#events) · [links](#links) · [contact-chats](#contact-chats) · [field-groups](#field-groups) · [tags](#tags) · [catalogs](#catalogs) · [catalog-elements](#catalog-elements) · [loss-reasons](#loss-reasons) · [roles](#roles) · [files](#files) · [entity-files](#entity-files) · [unsorted](#unsorted) · [sources](#sources)

## leads

Manage leads

### leads get

Fetch one lead

- Required arguments and options: `id` (integer) (or `--id`, `--input`, `--stdin`).
- Required complete-input fields: `id` (integer).
- Effect: read; confirmation not required (scope: single).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli leads get 123`
- Example complete input: `{"id":12345}`

### leads list

List leads

- Required arguments and options: None listed.
- Required complete-input fields: None listed.
- Effect: read; confirmation not required (scope: multiple).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli leads list`
- Example complete input: `{}`

### leads search

Search leads

- Required arguments and options: `query` (string \| integer) (or `--query`, `--input`, `--stdin`).
- Required complete-input fields: None listed.
- Effect: read; confirmation not required (scope: multiple).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli leads search example`
- Example complete input: `{"query":"example"}`

### leads create

Create leads

- Required arguments and options: None listed.
- Required complete-input fields: `body` (array).
- Effect: write; --confirm required (scope: batch).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli leads create --input args.json --dry-run`
- Example complete input: `{"body":[{"name":"Example lead"}]}`

### leads create-complex

Create leads with related records

- Required arguments and options: None listed.
- Required complete-input fields: `body` (array).
- Effect: write; --confirm required (scope: batch).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli leads create-complex --input args.json --dry-run`
- Example complete input: `{"body":[{"name":"Example lead"}]}`

### leads update

Update one lead

- Required arguments and options: `id` (integer) (or `--id`, `--input`, `--stdin`).
- Required complete-input fields: `body` (object); `id` (integer).
- Effect: write; --confirm required (scope: single).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli leads update --input args.json --dry-run`
- Example complete input: `{"body":{"name":"Example lead"},"id":12345}`

### leads update-batch

Update multiple leads

- Required arguments and options: None listed.
- Required complete-input fields: `body` (array).
- Effect: write; --confirm required (scope: batch).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli leads update-batch --input args.json --dry-run`
- Example complete input: `{"body":[{"id":12345,"name":"Example lead"}]}`

### leads move

Move leads

- Required arguments and options: `id` (integer); `--status` (integer).
- Required complete-input fields: None listed.
- Effect: write; --confirm required (scope: single).
- Example: `amocli leads move 123 --status 456 --dry-run`

### leads assign

Assign leads

- Required arguments and options: `id` (integer); `--user` (integer).
- Required complete-input fields: None listed.
- Effect: write; --confirm required (scope: single).
- Example: `amocli leads assign 123 --user 456 --dry-run`

### leads show

Show related details for leads

- Required arguments and options: `id` (integer).
- Required complete-input fields: None listed.
- Effect: composite-read; confirmation not required (scope: composite).
- Example: `amocli leads show 123`

### leads contacts

Read contacts for leads

- Required arguments and options: `id` (integer).
- Required complete-input fields: None listed.
- Effect: composite-read; confirmation not required (scope: composite).
- Example: `amocli leads contacts 123`

### leads tasks

Read tasks for leads

- Required arguments and options: `id` (integer).
- Required complete-input fields: None listed.
- Effect: composite-read; confirmation not required (scope: composite).
- Example: `amocli leads tasks 123`

### leads notes

Read notes for leads

- Required arguments and options: `id` (integer).
- Required complete-input fields: None listed.
- Effect: composite-read; confirmation not required (scope: composite).
- Example: `amocli leads notes 123`

### leads timeline

Read timeline for leads

- Required arguments and options: `id` (integer).
- Required complete-input fields: None listed.
- Effect: composite-read; confirmation not required (scope: composite).
- Example: `amocli leads timeline 123`

## account

Manage account

### account get

Fetch one account

- Required arguments and options: None listed.
- Required complete-input fields: None listed.
- Effect: read; confirmation not required (scope: single).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli account get`
- Example complete input: `{}`

## users

Manage users

### users list

List users

- Required arguments and options: None listed.
- Required complete-input fields: None listed.
- Effect: read; confirmation not required (scope: multiple).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli users list`
- Example complete input: `{}`

### users get

Fetch one users

- Required arguments and options: `id` (integer) (or `--id`, `--input`, `--stdin`).
- Required complete-input fields: `id` (integer).
- Effect: read; confirmation not required (scope: single).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli users get 123`
- Example complete input: `{"id":12345}`

### users create

Create users

- Required arguments and options: None listed.
- Required complete-input fields: `body` (array).
- Effect: write; --confirm required (scope: batch).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli users create --input args.json --dry-run`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

## pipelines

Manage pipelines

### pipelines list

List pipelines

- Required arguments and options: None listed.
- Required complete-input fields: None listed.
- Effect: read; confirmation not required (scope: multiple).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli pipelines list`
- Example complete input: `{}`

### pipelines get

Fetch one pipelines

- Required arguments and options: `id` (integer) (or `--id`, `--input`, `--stdin`).
- Required complete-input fields: `id` (integer).
- Effect: read; confirmation not required (scope: single).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli pipelines get 123`
- Example complete input: `{"id":12345}`

### pipelines create

Create pipelines

- Required arguments and options: None listed.
- Required complete-input fields: `body` (array).
- Effect: write; --confirm required (scope: batch).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli pipelines create --input args.json --dry-run`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

### pipelines update-batch

Update multiple pipelines

- Required arguments and options: None listed.
- Required complete-input fields: `body` (array).
- Effect: write; --confirm required (scope: batch).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli pipelines update-batch --input args.json --dry-run`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

### pipelines update

Update one pipelines

- Required arguments and options: None listed.
- Required complete-input fields: `body` (object); `id` (integer).
- Effect: write; --confirm required (scope: single).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli pipelines update --input args.json --dry-run`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

### pipelines delete

Delete pipelines

- Required arguments and options: None listed.
- Required complete-input fields: `id` (integer).
- Effect: write; --confirm required (scope: single).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli pipelines delete --input args.json --dry-run`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

## statuses

Manage statuses

### statuses list

List statuses

- Required arguments and options: `pipeline_id` (integer) (or `--input`, `--stdin`).
- Required complete-input fields: `pipeline_id` (integer).
- Effect: read; confirmation not required (scope: multiple).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli statuses list 123`
- Example complete input: `{"pipeline_id":12345}`

### statuses get

Fetch one statuses

- Required arguments and options: `pipeline_id` (integer) (or `--input`, `--stdin`); `id` (integer) (or `--id`, `--input`, `--stdin`).
- Required complete-input fields: `id` (integer); `pipeline_id` (integer).
- Effect: read; confirmation not required (scope: single).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli statuses get 123 123`
- Example complete input: `{"id":12345,"pipeline_id":12345}`

### statuses create

Create statuses

- Required arguments and options: None listed.
- Required complete-input fields: `body` (array); `pipeline_id` (integer).
- Effect: write; --confirm required (scope: batch).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli statuses create --input args.json --dry-run`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

### statuses update-batch

Update multiple statuses

- Required arguments and options: None listed.
- Required complete-input fields: `body` (array); `pipeline_id` (integer).
- Effect: write; --confirm required (scope: batch).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli statuses update-batch --input args.json --dry-run`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

### statuses update

Update one statuses

- Required arguments and options: None listed.
- Required complete-input fields: `body` (object); `id` (integer); `pipeline_id` (integer).
- Effect: write; --confirm required (scope: single).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli statuses update --input args.json --dry-run`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

### statuses delete

Delete statuses

- Required arguments and options: None listed.
- Required complete-input fields: `id` (integer); `pipeline_id` (integer).
- Effect: write; --confirm required (scope: single).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli statuses delete --input args.json --dry-run`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

## fields

Manage fields

### fields list

List fields

- Required arguments and options: `entity_type` (string) (or `--input`, `--stdin`).
- Required complete-input fields: `entity_type` (string).
- Effect: read; confirmation not required (scope: multiple).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli fields list leads`
- Example complete input: `{"entity_type":"leads"}`

### fields get

Fetch one fields

- Required arguments and options: `entity_type` (string) (or `--input`, `--stdin`); `id` (integer) (or `--id`, `--input`, `--stdin`).
- Required complete-input fields: `entity_type` (string); `id` (integer).
- Effect: read; confirmation not required (scope: single).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli fields get leads 123`
- Example complete input: `{"entity_type":"leads","id":12345}`

### fields create

Create fields

- Required arguments and options: None listed.
- Required complete-input fields: `body` (array); `entity_type` (string).
- Effect: write; --confirm required (scope: batch).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli fields create --input args.json --dry-run`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

### fields update-batch

Update multiple fields

- Required arguments and options: None listed.
- Required complete-input fields: `body` (array); `entity_type` (string).
- Effect: write; --confirm required (scope: batch).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli fields update-batch --input args.json --dry-run`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

### fields update

Update one fields

- Required arguments and options: None listed.
- Required complete-input fields: `body` (object); `entity_type` (string); `id` (integer).
- Effect: write; --confirm required (scope: single).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli fields update --input args.json --dry-run`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

### fields delete

Delete fields

- Required arguments and options: None listed.
- Required complete-input fields: `entity_type` (string); `id` (integer).
- Effect: write; --confirm required (scope: single).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli fields delete --input args.json --dry-run`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

## notes

Manage notes

### notes add

Add a note to a lead

- Required arguments and options: `--lead` (integer); `--text` (string).
- Required complete-input fields: None listed.
- Effect: write; --confirm required (scope: single).
- Example: `amocli notes add --lead 123 --text "Example" --dry-run`

### notes list

List notes by entity type

- Required arguments and options: None listed.
- Required complete-input fields: `entity_type` (string).
- Effect: read; confirmation not required (scope: multiple).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli notes list --input args.json`
- Example complete input: `{"entity_type":"leads"}`

### notes get

Fetch one notes by entity type

- Required arguments and options: None listed.
- Required complete-input fields: `entity_type` (string); `id` (integer).
- Effect: read; confirmation not required (scope: single).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli notes get --input args.json`
- Example complete input: `{"entity_type":"leads","id":12345}`

### notes create

Create notes by entity type

- Required arguments and options: None listed.
- Required complete-input fields: `body` (array); `entity_type` (string).
- Effect: write; --confirm required (scope: batch).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli notes create --input args.json --dry-run`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

### notes update-batch

Update multiple notes by entity type

- Required arguments and options: None listed.
- Required complete-input fields: `body` (array); `entity_type` (string).
- Effect: write; --confirm required (scope: batch).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli notes update-batch --input args.json --dry-run`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

### notes update

Update one notes by entity type

- Required arguments and options: None listed.
- Required complete-input fields: `body` (object); `entity_type` (string); `id` (integer).
- Effect: write; --confirm required (scope: single).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli notes update --input args.json --dry-run`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

### notes list-for-entity

List notes for one entity

- Required arguments and options: None listed.
- Required complete-input fields: `entity_type` (string); `entity_id` (integer).
- Effect: read; confirmation not required (scope: multiple).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli notes list-for-entity --input args.json`
- Example complete input: `{"entity_id":12345,"entity_type":"leads"}`

### notes get-for-entity

Fetch one notes for one entity

- Required arguments and options: None listed.
- Required complete-input fields: `entity_type` (string); `entity_id` (integer); `note_id` (integer).
- Effect: read; confirmation not required (scope: single).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli notes get-for-entity --input args.json`
- Example complete input: `{"entity_id":12345,"entity_type":"leads","note_id":12345}`

### notes create-for-entity

Create notes for one entity

- Required arguments and options: None listed.
- Required complete-input fields: `body` (array); `entity_type` (string); `entity_id` (integer).
- Effect: write; --confirm required (scope: batch).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli notes create-for-entity --input args.json --dry-run`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

### notes update-batch-for-entity

Update multiple notes for one entity

- Required arguments and options: None listed.
- Required complete-input fields: `body` (array); `entity_type` (string); `entity_id` (integer).
- Effect: write; --confirm required (scope: batch).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli notes update-batch-for-entity --input args.json --dry-run`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

### notes update-for-entity

Update one notes for one entity

- Required arguments and options: None listed.
- Required complete-input fields: `body` (object); `entity_type` (string); `entity_id` (integer); `note_id` (integer).
- Effect: write; --confirm required (scope: single).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli notes update-for-entity --input args.json --dry-run`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

### notes pin

Pin notes by entity type

- Required arguments and options: None listed.
- Required complete-input fields: `entity_type` (string); `id` (integer).
- Effect: write; --confirm required (scope: single).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli notes pin --input args.json --dry-run`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

### notes unpin

Unpin notes by entity type

- Required arguments and options: None listed.
- Required complete-input fields: `entity_type` (string); `id` (integer).
- Effect: write; --confirm required (scope: single).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli notes unpin --input args.json --dry-run`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

## tasks

Manage tasks

### tasks list

List tasks

- Required arguments and options: None listed.
- Required complete-input fields: None listed.
- Effect: read; confirmation not required (scope: multiple).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli tasks list`
- Example complete input: `{}`

### tasks get

Fetch one task

- Required arguments and options: `id` (integer) (or `--id`, `--input`, `--stdin`).
- Required complete-input fields: `id` (integer).
- Effect: read; confirmation not required (scope: single).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli tasks get 123`
- Example complete input: `{"id":12345}`

### tasks create

Create tasks

- Required arguments and options: None listed.
- Required complete-input fields: `body` (array).
- Effect: write; --confirm required (scope: batch).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli tasks create --input args.json --dry-run`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

### tasks update

Update one task

- Required arguments and options: `id` (integer) (or `--id`, `--input`, `--stdin`).
- Required complete-input fields: `body` (object); `id` (integer).
- Effect: write; --confirm required (scope: single).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli tasks update --input args.json --dry-run`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

### tasks complete

Complete tasks

- Required arguments and options: `id` (integer); `--result` (string).
- Required complete-input fields: None listed.
- Effect: write; --confirm required (scope: single).
- Example: `amocli tasks complete 123 --result "Done" --dry-run`

### tasks update-batch

Update multiple tasks

- Required arguments and options: None listed.
- Required complete-input fields: `body` (array).
- Effect: write; --confirm required (scope: batch).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli tasks update-batch --input args.json --dry-run`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

## contacts

Manage contacts

### contacts list

List contacts

- Required arguments and options: None listed.
- Required complete-input fields: None listed.
- Effect: read; confirmation not required (scope: multiple).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli contacts list`
- Example complete input: `{}`

### contacts get

Fetch one contact

- Required arguments and options: `id` (integer) (or `--id`, `--input`, `--stdin`).
- Required complete-input fields: `id` (integer).
- Effect: read; confirmation not required (scope: single).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli contacts get 123`
- Example complete input: `{"id":12345}`

### contacts search

Search contacts

- Required arguments and options: `query` (string \| integer) (or `--query`, `--input`, `--stdin`).
- Required complete-input fields: None listed.
- Effect: read; confirmation not required (scope: multiple).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli contacts search example`
- Example complete input: `{"query":"example"}`

### contacts create

Create contacts

- Required arguments and options: None listed.
- Required complete-input fields: `body` (array).
- Effect: write; --confirm required (scope: batch).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli contacts create --input args.json --dry-run`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

### contacts update

Update one contact

- Required arguments and options: `id` (integer) (or `--id`, `--input`, `--stdin`).
- Required complete-input fields: `body` (object); `id` (integer).
- Effect: write; --confirm required (scope: single).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli contacts update --input args.json --dry-run`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

### contacts update-batch

Update multiple contacts

- Required arguments and options: None listed.
- Required complete-input fields: `body` (array).
- Effect: write; --confirm required (scope: batch).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli contacts update-batch --input args.json --dry-run`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

## companies

Manage companies

### companies list

List companies

- Required arguments and options: None listed.
- Required complete-input fields: None listed.
- Effect: read; confirmation not required (scope: multiple).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli companies list`
- Example complete input: `{}`

### companies get

Fetch one company

- Required arguments and options: `id` (integer) (or `--id`, `--input`, `--stdin`).
- Required complete-input fields: `id` (integer).
- Effect: read; confirmation not required (scope: single).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli companies get 123`
- Example complete input: `{"id":12345}`

### companies search

Search companies

- Required arguments and options: `query` (string \| integer) (or `--query`, `--input`, `--stdin`).
- Required complete-input fields: None listed.
- Effect: read; confirmation not required (scope: multiple).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli companies search example`
- Example complete input: `{"query":"example"}`

### companies create

Create companies

- Required arguments and options: None listed.
- Required complete-input fields: `body` (array).
- Effect: write; --confirm required (scope: batch).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli companies create --input args.json --dry-run`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

### companies update

Update one company

- Required arguments and options: `id` (integer) (or `--id`, `--input`, `--stdin`).
- Required complete-input fields: `body` (object); `id` (integer).
- Effect: write; --confirm required (scope: single).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli companies update --input args.json --dry-run`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

### companies update-batch

Update multiple companies

- Required arguments and options: None listed.
- Required complete-input fields: `body` (array).
- Effect: write; --confirm required (scope: batch).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli companies update-batch --input args.json --dry-run`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

## currencies

Manage currencies

### currencies list

List currencies

- Required arguments and options: None listed.
- Required complete-input fields: None listed.
- Effect: read; confirmation not required (scope: multiple).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli currencies list --input args.json`
- Example complete input: `{}`

## customers

Manage customers

### customers list

List customers

- Required arguments and options: None listed.
- Required complete-input fields: None listed.
- Effect: read; confirmation not required (scope: multiple).
- Complete input sources: `--input`, `--stdin`.
- Prerequisite: Customer features and account permissions are required; availability does not imply authorization.
- Example: `amocli customers list --input args.json`
- Example complete input: `{}`

### customers get

Fetch one customers

- Required arguments and options: None listed.
- Required complete-input fields: `id` (integer).
- Effect: read; confirmation not required (scope: single).
- Complete input sources: `--input`, `--stdin`.
- Prerequisite: Customer features and account permissions are required; availability does not imply authorization.
- Example: `amocli customers get --input args.json`
- Example complete input: `{"id":12345}`

### customers create

Create customers

- Required arguments and options: None listed.
- Required complete-input fields: `body` (array).
- Effect: write; --confirm required (scope: batch).
- Complete input sources: `--input`, `--stdin`.
- Prerequisite: Customer features and account permissions are required; availability does not imply authorization.
- Example: `amocli customers create --input args.json --dry-run`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

### customers update

Update one customers

- Required arguments and options: None listed.
- Required complete-input fields: `body` (object); `id` (integer).
- Effect: write; --confirm required (scope: single).
- Complete input sources: `--input`, `--stdin`.
- Prerequisite: Customer features and account permissions are required; availability does not imply authorization.
- Example: `amocli customers update --input args.json --dry-run`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

### customers update-batch

Update multiple customers

- Required arguments and options: None listed.
- Required complete-input fields: `body` (array).
- Effect: write; --confirm required (scope: batch).
- Complete input sources: `--input`, `--stdin`.
- Prerequisite: Customer features and account permissions are required; availability does not imply authorization.
- Example: `amocli customers update-batch --input args.json --dry-run`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

### customers list-transactions

List transactions across the account

- Required arguments and options: None listed.
- Required complete-input fields: None listed.
- Effect: read; --confirm required (scope: multiple).
- Complete input sources: `--input`, `--stdin`.
- Prerequisite: Customer features and account permissions are required; availability does not imply authorization.
- Example: `amocli customers list-transactions --input args.json --dry-run`
- Example complete input: `{}`

### customers list-customer-transactions

List transactions for one customer

- Required arguments and options: None listed.
- Required complete-input fields: `customer_id` (integer).
- Effect: read; --confirm required (scope: multiple).
- Complete input sources: `--input`, `--stdin`.
- Prerequisite: Customer features and account permissions are required; availability does not imply authorization.
- Example: `amocli customers list-customer-transactions --input args.json --dry-run`
- Example complete input: `{"customer_id":12345}`

### customers create-transactions

Create transactions for one customer

- Required arguments and options: None listed.
- Required complete-input fields: `customer_id` (integer); `body` (array).
- Effect: write; --confirm required (scope: batch).
- Complete input sources: `--input`, `--stdin`.
- Prerequisite: Customer features and account permissions are required; availability does not imply authorization.
- Example: `amocli customers create-transactions --input args.json --dry-run`
- Example complete input: `{"body":[{"price":500}],"customer_id":123}`

### customers delete-transaction

Delete one customer transaction

- Required arguments and options: None listed.
- Required complete-input fields: `customer_id` (integer); `transaction_id` (integer).
- Effect: write; --confirm required (scope: single).
- Complete input sources: `--input`, `--stdin`.
- Prerequisite: Customer features and account permissions are required; availability does not imply authorization.
- Example: `amocli customers delete-transaction --input args.json --dry-run`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

### customers adjust-bonus-points

Earn or redeem customer bonus points

- Required arguments and options: None listed.
- Required complete-input fields: `body` (object); `customer_id` (integer).
- Effect: write; --confirm required (scope: single).
- Complete input sources: `--input`, `--stdin`.
- Prerequisite: Customer features and account permissions are required; availability does not imply authorization.
- Example: `amocli customers adjust-bonus-points --input args.json --dry-run`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

### customers set-mode

Enable or switch customer mode

- Required arguments and options: None listed.
- Required complete-input fields: `body` (object).
- Effect: write; --confirm required (scope: single).
- Complete input sources: `--input`, `--stdin`.
- Prerequisite: Customer features and account permissions are required; availability does not imply authorization.
- Example: `amocli customers set-mode --input args.json --dry-run`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

## customer-statuses

Manage customer-statuses

### customer-statuses list

List customer-statuses

- Required arguments and options: None listed.
- Required complete-input fields: None listed.
- Effect: read; confirmation not required (scope: multiple).
- Complete input sources: `--input`, `--stdin`.
- Prerequisite: Customer features and account permissions are required; availability does not imply authorization.
- Example: `amocli customer-statuses list --input args.json`
- Example complete input: `{}`

### customer-statuses get

Fetch one customer-statuses

- Required arguments and options: None listed.
- Required complete-input fields: `id` (integer).
- Effect: read; confirmation not required (scope: single).
- Complete input sources: `--input`, `--stdin`.
- Prerequisite: Customer features and account permissions are required; availability does not imply authorization.
- Example: `amocli customer-statuses get --input args.json`
- Example complete input: `{"id":12345}`

### customer-statuses create

Create customer-statuses

- Required arguments and options: None listed.
- Required complete-input fields: `body` (array).
- Effect: write; --confirm required (scope: batch).
- Complete input sources: `--input`, `--stdin`.
- Prerequisite: Customer features and account permissions are required; availability does not imply authorization.
- Example: `amocli customer-statuses create --input args.json --dry-run`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

### customer-statuses update

Update one customer-statuses

- Required arguments and options: None listed.
- Required complete-input fields: `body` (object); `id` (integer).
- Effect: write; --confirm required (scope: single).
- Complete input sources: `--input`, `--stdin`.
- Prerequisite: Customer features and account permissions are required; availability does not imply authorization.
- Example: `amocli customer-statuses update --input args.json --dry-run`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

### customer-statuses delete

Delete customer-statuses

- Required arguments and options: None listed.
- Required complete-input fields: `id` (integer).
- Effect: write; --confirm required (scope: single).
- Complete input sources: `--input`, `--stdin`.
- Prerequisite: Customer features and account permissions are required; availability does not imply authorization.
- Example: `amocli customer-statuses delete --input args.json --dry-run`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

## customer-segments

Manage customer-segments

### customer-segments list

List customer-segments

- Required arguments and options: None listed.
- Required complete-input fields: None listed.
- Effect: read; confirmation not required (scope: multiple).
- Complete input sources: `--input`, `--stdin`.
- Prerequisite: Customer features and account permissions are required; availability does not imply authorization.
- Example: `amocli customer-segments list --input args.json`
- Example complete input: `{}`

### customer-segments get

Fetch one customer-segments

- Required arguments and options: None listed.
- Required complete-input fields: `id` (integer).
- Effect: read; confirmation not required (scope: single).
- Complete input sources: `--input`, `--stdin`.
- Prerequisite: Customer features and account permissions are required; availability does not imply authorization.
- Example: `amocli customer-segments get --input args.json`
- Example complete input: `{"id":12345}`

### customer-segments create

Create customer-segments

- Required arguments and options: None listed.
- Required complete-input fields: `body` (object).
- Effect: write; --confirm required (scope: single).
- Complete input sources: `--input`, `--stdin`.
- Prerequisite: Customer features and account permissions are required; availability does not imply authorization.
- Example: `amocli customer-segments create --input args.json --dry-run`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

### customer-segments update

Update one customer-segments

- Required arguments and options: None listed.
- Required complete-input fields: `body` (object); `id` (integer).
- Effect: write; --confirm required (scope: single).
- Complete input sources: `--input`, `--stdin`.
- Prerequisite: Customer features and account permissions are required; availability does not imply authorization.
- Example: `amocli customer-segments update --input args.json --dry-run`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

### customer-segments delete

Delete customer-segments

- Required arguments and options: None listed.
- Required complete-input fields: `id` (integer).
- Effect: write; --confirm required (scope: single).
- Complete input sources: `--input`, `--stdin`.
- Prerequisite: Customer features and account permissions are required; availability does not imply authorization.
- Example: `amocli customer-segments delete --input args.json --dry-run`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

## webhooks

Manage webhooks integration settings

### webhooks list

List webhooks

- Required arguments and options: None listed.
- Required complete-input fields: None listed.
- Effect: read; confirmation not required (scope: multiple).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli webhooks list --input args.json`
- Example complete input: `{}`

### webhooks subscribe

Subscribe webhooks

- Required arguments and options: None listed.
- Required complete-input fields: `body` (object).
- Effect: write; --confirm required (scope: single).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli webhooks subscribe --input args.json --dry-run`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

### webhooks unsubscribe

Unsubscribe webhooks

- Required arguments and options: None listed.
- Required complete-input fields: `body` (object).
- Effect: write; --confirm required (scope: single).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli webhooks unsubscribe --input args.json --dry-run`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

## widgets

Manage widgets integration settings

### widgets list

List widgets

- Required arguments and options: None listed.
- Required complete-input fields: None listed.
- Effect: read; confirmation not required (scope: multiple).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli widgets list --input args.json`
- Example complete input: `{}`

### widgets get

Fetch one widgets

- Required arguments and options: None listed.
- Required complete-input fields: `widget_code` (string).
- Effect: read; confirmation not required (scope: single).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli widgets get --input args.json`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

### widgets install

Install widgets

- Required arguments and options: None listed.
- Required complete-input fields: `body` (object); `widget_code` (string).
- Effect: write; --confirm required (scope: single).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli widgets install --input args.json --dry-run`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

### widgets uninstall

Uninstall widgets

- Required arguments and options: None listed.
- Required complete-input fields: `widget_code` (string).
- Effect: write; --confirm required (scope: single).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli widgets uninstall --input args.json --dry-run`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

## ai-agents

Manage AI agents (requires the AI agents account feature and access)

### ai-agents list

List ai-agents (requires the AI agents account feature and access)

- Required arguments and options: None listed.
- Required complete-input fields: None listed.
- Effect: read; confirmation not required (scope: multiple).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli ai-agents list --input args.json`
- Example complete input: `{}`

### ai-agents get

Fetch one ai-agents (requires the AI agents account feature and access)

- Required arguments and options: None listed.
- Required complete-input fields: `id` (string).
- Effect: read; confirmation not required (scope: single).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli ai-agents get --input args.json`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

### ai-agents create

Create ai-agents (requires the AI agents account feature and access)

- Required arguments and options: None listed.
- Required complete-input fields: `body` (array).
- Effect: write; --confirm required (scope: batch).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli ai-agents create --input args.json --dry-run`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

### ai-agents update

Update one ai-agents (requires the AI agents account feature and access)

- Required arguments and options: None listed.
- Required complete-input fields: `id` (string); `body` (object).
- Effect: write; --confirm required (scope: single).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli ai-agents update --input args.json --dry-run`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

### ai-agents delete

Delete ai-agents (requires the AI agents account feature and access)

- Required arguments and options: None listed.
- Required complete-input fields: `id` (string).
- Effect: write; --confirm required (scope: single).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli ai-agents delete --input args.json --dry-run`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

## talks

Manage talks communications

### talks get

Fetch one talks

- Required arguments and options: None listed.
- Required complete-input fields: `id` (integer).
- Effect: read; confirmation not required (scope: single).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli talks get --input args.json`
- Example complete input: `{"id":12345}`

### talks close

Close talks

- Required arguments and options: None listed.
- Required complete-input fields: `body` (object); `id` (integer).
- Effect: write; --confirm required (scope: single).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli talks close --input args.json --dry-run`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

## calls

Manage calls communications

### calls create

Create calls

- Required arguments and options: None listed.
- Required complete-input fields: `body` (array).
- Effect: write; --confirm required (scope: batch).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli calls create --input args.json --dry-run`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

## short-links

Manage short-links integration settings

### short-links create

Create short-links

- Required arguments and options: None listed.
- Required complete-input fields: `body` (array).
- Effect: write; --confirm required (scope: batch).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli short-links create --input args.json --dry-run`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

## salesbot

Manage salesbot communications

### salesbot continue

Continue salesbot

- Required arguments and options: None listed.
- Required complete-input fields: `body` (object); `bot_id` (integer); `bot_type` (string); `continue_id` (integer).
- Effect: write; --confirm required (scope: single).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli salesbot continue --input args.json --dry-run`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

## events

Manage events

### events list

List events

- Required arguments and options: None listed.
- Required complete-input fields: None listed.
- Effect: read; confirmation not required (scope: multiple).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli events list --input args.json`
- Example complete input: `{}`

### events get

Fetch one events

- Required arguments and options: None listed.
- Required complete-input fields: `id` (string).
- Effect: read; confirmation not required (scope: single).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli events get --input args.json`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

### events types

List available event types

- Required arguments and options: None listed.
- Required complete-input fields: None listed.
- Effect: read; confirmation not required (scope: single).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli events types --input args.json`
- Example complete input: `{}`

## links

Manage links

### links list

List links by entity type

- Required arguments and options: None listed.
- Required complete-input fields: `entity_type` (string); `filter` (object).
- Effect: read; confirmation not required (scope: multiple).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli links list --input args.json`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

### links list-for-entity

List links for one entity

- Required arguments and options: None listed.
- Required complete-input fields: `entity_id` (integer); `entity_type` (string).
- Effect: read; confirmation not required (scope: multiple).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli links list-for-entity --input args.json`
- Example complete input: `{"entity_id":12345,"entity_type":"leads"}`

### links link

Link links by entity type

- Required arguments and options: None listed.
- Required complete-input fields: `body` (array); `entity_type` (string).
- Effect: write; --confirm required (scope: batch).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli links link --input args.json --dry-run`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

### links unlink

Unlink links by entity type

- Required arguments and options: None listed.
- Required complete-input fields: `body` (array); `entity_type` (string).
- Effect: write; --confirm required (scope: batch).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli links unlink --input args.json --dry-run`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

### links link-for-entity

Link links for one entity

- Required arguments and options: None listed.
- Required complete-input fields: `body` (array); `entity_id` (integer); `entity_type` (string).
- Effect: write; --confirm required (scope: batch).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli links link-for-entity --input args.json --dry-run`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

### links unlink-for-entity

Unlink links for one entity

- Required arguments and options: None listed.
- Required complete-input fields: `body` (array); `entity_id` (integer); `entity_type` (string).
- Effect: write; --confirm required (scope: batch).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli links unlink-for-entity --input args.json --dry-run`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

## contact-chats

Manage contact-chats

### contact-chats list

List contact chat links

- Required arguments and options: None listed.
- Required complete-input fields: None listed.
- Effect: read; confirmation not required (scope: multiple).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli contact-chats list --input args.json`
- Example complete input: `{}`

### contact-chats link

Link chats to contacts

- Required arguments and options: None listed.
- Required complete-input fields: `body` (array).
- Effect: write; --confirm required (scope: batch).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli contact-chats link --input args.json --dry-run`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

## field-groups

Manage field-groups

### field-groups list

List field-groups

- Required arguments and options: None listed.
- Required complete-input fields: `entity_type` (string).
- Effect: read; confirmation not required (scope: multiple).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli field-groups list --input args.json`
- Example complete input: `{"entity_type":"leads"}`

### field-groups get

Fetch one field-groups

- Required arguments and options: None listed.
- Required complete-input fields: `entity_type` (string); `id` (integer).
- Effect: read; confirmation not required (scope: single).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli field-groups get --input args.json`
- Example complete input: `{"entity_type":"leads","id":12345}`

### field-groups create

Create field-groups

- Required arguments and options: None listed.
- Required complete-input fields: `body` (array); `entity_type` (string).
- Effect: write; --confirm required (scope: batch).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli field-groups create --input args.json --dry-run`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

### field-groups update

Update one field-groups

- Required arguments and options: None listed.
- Required complete-input fields: `body` (object); `entity_type` (string); `id` (integer).
- Effect: write; --confirm required (scope: single).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli field-groups update --input args.json --dry-run`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

### field-groups delete

Delete field-groups

- Required arguments and options: None listed.
- Required complete-input fields: `entity_type` (string); `id` (integer).
- Effect: write; --confirm required (scope: single).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli field-groups delete --input args.json --dry-run`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

## tags

Manage tags

### tags list

List tags

- Required arguments and options: None listed.
- Required complete-input fields: `entity_type` (string).
- Effect: read; confirmation not required (scope: multiple).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli tags list --input args.json`
- Example complete input: `{"entity_type":"leads"}`

### tags create

Create tags

- Required arguments and options: None listed.
- Required complete-input fields: `body` (array); `entity_type` (string).
- Effect: write; --confirm required (scope: batch).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli tags create --input args.json --dry-run`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

## catalogs

Manage catalogs

### catalogs list

List catalogs

- Required arguments and options: None listed.
- Required complete-input fields: None listed.
- Effect: read; confirmation not required (scope: multiple).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli catalogs list --input args.json`
- Example complete input: `{}`

### catalogs get

Fetch one catalogs

- Required arguments and options: None listed.
- Required complete-input fields: `id` (integer).
- Effect: read; confirmation not required (scope: single).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli catalogs get --input args.json`
- Example complete input: `{"id":12345}`

### catalogs create

Create catalogs

- Required arguments and options: None listed.
- Required complete-input fields: `body` (array).
- Effect: write; --confirm required (scope: batch).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli catalogs create --input args.json --dry-run`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

### catalogs update-batch

Update multiple catalogs

- Required arguments and options: None listed.
- Required complete-input fields: `body` (array).
- Effect: write; --confirm required (scope: batch).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli catalogs update-batch --input args.json --dry-run`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

### catalogs update

Update one catalogs

- Required arguments and options: None listed.
- Required complete-input fields: `body` (object); `id` (integer).
- Effect: write; --confirm required (scope: single).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli catalogs update --input args.json --dry-run`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

## catalog-elements

Manage catalog-elements

### catalog-elements list

List catalog-elements

- Required arguments and options: None listed.
- Required complete-input fields: `catalog_id` (integer).
- Effect: read; confirmation not required (scope: multiple).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli catalog-elements list --input args.json`
- Example complete input: `{"catalog_id":12345}`

### catalog-elements get

Fetch one catalog-elements

- Required arguments and options: None listed.
- Required complete-input fields: `catalog_id` (integer); `id` (integer).
- Effect: read; confirmation not required (scope: single).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli catalog-elements get --input args.json`
- Example complete input: `{"catalog_id":12345,"id":12345}`

### catalog-elements create

Create catalog-elements

- Required arguments and options: None listed.
- Required complete-input fields: `body` (array); `catalog_id` (integer).
- Effect: write; --confirm required (scope: batch).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli catalog-elements create --input args.json --dry-run`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

### catalog-elements update-batch

Update multiple catalog-elements

- Required arguments and options: None listed.
- Required complete-input fields: `body` (array); `catalog_id` (integer).
- Effect: write; --confirm required (scope: batch).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli catalog-elements update-batch --input args.json --dry-run`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

### catalog-elements update

Update one catalog-elements

- Required arguments and options: None listed.
- Required complete-input fields: `body` (object); `catalog_id` (integer); `id` (integer).
- Effect: write; --confirm required (scope: single).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli catalog-elements update --input args.json --dry-run`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

## loss-reasons

Manage loss-reasons

### loss-reasons list

List loss-reasons

- Required arguments and options: None listed.
- Required complete-input fields: None listed.
- Effect: read; confirmation not required (scope: multiple).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli loss-reasons list --input args.json`
- Example complete input: `{}`

### loss-reasons get

Fetch one loss-reasons

- Required arguments and options: None listed.
- Required complete-input fields: `id` (integer).
- Effect: read; confirmation not required (scope: single).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli loss-reasons get --input args.json`
- Example complete input: `{"id":12345}`

### loss-reasons create

Create loss-reasons

- Required arguments and options: None listed.
- Required complete-input fields: `body` (array).
- Effect: write; --confirm required (scope: batch).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli loss-reasons create --input args.json --dry-run`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

### loss-reasons update-batch

Update multiple loss-reasons

- Required arguments and options: None listed.
- Required complete-input fields: `body` (array).
- Effect: write; --confirm required (scope: batch).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli loss-reasons update-batch --input args.json --dry-run`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

### loss-reasons update

Update one loss-reasons

- Required arguments and options: None listed.
- Required complete-input fields: `body` (object); `id` (integer).
- Effect: write; --confirm required (scope: single).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli loss-reasons update --input args.json --dry-run`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

### loss-reasons delete

Delete loss-reasons

- Required arguments and options: None listed.
- Required complete-input fields: `id` (integer).
- Effect: write; --confirm required (scope: single).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli loss-reasons delete --input args.json --dry-run`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

## roles

Manage roles

### roles list

List roles

- Required arguments and options: None listed.
- Required complete-input fields: None listed.
- Effect: read; confirmation not required (scope: multiple).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli roles list --input args.json`
- Example complete input: `{}`

### roles get

Fetch one roles

- Required arguments and options: None listed.
- Required complete-input fields: `id` (integer).
- Effect: read; confirmation not required (scope: single).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli roles get --input args.json`
- Example complete input: `{"id":12345}`

### roles create

Create roles

- Required arguments and options: None listed.
- Required complete-input fields: `body` (array).
- Effect: write; --confirm required (scope: batch).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli roles create --input args.json --dry-run`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

### roles update

Update one roles

- Required arguments and options: None listed.
- Required complete-input fields: `body` (object); `id` (integer).
- Effect: write; --confirm required (scope: single).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli roles update --input args.json --dry-run`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

### roles delete

Delete roles

- Required arguments and options: None listed.
- Required complete-input fields: `id` (integer).
- Effect: write; --confirm required (scope: single).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli roles delete --input args.json --dry-run`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

## files

Manage files

### files list

list file metadata or upload sessions; --input supplies JSON arguments, not file content

- Required arguments and options: None listed.
- Required complete-input fields: None listed.
- Effect: read; confirmation not required (scope: multiple).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli files list --input args.json`
- Example complete input: `{}`

### files get

get file metadata or upload sessions; --input supplies JSON arguments, not file content

- Required arguments and options: None listed.
- Required complete-input fields: `uuid` (string).
- Effect: read; confirmation not required (scope: single).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli files get --input args.json`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

### files create-session

create-session file metadata or upload sessions; --input supplies JSON arguments, not file content

- Required arguments and options: None listed.
- Required complete-input fields: `source_path` (string).
- Effect: write; --confirm required (scope: single).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli files create-session --input args.json --dry-run`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

### files update

update file metadata or upload sessions; --input supplies JSON arguments, not file content

- Required arguments and options: None listed.
- Required complete-input fields: `uuid` (string); `body` (object).
- Effect: write; --confirm required (scope: single).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli files update --input args.json --dry-run`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

### files delete

delete file metadata or upload sessions; --input supplies JSON arguments, not file content

- Required arguments and options: None listed.
- Required complete-input fields: `body` (array).
- Effect: write; --confirm required (scope: batch).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli files delete --input args.json --dry-run`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

## entity-files

Manage entity-files

### entity-files list

list entity file attachments; --input supplies JSON arguments, not file content

- Required arguments and options: None listed.
- Required complete-input fields: `entity_type` (string); `entity_id` (integer).
- Effect: read; confirmation not required (scope: multiple).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli entity-files list --input args.json`
- Example complete input: `{"entity_id":12345,"entity_type":"leads"}`

### entity-files link

link entity file attachments; --input supplies JSON arguments, not file content

- Required arguments and options: None listed.
- Required complete-input fields: `entity_type` (string); `entity_id` (integer); `body` (array).
- Effect: write; --confirm required (scope: batch).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli entity-files link --input args.json --dry-run`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

### entity-files unlink

unlink entity file attachments; --input supplies JSON arguments, not file content

- Required arguments and options: None listed.
- Required complete-input fields: `entity_type` (string); `entity_id` (integer); `body` (array).
- Effect: write; --confirm required (scope: batch).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli entity-files unlink --input args.json --dry-run`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

## unsorted

Manage unsorted

### unsorted list

List unsorted

- Required arguments and options: None listed.
- Required complete-input fields: None listed.
- Effect: read; confirmation not required (scope: multiple).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli unsorted list --input args.json`
- Example complete input: `{}`

### unsorted summary

summary unsorted

- Required arguments and options: None listed.
- Required complete-input fields: None listed.
- Effect: read; confirmation not required (scope: single).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli unsorted summary --input args.json`
- Example complete input: `{}`

### unsorted submit

submit unsorted

- Required arguments and options: None listed.
- Required complete-input fields: `category` (string); `body` (array).
- Effect: write; --confirm required (scope: batch).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli unsorted submit --input args.json --dry-run`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

### unsorted submit-form

submit-form unsorted

- Required arguments and options: None listed.
- Required complete-input fields: `body` (array).
- Effect: write; --confirm required (scope: batch).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli unsorted submit-form --input args.json --dry-run`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

### unsorted accept

accept unsorted

- Required arguments and options: None listed.
- Required complete-input fields: `uid` (string).
- Effect: write; --confirm required (scope: single).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli unsorted accept --input args.json --dry-run`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

### unsorted decline

decline unsorted

- Required arguments and options: None listed.
- Required complete-input fields: `uid` (string).
- Effect: write; --confirm required (scope: single).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli unsorted decline --input args.json --dry-run`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

### unsorted link

link unsorted

- Required arguments and options: None listed.
- Required complete-input fields: `uid` (string).
- Effect: write; --confirm required (scope: single).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli unsorted link --input args.json --dry-run`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

## sources

Manage sources

### sources list

List sources

- Required arguments and options: None listed.
- Required complete-input fields: None listed.
- Effect: read; confirmation not required (scope: multiple).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli sources list --input args.json`
- Example complete input: `{}`

### sources get

Fetch one sources

- Required arguments and options: None listed.
- Required complete-input fields: `id` (integer).
- Effect: read; confirmation not required (scope: single).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli sources get --input args.json`
- Example complete input: `{"id":12345}`

### sources create

Create sources

- Required arguments and options: None listed.
- Required complete-input fields: `body` (array).
- Effect: write; --confirm required (scope: batch).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli sources create --input args.json --dry-run`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

### sources update

Update one sources

- Required arguments and options: None listed.
- Required complete-input fields: `body` (object); `id` (integer).
- Effect: write; --confirm required (scope: single).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli sources update --input args.json --dry-run`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

### sources update-batch

Update multiple sources

- Required arguments and options: None listed.
- Required complete-input fields: `body` (array).
- Effect: write; --confirm required (scope: batch).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli sources update-batch --input args.json --dry-run`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

### sources delete

Delete sources

- Required arguments and options: None listed.
- Required complete-input fields: `id` (integer).
- Effect: write; --confirm required (scope: single).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli sources delete --input args.json --dry-run`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

### sources delete-batch

delete-batch sources

- Required arguments and options: None listed.
- Required complete-input fields: `body` (array).
- Effect: write; --confirm required (scope: batch).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli sources delete-batch --input args.json --dry-run`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

### sources buttons-list

buttons-list sources

- Required arguments and options: None listed.
- Required complete-input fields: None listed.
- Effect: read; confirmation not required (scope: multiple).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli sources buttons-list --input args.json`
- Example complete input: `{}`

### sources buttons-get

buttons-get sources

- Required arguments and options: None listed.
- Required complete-input fields: `source_id` (integer).
- Effect: read; confirmation not required (scope: single).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli sources buttons-get --input args.json`
- Example complete input: `{"source_id":12345}`

### sources buttons-create

buttons-create sources

- Required arguments and options: None listed.
- Required complete-input fields: `body` (object).
- Effect: write; --confirm required (scope: single).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli sources buttons-create --input args.json --dry-run`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

### sources buttons-update

buttons-update sources

- Required arguments and options: None listed.
- Required complete-input fields: `source_id` (integer); `body` (object).
- Effect: write; --confirm required (scope: single).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli sources buttons-update --input args.json --dry-run`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.

### sources online-chat-update

online-chat-update sources

- Required arguments and options: None listed.
- Required complete-input fields: `source_id` (integer).
- Effect: write; --confirm required (scope: single).
- Complete input sources: `--input`, `--stdin`.
- Example: `amocli sources online-chat-update --input args.json --dry-run`
- A schema-valid synthetic input could not be constructed from the registered schema; required fields or account prerequisites need review.
