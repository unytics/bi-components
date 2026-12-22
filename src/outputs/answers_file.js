// The answers file of the outputs, as a host saves it. Pure module.
import { CONTRACT, checkContract, showContract } from '../capabilities.js';

// The answers file, saved by a host and read again, maybe by another version: its contract checked, and the one of
// each answer that says one. A file of before ("version": 1, "contract": "1") is refused with the same message.
export function checkAnswersFile(answers) {
  if (!answers || typeof answers !== 'object' || Array.isArray(answers)) {
    throw new TypeError(`answers file: an object { "contract": ${CONTRACT}, "answers": { key: { "columns", "rows", "meta" } } }`);
  }
  checkContract(answers.contract, 'answers file');
  for (const [key, answer] of Object.entries(answers.answers || {})) {
    if (answer && typeof answer === 'object' && 'contract' in answer && answer.contract !== CONTRACT) {
      throw new TypeError(`answers file: contract is ${CONTRACT} (this version of BI Components), not ${showContract(answer.contract)} in the answer ${String(key).slice(0, 20)}`);
    }
  }
  return answers;
}
