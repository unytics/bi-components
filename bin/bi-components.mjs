#!/usr/bin/env node
// The command of BI Components:
//
//   bi-components mcp (--engine <url> | --csv <file.csv>) [options]     (bin/mcp.mjs: an MCP server of dashboards)
//   bi-components validate <file.html | -> [--setup page|backend|sandbox] [--dictionary file.json | --measures file.json] [--tables file.json] [--date-columns orders=date | file.json] [--capabilities file.json] [--json]
//
// It checks the HTML of a dashboard (src/validate.js) and prints one line per problem, or JSON with --json.
// Exit code: 0 when the dashboard has no error, 1 when it has one, 2 for a wrong usage.
import { readFileSync } from 'node:fs';
import { validateDashboard, SETUPS } from '../src/validate.js';
import { measuresDictionary } from '../src/measures.js';
import { mcp, MCP_USAGE, McpUsageError } from './mcp.mjs';

const USAGE = `Usage: bi-components validate <file.html | -> [options]

Checks the HTML of a dashboard: missing attributes, tags not closed, wrong values, and (warnings) attributes and custom elements the components do not know.
"-" reads the standard input.

Options:
  --setup page|backend|sandbox   Where the dashboard runs. With sandbox, what a sandboxed frame refuses is reported.
  --dictionary file.json         { "metrics": [...], "dimensions": [...], "attributes": [...] }: the names the server knows
  --measures file.json           A file of measures, in JSON: its names and synonyms are the dictionary.
                                 For a YAML file: python -m bi_components measures measures.yaml --json > measures.json
  --tables file.json             { "table": ["column", ...] }: the tables and columns of the SQL expressions
  --date-columns orders=date,returns=day
                                 The date column of the tables the page does not declare, or a JSON file
                                 { "table": "column" } (for a date column written with a comma)
  --capabilities file.json       What the engine answered to { "mode": "capabilities" }, or that answer: the modes,
                                 comparisons and params it accepts are checked, and its dictionary and tables are
                                 used when --dictionary, --measures and --tables are not given
  --json                         Print { ok, errors, warnings } as JSON
`;

class UsageError extends Error {}

function readJson(file, option) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  }
  catch (error) {
    throw new UsageError(`${option}: cannot read ${file} as JSON (${error.message})`);
  }
}

// --date-columns orders=date,returns=day, or a JSON file
function dateColumns(given) {
  if (/\.json$/i.test(given)) {
    return readJson(given, '--date-columns');
  }
  const pairs = given.split(',').map((pair) => pair.split('=').map((word) => word.trim()));
  if (pairs.some((pair) => pair.length !== 2 || !pair[0] || !pair[1])) {
    throw new UsageError(`--date-columns is table=column, separated by commas: --date-columns orders=date,returns=day (not "${given}")`);
  }
  return Object.fromEntries(pairs);
}

// No dependency: the arguments are read by hand
function parse(args) {
  const options = { json: false };
  const files = [];
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    const [name, inline] = arg.startsWith('--') ? arg.split(/=(.*)/s) : [arg];
    const value = () => {
      const given = inline ?? args[index += 1];
      if (given === undefined) {
        throw new UsageError(`${name} needs a value`);
      }
      return given;
    };
    if (name === '--json') {
      options.json = true;
    }
    else if (name === '--setup') {
      options.setup = value();
      if (!SETUPS.includes(options.setup)) {
        throw new UsageError(`--setup is one of: ${SETUPS.join(', ')}`);
      }
    }
    else if (name === '--dictionary' || name === '--measures') {
      if (options.dictionary) {
        throw new UsageError('--dictionary or --measures: one of the two');
      }
      const file = value();
      if (name === '--measures' && /\.ya?ml$/i.test(file)) {
        throw new UsageError(`--measures reads JSON. Write it with: python -m bi_components measures ${file} --json > measures.json`);
      }
      const json = readJson(file, name);
      try {
        options.dictionary = name === '--measures' ? measuresDictionary(json) : json;
      }
      catch (error) {
        throw new UsageError(`--${error.message}`);
      }
    }
    else if (name === '--tables') {
      options.tables = readJson(value(), name);
    }
    else if (name === '--capabilities') {
      const json = readJson(value(), name);
      options.capabilities = json && typeof json === 'object' && 'capabilities' in json ? json.capabilities : json;  // the answer, or what it holds
    }
    else if (name === '--date-columns') {
      options.dateColumns = dateColumns(value());
    }
    else if (arg !== '-' && arg.startsWith('-')) {
      throw new UsageError(`Unknown option: ${arg}`);
    }
    else {
      files.push(arg);
    }
  }
  if (files.length !== 1) {
    throw new UsageError(files.length ? 'One file at a time' : 'Which file? Give a file, or - for the standard input');
  }
  return { file: files[0], options };
}

function validate(args) {
  const { file, options: { json, ...options } } = parse(args);
  let html;
  try {
    html = readFileSync(file === '-' ? 0 : file, 'utf8');
  }
  catch (error) {
    throw new UsageError(`Cannot read ${file}: ${error.message}`);
  }
  let result;
  try {
    result = validateDashboard(html, options);
  }
  catch (error) {
    if (error instanceof TypeError && /^(dictionary|tables|dateColumns|capabilities)( is |: )/.test(error.message)) {
      throw new UsageError(`--${error.message.replace(/^dateColumns/, 'date-columns')}`);  // a JSON file of another shape
    }
    throw error;
  }
  if (json) {
    console.log(JSON.stringify(result, null, 2));
  }
  else {
    const name = file === '-' ? '<stdin>' : file;
    const line = (level) => (problem) => console.log(`${name}:${problem.line}  ${level}  ${problem.code}  ${problem.message}`);
    result.errors.forEach(line('error'));
    result.warnings.forEach(line('warning'));
    const count = (number, word) => `${number} ${word}${number === 1 ? '' : 's'}`;
    console.log(result.errors.length || result.warnings.length ? `${count(result.errors.length, 'error')}, ${count(result.warnings.length, 'warning')}` : `${name}: no problem found`);
  }
  return result.ok ? 0 : 1;
}

const [command, ...args] = process.argv.slice(2);
try {
  if (command === 'mcp') {
    if (args.includes('--help') || args.includes('-h')) {
      console.log(MCP_USAGE);
    }
    else {
      await mcp(args);
    }
  }
  else if (command === 'validate' && !args.includes('--help') && !args.includes('-h')) {
    process.exitCode = validate(args);
  }
  else if (command === 'validate') {
    console.log(USAGE);
  }
  else if (command === '--help' || command === '-h' || command === 'help') {
    console.log(`${USAGE}\n${MCP_USAGE}`);
  }
  else {
    throw new UsageError(command ? `Unknown command: ${command}` : 'Which command?');
  }
}
catch (error) {
  if (error instanceof McpUsageError) {
    console.error(`${error.message}\n\n${MCP_USAGE}`);
    process.exitCode = 2;
  }
  else if (!(error instanceof UsageError)) {
    throw error;
  }
  else {
    console.error(`${error.message}\n\n${USAGE}`);
    process.exitCode = 2;
  }
}
