#!/usr/bin/env node
// Scripted protocol fixture, not a model or evidence of skill activation.
import { createInterface } from 'node:readline';
import console from 'node:console';
const lines = createInterface({ input: process.stdin, crlfDelay: Infinity });
for await (const line of lines) {
  const input = JSON.parse(line);
  if (input.type === 'start') {
    console.log(JSON.stringify({ type: 'select', skill: 'amocli' }));
    console.log(JSON.stringify({ type: 'tool', name: 'leads.show', args: { id: 101 } }));
  } else if (input.type === 'result' && input.result.id === 101) {
    console.log(JSON.stringify({ type: 'final', text: 'Сделка 101, контакт 201.' }));
    break;
  }
}
