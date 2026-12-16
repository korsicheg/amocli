# Shell completion

Completion is generated offline from the public command catalog. Load it in the current shell:

- Bash: `source <(amocli completion bash)`
- Zsh: `autoload -Uz compinit && compinit; source <(amocli completion zsh)`
- Fish: `amocli completion fish | source`

Place the corresponding command in your shell startup file to enable it in future sessions.
Completion includes operation aliases and options relevant to the command; it does not inspect
credentials or account data. `amocli status` and `amocli version` are offline aliases for
`--status` and `--version`.
