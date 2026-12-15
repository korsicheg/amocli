import { execFileSync } from 'node:child_process';

const duplicateCheckingLoader = `
require 'json'
require 'psych'

def key_identity(node)
  node.is_a?(Psych::Nodes::Scalar) ? [node.tag, node.value] : node.to_yaml
end

def walk(node)
  case node
  when Psych::Nodes::Mapping
    keys = {}
    node.children.each_slice(2) do |key, value|
      identity = key_identity(key)
      raise "duplicate YAML mapping key #{identity.inspect}" if keys.key?(identity)
      keys[identity] = true
      walk(key)
      walk(value)
    end
  when Psych::Nodes::Sequence, Psych::Nodes::Document, Psych::Nodes::Stream
    node.children.each { |child| walk(child) }
  end
end

yaml = File.binread(ARGV.fetch(0))
stream = Psych.parse_stream(yaml)
walk(stream)
value = Psych.safe_load(yaml, aliases: false)
STDOUT.write(JSON.generate(value))
`;

export function yamlToJson(path: string): Uint8Array {
  return execFileSync('ruby', ['-e', duplicateCheckingLoader, path], {
    maxBuffer: 20 * 1024 * 1024,
  });
}
