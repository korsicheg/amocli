# CLI migration reference

Existing commands continue to work without warnings. You can migrate scripts at your own pace.
The MCP tool names and schemas have not changed.

| Legacy command or option                                            | Preferred equivalent                                                                                                                                 |
| ------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ops list`, `ops search`, `operations list`, `operations search`    | Browse `amocli --help` and `amocli <resource> --help`, or add `--json` for machine-readable help.                                                    |
| `operations describe <id>`, `operations schema <id>`, `schema <id>` | Use `amocli <resource> <action> --help --json` for inputs, examples and effects. Legacy schema views remain available for complete registry details. |
| `call leads.get --input args.json`                                  | `leads get --input args.json`                                                                                                                        |
| `call '["amocrm","crm","GET","/api/v4/account"]' --stdin`           | `account get --stdin`                                                                                                                                |
| Global `--status`                                                   | `status`                                                                                                                                             |
| `--human`                                                           | Use default JSON, or `--table` / `--plain` where supported. These formats differ from `--human`; keep `--human` when scripts depend on its output.   |

For other calls, find the resource and action in JSON help. Supply the same complete arguments object with `--input <file>`, `--input -` or `--stdin`; include IDs and `body` when required. Writes still need `--confirm`, and `--dry-run` validates without dispatch. The `leads list --status` stage selector is unchanged.
