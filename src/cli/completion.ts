import { COMMAND_ALIASES } from './catalog.js';
import { DIRECTORY_ROUTES } from './directories.js';
import { TASK_ROUTES } from './tasks.js';
import { PEOPLE_RESOURCES } from './people.js';
import type { Registry } from '../registry/types.js';
import { PUBLIC_COMMANDS, RESOURCE_ROUTES } from './routes.js';
import { publicLeafHelp } from './public-help.js';
import { GENERIC_RESOURCE_ROUTES } from './generic-routes.js';

export type CompletionShell = 'bash' | 'zsh' | 'fish';
export const COMPLETION_SHELLS = ['bash', 'zsh', 'fish'] as const;

// Only publicly accepted commands and flags belong here; aliases come from the catalog.
export function generateCompletion(shell: CompletionShell, registry: Registry): string {
  const aliases = COMMAND_ALIASES.map(([name]) => name).join(' ');
  const routeFlags = (group: string, action: string) => {
    const descriptor = PUBLIC_COMMANDS.find((item) => item.name === group)?.children?.find(
      (item) => item.name === action,
    );
    return descriptor
      ? publicLeafHelp([group, action], descriptor, registry)
          .options.map((option) => option.name)
          .join(' ')
      : '--help';
  };
  const leadActions = Object.keys(RESOURCE_ROUTES['leads']!).join(' ');
  const peopleActions = Object.keys(RESOURCE_ROUTES['contacts']!).join(' ');
  const commands = PUBLIC_COMMANDS.map(({ name }) => name).join(' ');
  const root = `${commands} --help --version --status`;
  const ops = '--query --family --dispatchable --page --help';
  const operations = 'list search describe schema --help';
  const flags =
    '--input --stdin --dry-run --confirm --human --json --table --plain --fields --no-color --help';
  const call = `${aliases} ${flags}`;
  const get = routeFlags('leads', 'get');
  const listFlags = (name: string, shortcuts: boolean) => {
    void shortcuts;
    const group = name.split('.')[0]!;
    return routeFlags(group, 'list');
  };
  const list = listFlags('leads.list', true);
  const write = routeFlags('leads', 'create');
  const update = routeFlags('leads', 'update');
  const batch = routeFlags('leads', 'update-batch');
  const taskList = routeFlags('tasks', 'list');
  const taskGet = routeFlags('tasks', 'get');
  const taskUpdate = routeFlags('tasks', 'update');
  const move = routeFlags('leads', 'move');
  const assign = routeFlags('leads', 'assign');
  const describe = `${aliases} --help`;
  const fishPeople = PEOPLE_RESOURCES.map(
    (
      group,
    ) => `complete -c amocli -n '__fish_seen_subcommand_from ${group}; and not __fish_seen_subcommand_from ${peopleActions}' -a '${peopleActions} --help'
 complete -c amocli -n '__fish_seen_subcommand_from ${group}; and __fish_seen_subcommand_from get' -a '${routeFlags(group, 'get')}'
complete -c amocli -n '__fish_seen_subcommand_from ${group}; and __fish_seen_subcommand_from list search' -a '${listFlags(`${group}.list`, false)}'
 complete -c amocli -n '__fish_seen_subcommand_from ${group}; and __fish_seen_subcommand_from create' -a '${routeFlags(group, 'create')}'
 complete -c amocli -n '__fish_seen_subcommand_from ${group}; and __fish_seen_subcommand_from update' -a '${routeFlags(group, 'update')}'
 complete -c amocli -n '__fish_seen_subcommand_from ${group}; and __fish_seen_subcommand_from update-batch' -a '${routeFlags(group, 'update-batch')}'`,
  ).join('\n');
  const directoryRoutes = Object.entries(GENERIC_RESOURCE_ROUTES).reduce<
    Record<string, Readonly<Record<string, string>>>
  >(
    (groups, [group, actions]) => {
      groups[group] = { ...groups[group], ...actions };
      return groups;
    },
    { ...DIRECTORY_ROUTES },
  );
  const fishDirectories = Object.entries(directoryRoutes)
    .map(
      ([group, actions]) =>
        `complete -c amocli -n '__fish_seen_subcommand_from ${group}; and not __fish_seen_subcommand_from ${Object.keys(actions).join(' ')}' -a '${Object.keys(actions).join(' ')} --help'\n${Object.entries(
          actions,
        )
          .map(
            ([action]) =>
              `complete -c amocli -n '__fish_seen_subcommand_from ${group}; and __fish_seen_subcommand_from ${action}' -a '${routeFlags(group, action)}'`,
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
complete -c amocli -n '__fish_seen_subcommand_from leads; and __fish_seen_subcommand_from show contacts tasks notes timeline' -a '${routeFlags('leads', 'show')}'
complete -c amocli -n '__fish_seen_subcommand_from leads; and __fish_seen_subcommand_from move' -a '${move}'
complete -c amocli -n '__fish_seen_subcommand_from leads; and __fish_seen_subcommand_from assign' -a '${assign}'
complete -c amocli -n '__fish_seen_subcommand_from leads; and __fish_seen_subcommand_from get' -a '${get}'
complete -c amocli -n '__fish_seen_subcommand_from leads; and __fish_seen_subcommand_from list search' -a '${list}'
complete -c amocli -n '__fish_seen_subcommand_from leads; and __fish_seen_subcommand_from create create-complex' -a '${write}'
complete -c amocli -n '__fish_seen_subcommand_from leads; and __fish_seen_subcommand_from update' -a '${update}'
complete -c amocli -n '__fish_seen_subcommand_from leads; and __fish_seen_subcommand_from update-batch' -a '${batch}'
complete -c amocli -n '__fish_seen_subcommand_from notes; and not __fish_seen_subcommand_from add' -a 'add --help'
complete -c amocli -n '__fish_seen_subcommand_from notes; and __fish_seen_subcommand_from add' -a '${routeFlags('notes', 'add')}'
${fishDirectories}
complete -c amocli -n '__fish_seen_subcommand_from tasks; and not __fish_seen_subcommand_from ${Object.keys(TASK_ROUTES).join(' ')}' -a '${Object.keys(TASK_ROUTES).join(' ')} --help'
complete -c amocli -n '__fish_seen_subcommand_from tasks; and __fish_seen_subcommand_from list' -a '${taskList}'
complete -c amocli -n '__fish_seen_subcommand_from tasks; and __fish_seen_subcommand_from get' -a '${taskGet}'
complete -c amocli -n '__fish_seen_subcommand_from tasks; and __fish_seen_subcommand_from create update-batch' -a '${routeFlags('tasks', 'create')}'
 complete -c amocli -n '__fish_seen_subcommand_from tasks; and __fish_seen_subcommand_from update' -a '${taskUpdate}'
complete -c amocli -n '__fish_seen_subcommand_from tasks; and __fish_seen_subcommand_from complete' -a '${routeFlags('tasks', 'complete')}'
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
  const directoryCases = Object.entries(directoryRoutes)
    .map(
      ([group, actions]) =>
        `    ${group})\n      case "$sub" in\n        '') candidates='${Object.keys(actions).join(' ')} --help' ;;\n${Object.entries(
          actions,
        )
          .map(([action]) => `        ${action}) candidates='${routeFlags(group, action)}' ;;`)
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
        show|contacts|tasks|notes|timeline) candidates='${routeFlags('leads', 'show')}' ;;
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
        add) candidates='${routeFlags('notes', 'add')}' ;;
        *) candidates='--help' ;;
      esac ;;
${directoryCases}
    tasks)
      case "$sub" in
        '') candidates='${Object.keys(TASK_ROUTES).join(' ')} --help' ;;
        list) candidates='${taskList}' ;;
        get) candidates='${taskGet}' ;;
        create|update-batch) candidates='${routeFlags('tasks', 'create')}' ;;
        update) candidates='${taskUpdate}' ;;
        complete) candidates='${routeFlags('tasks', 'complete')}' ;;
        *) candidates='--help' ;;
      esac ;;
    call) case "$sub" in leads.list) candidates='${list}' ;; leads.get) candidates='${get}' ;; tasks.list) candidates='${taskList}' ;; tasks.get) candidates='${taskGet}' ;; tasks.update) candidates='${taskUpdate}' ;; tasks.create|tasks.update-batch) candidates='${batch}' ;; *) candidates='${call}' ;; esac ;;
${PEOPLE_RESOURCES.map(
  (group) => `    ${group})
      case "$sub" in
        '') candidates='${peopleActions} --help' ;;
        get) candidates='${routeFlags(group, 'get')}' ;;
        list|search) candidates='${listFlags(`${group}.list`, false)}' ;;
        create) candidates='${routeFlags(group, 'create')}' ;;
        update) candidates='${routeFlags(group, 'update')}' ;;
        update-batch) candidates='${routeFlags(group, 'update-batch')}' ;;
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
