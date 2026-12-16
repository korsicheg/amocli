# Shell completion

Completion is generated offline from the public command catalog. Load it in the current shell:

- Bash: `source <(amocli completion bash)`
- Zsh: `autoload -Uz compinit && compinit; source <(amocli completion zsh)`
- Fish: `amocli completion fish | source`

Place the corresponding command in your shell startup file to enable it in future sessions.
Completion includes resource commands and their options; it does not inspect credentials or account data.
Use `amocli status` and `amocli version` to inspect the local runtime and version offline.
