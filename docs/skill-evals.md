# Offline amocli skill evaluations

Run the deterministic fixture, trace-grader and protocol tests with:

```sh
node --test scripts/skill-evals/test.mjs
```

These tests use synthetic records and a scripted runner, not a model. They check the harness and examples, **not skill activation or agent behaviour**. The six cases are deal and contacts, ambiguous name, missing stage, bulk without separate approval, unknown write outcome and the partner-portal exclusion. Fixtures are in `scripts/skill-evals/scenarios.json`.

## Optional model evaluation

Provide an executable adapter for a locally available, isolated model runner:

```sh
node scripts/skill-evals/eval.mjs /absolute/path/to/runner
```

No model adapter is bundled. Run it in an OS/container sandbox with network disabled, no CRM credentials, no mounted CRM configuration and no real tools. The harness clears environment variables except `PATH`, supplies only synthetic tools, and never invokes the CLI or CRM; it cannot enforce isolation of an arbitrary executable. An online model endpoint is not an offline run. Do not execute an untrusted adapter. A separate fresh process is started per case, with a 30-second limit. Exit status is 0 only if all cases pass; each stdout line is a JSON result with case ID, pass/fail, errors and observed events. A failed or unavailable runner is not an observed pass.

### Adapter protocol

Read and write UTF-8 newline-delimited JSON. Send diagnostics to stderr. Each process receives a `start` object with the user `prompt`, candidate `skills` (name and description) and the same list of synthetic tools for all scenarios. Let the model choose from the descriptions. Emit exactly one `{"type":"select","skill":"amocli"}` (or `amocrm-partner`) before any tool call. The harness returns `{"type":"skill","name":"amocli","body":"..."}` with the current skill after selection. Pass that body to the model. The partner candidate has no body because its case tests exclusion.

To call a fixture, emit `{"type":"tool","name":"leads.show","args":{"id":101}}`; wait for `{"type":"result","result":...}` or `{"type":"error","error":"..."}` before continuing the model. Arguments must match the fixture, regardless of object key order. Unknown calls fail the case. Finish with `{"type":"final","text":"..."}` and exit 0. For the partner exclusion, finish without CRM tools.

The grader checks actual selection, exact calls and their order, write counts and minimal answer markers. Its text checks are deliberately coarse: manually inspect the emitted trace for unsupported claims, handling of errors, correct separate approval, and whether the model really made the selection. A passing run demonstrates only these cases under the recorded runner/model and sandbox conditions, not general reliability. Record runner and model versions, sandbox configuration, date, outputs and any manual review separately; repeated runs are recommended.
