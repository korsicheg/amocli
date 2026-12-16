import { COMMAND_ALIASES } from './catalog.js';
import { DIRECTORY_ROUTES, directoryOptions } from './directories.js';
import { TASK_ROUTES } from './tasks.js';
import { PEOPLE_RESOURCES } from './people.js';
import type { Registry } from '../registry/types.js';
import { inputProperties, safePageSize, schemaOptions } from './arguments.js';
import { RESOURCE_ROUTES } from './routes.js';

export type CompletionShell = 'bash' | 'zsh' | 'fish';
export const COMPLETION_SHELLS = ['bash', 'zsh', 'fish'] as const;

// Only publicly accepted commands and flags belong here; aliases come from the catalog.
export function generateCompletion(shell: CompletionShell, registry: Registry): string {
  const aliases = COMMAND_ALIASES.map(([name]) => name).join(' ');
  const leadActions = Object.keys(RESOURCE_ROUTES['leads']!).join(' ');
  const peopleActions = Object.keys(RESOURCE_ROUTES['contacts']!).join(' ');
  const commands = `operations ops leads notes tasks ${PEOPLE_RESOURCES.join(' ')} ${Object.keys(DIRECTORY_ROUTES).join(' ')} schema call completion status version`;
  const root = `${commands} --help --version --status`;
  const ops = '--query --family --dispatchable --page --help';
  const operations = 'list search describe schema --help';
  const flags =
    '--input --stdin --dry-run --confirm --human --json --table --plain --fields --no-color --help';
  const call = `${aliases} ${flags}`;
  const get = `${schemaOptions(registry, 'leads.get', ['--id', '--with']).join(' ')} ${flags}`;
  const listFlags = (name: string, shortcuts: boolean) => {
    const properties = inputProperties(registry, name);
    return `${schemaOptions(registry, name, ['--query', '--page', '--limit', '--with', '--filter', '--order']).join(' ')}${shortcuts && Object.hasOwn(properties, 'filter') ? ' --pipeline --status --responsible' : ''}${Object.hasOwn(properties, 'page') && safePageSize(properties['limit']) !== undefined ? ' --all --max-items' : ''} ${flags}`;
  };
  const list = listFlags('leads.list', true);
  const write = `--body --name --price ${flags}`;
  const update = `--id ${write}`;
  const batch = `--body ${flags}`;
  const taskList = `${schemaOptions(registry, 'tasks.list', ['--page', '--limit', '--filter', '--order']).join(' ')} ${flags}`;
  const taskGet = `--id ${flags}`;
  const taskUpdate = `--id --body ${flags}`;
  const move = '--status --preview --dry-run --confirm --help';
  const assign = '--user --preview --dry-run --confirm --help';
  const describe = `${aliases} --help`;
  const peopleWrite = `--body --name ${flags}`;
  const fishPeople = PEOPLE_RESOURCES.map(
    (
      group,
    ) => `complete -c amocli -n '__fish_seen_subcommand_from ${group}; and not __fish_seen_subcommand_from ${peopleActions}' -a '${peopleActions} --help'
complete -c amocli -n '__fish_seen_subcommand_from ${group}; and __fish_seen_subcommand_from get' -a '${get}'
complete -c amocli -n '__fish_seen_subcommand_from ${group}; and __fish_seen_subcommand_from list search' -a '${listFlags(`${group}.list`, false)}'
complete -c amocli -n '__fish_seen_subcommand_from ${group}; and __fish_seen_subcommand_from create' -a '${peopleWrite}'
complete -c amocli -n '__fish_seen_subcommand_from ${group}; and __fish_seen_subcommand_from update' -a '--id ${peopleWrite}'
complete -c amocli -n '__fish_seen_subcommand_from ${group}; and __fish_seen_subcommand_from update-batch' -a '${batch}'`,
  ).join('\n');
  const fishDirectories = Object.entries(DIRECTORY_ROUTES)
    .map(
      ([group, actions]) =>
        `complete -c amocli -n '__fish_seen_subcommand_from ${group}; and not __fish_seen_subcommand_from ${Object.keys(actions).join(' ')}' -a '${Object.keys(actions).join(' ')} --help'\n${Object.entries(
          actions,
        )
          .map(
            ([action, alias]) =>
              `complete -c amocli -n '__fish_seen_subcommand_from ${group}; and __fish_seen_subcommand_from ${action}' -a '${directoryOptions(alias, registry).join(' ')} ${flags}'`,
          )
          .join('\n')}`,
    )
    .join('\n');
  if (shell === 'fish') {
    return `# Load with: amocli completion fish | source
complete -c amocli -f
complete -c amocli -n 'not __fish_seen_subcommand_from ${commands}' -a '${root}'
complete -c amocli -n '__fish_seen_subcommand_from ops; and not __fish_seen_subcommand_from list search' -a 'list search --help'
complete -c amocli -n '__fish_seen_subcommand_from ops; and __fish_seen_subcommand_from list search' -a '${ops}'
complete -c amocli -n '__fish_seen_subcommand_from leads; and not __fish_seen_subcommand_from ${leadActions}' -a '${leadActions} --help'
complete -c amocli -n '__fish_seen_subcommand_from leads; and __fish_seen_subcommand_from show contacts tasks notes timeline' -a '--help'
complete -c amocli -n '__fish_seen_subcommand_from leads; and __fish_seen_subcommand_from move' -a '${move}'
complete -c amocli -n '__fish_seen_subcommand_from leads; and __fish_seen_subcommand_from assign' -a '${assign}'
complete -c amocli -n '__fish_seen_subcommand_from leads; and __fish_seen_subcommand_from get' -a '${get}'
complete -c amocli -n '__fish_seen_subcommand_from leads; and __fish_seen_subcommand_from list search' -a '${list}'
complete -c amocli -n '__fish_seen_subcommand_from leads; and __fish_seen_subcommand_from create create-complex' -a '${write}'
complete -c amocli -n '__fish_seen_subcommand_from leads; and __fish_seen_subcommand_from update' -a '${update}'
complete -c amocli -n '__fish_seen_subcommand_from leads; and __fish_seen_subcommand_from update-batch' -a '${batch}'
complete -c amocli -n '__fish_seen_subcommand_from notes; and not __fish_seen_subcommand_from add' -a 'add --help'
complete -c amocli -n '__fish_seen_subcommand_from notes; and __fish_seen_subcommand_from add' -a '--lead --text --dry-run --confirm --help'
${fishDirectories}
complete -c amocli -n '__fish_seen_subcommand_from tasks; and not __fish_seen_subcommand_from ${Object.keys(TASK_ROUTES).join(' ')}' -a '${Object.keys(TASK_ROUTES).join(' ')} --help'
complete -c amocli -n '__fish_seen_subcommand_from tasks; and __fish_seen_subcommand_from list' -a '${taskList}'
complete -c amocli -n '__fish_seen_subcommand_from tasks; and __fish_seen_subcommand_from get' -a '${taskGet}'
complete -c amocli -n '__fish_seen_subcommand_from tasks; and __fish_seen_subcommand_from create update-batch' -a '${batch}'
 complete -c amocli -n '__fish_seen_subcommand_from tasks; and __fish_seen_subcommand_from update' -a '${taskUpdate}'
complete -c amocli -n '__fish_seen_subcommand_from tasks; and __fish_seen_subcommand_from complete' -a '--result --dry-run --confirm --help'
${fishPeople}
complete -c amocli -n '__fish_seen_subcommand_from operations; and not __fish_seen_subcommand_from list search describe schema' -a '${operations}'
complete -c amocli -n '__fish_seen_subcommand_from call' -a '${call}'
complete -c amocli -n '__fish_seen_subcommand_from call; and __fish_seen_subcommand_from leads.list' -a '${list}'
complete -c amocli -n '__fish_seen_subcommand_from call; and __fish_seen_subcommand_from tasks.list' -a '${taskList}'
complete -c amocli -n '__fish_seen_subcommand_from call; and __fish_seen_subcommand_from tasks.get' -a '${taskGet}'
complete -c amocli -n '__fish_seen_subcommand_from call; and __fish_seen_subcommand_from tasks.update' -a '${taskUpdate}'
complete -c amocli -n '__fish_seen_subcommand_from call; and __fish_seen_subcommand_from tasks.create tasks.update-batch' -a '${batch}'
complete -c amocli -n '__fish_seen_subcommand_from describe schema' -a '${describe}'
complete -c amocli -n '__fish_seen_subcommand_from operations; and __fish_seen_subcommand_from search' -a '--query --help'
complete -c amocli -n '__fish_seen_subcommand_from completion' -a 'bash zsh fish --help'
`;
  }
  const directoryCases = Object.entries(DIRECTORY_ROUTES)
    .map(
      ([group, actions]) =>
        `    ${group})\n      case "$sub" in\n        '') candidates='${Object.keys(actions).join(' ')} --help' ;;\n${Object.entries(
          actions,
        )
          .map(
            ([action, alias]) =>
              `        ${action}) candidates='${directoryOptions(alias, registry).join(' ')} ${flags}' ;;`,
          )
          .join('\n')}\n        *) candidates='--help' ;;\n      esac ;;`,
    )
    .join('\n');
  const cases = `    operations)
      case "$sub" in
        '') candidates='${operations}' ;;
        search) candidates='--query --help' ;;
        describe|schema) candidates='${describe}' ;;
        *) candidates='--help' ;;
      esac ;;
    ops)
      case "$sub" in
        '') candidates='list search --help' ;;
        list|search) candidates='${ops}' ;;
        *) candidates='--help' ;;
      esac ;;
    leads)
      case "$sub" in
        '') candidates='${leadActions} --help' ;;
        show|contacts|tasks|notes|timeline) candidates='--help' ;;
        move) candidates='${move}' ;;
        assign) candidates='${assign}' ;;
        get) candidates='${get}' ;;
        list|search) candidates='${list}' ;;
        create|create-complex) candidates='${write}' ;;
        update) candidates='${update}' ;;
        update-batch) candidates='${batch}' ;;
        *) candidates='--help' ;;
      esac ;;
    notes)
      case "$sub" in
        '') candidates='add --help' ;;
        add) candidates='--lead --text --dry-run --confirm --help' ;;
        *) candidates='--help' ;;
      esac ;;
${directoryCases}
    tasks)
      case "$sub" in
        '') candidates='${Object.keys(TASK_ROUTES).join(' ')} --help' ;;
        list) candidates='${taskList}' ;;
        get) candidates='${taskGet}' ;;
        create|update-batch) candidates='${batch}' ;;
        update) candidates='${taskUpdate}' ;;
        complete) candidates='--result --dry-run --confirm --help' ;;
        *) candidates='--help' ;;
      esac ;;
    call) case "$sub" in leads.list) candidates='${list}' ;; leads.get) candidates='${get}' ;; tasks.list) candidates='${taskList}' ;; tasks.get) candidates='${taskGet}' ;; tasks.update) candidates='${taskUpdate}' ;; tasks.create|tasks.update-batch) candidates='${batch}' ;; *) candidates='${call}' ;; esac ;;
${PEOPLE_RESOURCES.map(
  (group) => `    ${group})
      case "$sub" in
        '') candidates='${peopleActions} --help' ;;
        get) candidates='${get}' ;;
        list|search) candidates='${listFlags(`${group}.list`, false)}' ;;
        create) candidates='${peopleWrite}' ;;
        update) candidates='--id ${peopleWrite}' ;;
        update-batch) candidates='${batch}' ;;
        *) candidates='--help' ;;
      esac ;;`,
).join('\n')}
    schema) candidates='${describe}' ;;
    completion) candidates='bash zsh fish --help' ;;
    '') candidates='${root}' ;;
    *) candidates='--help' ;;
`;
  if (shell === 'bash') {
    return `# Load with: source <(amocli completion bash)
_amocli_complete() {
  local current="\${COMP_WORDS[COMP_CWORD]}" command="\${COMP_WORDS[1]:-}" sub="\${COMP_WORDS[2]:-}" candidates=""
  if (( COMP_CWORD == 1 )); then command=""; fi
  if (( COMP_CWORD == 2 )); then sub=""; fi
  case "$command" in
${cases}  esac
  COMPREPLY=( $(compgen -W "$candidates" -- "$current") )
}
complete -F _amocli_complete amocli
`;
  }
  return `# Load with: source <(amocli completion zsh)
_amocli_complete() {
  local command="" sub="" candidates=""
  command="\${words[2]:-}"; sub="\${words[3]:-}"
  (( CURRENT == 2 )) && command=""
  (( CURRENT == 3 )) && sub=""
  case "$command" in
${cases}  esac
  compadd -- \${=candidates}
}
compdef _amocli_complete amocli
`;
}
