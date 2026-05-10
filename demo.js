/**
 * demo.js — Compiler Phase Demonstration
 * Run: node demo.js
 *
 * Shows Phase 1 (Lexer), Phase 2 (Parser/AST), Phase 3 (Query Engine)
 * for each sample query — so you can present it clearly.
 */

const { tokenize }     = require('./src/lexer/logLexer');
const { parse }        = require('./src/parser');
const { executeQuery } = require('./src/queryEngine');
const fs               = require('fs');

// ─── Colors for terminal ──────────────────────────────────────────────────────
const C = {
  reset:  '\x1b[0m',
  bold:   '\x1b[1m',
  dim:    '\x1b[2m',
  red:    '\x1b[31m',
  green:  '\x1b[32m',
  yellow: '\x1b[33m',
  blue:   '\x1b[34m',
  magenta:'\x1b[35m',
  cyan:   '\x1b[36m',
  white:  '\x1b[37m',
  bgBlue: '\x1b[44m',
  bgGreen:'\x1b[42m',
  bgRed:  '\x1b[41m',
};

const bold   = s => `${C.bold}${s}${C.reset}`;
const cyan   = s => `${C.cyan}${s}${C.reset}`;
const green  = s => `${C.green}${s}${C.reset}`;
const yellow = s => `${C.yellow}${s}${C.reset}`;
const red    = s => `${C.red}${s}${C.reset}`;
const blue   = s => `${C.blue}${s}${C.reset}`;
const magenta= s => `${C.magenta}${s}${C.reset}`;
const dim    = s => `${C.dim}${s}${C.reset}`;

// ─── Helpers ──────────────────────────────────────────────────────────────────

function separator(char = '─', len = 64) {
  return dim(char.repeat(len));
}

function header(title, color = C.bgBlue) {
  const pad = ' '.repeat(Math.max(0, Math.floor((62 - title.length) / 2)));
  console.log(`\n${color}${C.bold}${' '.repeat(2)}${pad}${title}${pad}${' '.repeat(2)}${C.reset}`);
}

function sleep(ms) {
  return new Promise(r => setTimeout(r, ms));
}

// ─── Phase 1: Show lexer token table ─────────────────────────────────────────

function showLexerOutput(lines) {
  console.log(bold('\n  Input Log Lines:'));
  lines.forEach(l => console.log(`  ${dim('▶')} ${yellow(l)}`));

  console.log(bold('\n  Token Table (each line → one row of tokens):'));

  const { tokens } = tokenize(lines.join('\n'));

  // Table header
  const cols = ['LINE#', 'TIMESTAMP', 'LEVEL', 'STATUS', 'IP', 'IP CLASS', 'PRIVATE?', 'MESSAGE'];
  const widths = [5, 21, 9, 7, 16, 9, 9, 28];

  const rowSep = '  +' + widths.map(w => '─'.repeat(w + 2)).join('+') + '+';
  const rowFmt = (cells) =>
    '  │' + cells.map((c, i) => ` ${String(c ?? '—').slice(0, widths[i]).padEnd(widths[i])} `).join('│') + '│';

  console.log(rowSep);
  console.log(bold(rowFmt(cols)));
  console.log(rowSep);

  for (const t of tokens) {
    const levelColor =
      t.level === 'ERROR' || t.level === 'CRITICAL' ? red :
      t.level === 'WARNING' ? yellow :
      t.level === 'INFO'    ? green  : dim;

    const cells = [
      t.lineNumber,
      t.timestamp  ?? '—',
      t.level      ?? '—',
      t.status     ?? '—',
      t.ip         ?? '—',
      t.ipMeta?.ipClass   ?? '—',
      t.ipMeta?.isPrivate ? 'YES' : 'NO',
      t.message    ?? '—',
    ];

    const row = '  │' + cells.map((c, i) => {
      let val = String(c ?? '—').slice(0, widths[i]).padEnd(widths[i]);
      if (i === 2) val = levelColor(val); // color the level column
      if (i === 6 && c === 'YES') val = green(val);
      if (i === 6 && c === 'NO')  val = dim(val);
      return ` ${val} `;
    }).join('│') + '│';

    console.log(row);
    if (t.errors.length > 0) {
      console.log(`  ${red('  ⚠ Lexer error: ' + t.errors.join(', '))}`);
    }
  }
  console.log(rowSep);
}

// ─── Phase 2: Show parser AST ─────────────────────────────────────────────────

function showParserOutput(query) {
  console.log(bold('\n  Input Query:'));
  console.log(`  ${dim('▶')} ${cyan(query)}`);

  let ast;
  try {
    ast = parse(query);
  } catch (e) {
    console.log(`  ${red('✗ Parse Error: ' + e.message)}`);
    return null;
  }

  console.log(bold('\n  Abstract Syntax Tree (AST):'));
  console.log(`  ${blue('SELECT')}`);
  console.log(`  ${dim('│')}`);

  // Fields
  const fieldStr = ast.fields.length === 0 ? '* (all fields)' : ast.fields.join(', ');
  console.log(`  ${dim('├──')} ${magenta('FIELDS')}  : ${green(fieldStr)}`);

  // Shorthand
  if (ast.shorthand) {
    console.log(`  ${dim('│')}   ${dim(`(shorthand alias: "${ast.shorthand}")`)} `);
  }

  // WHERE
  if (ast.where.length === 0) {
    console.log(`  ${dim('├──')} ${magenta('WHERE')}   : ${dim('(none — return all)')}`);
  } else {
    console.log(`  ${dim('├──')} ${magenta('WHERE')}`);
    ast.where.forEach((cond, i) => {
      const isLast = i === ast.where.length - 1 && ast.limit === null;
      const branch = isLast ? '└──' : '├──';
      const connector = i > 0 ? yellow('AND ') : '    ';

      let condStr;
      if (cond.op === 'PRIVATE') {
        condStr = `${cyan(cond.field)} ${magenta('PRIVATE')}`;
      } else if (cond.op === 'CLASS') {
        condStr = `${cyan(cond.field)} ${magenta('CLASS')} ${green('"' + cond.value + '"')}`;
      } else if (cond.op === 'LIKE') {
        condStr = `${cyan(cond.field)} ${magenta('LIKE')} ${green('"' + cond.value + '"')}`;
      } else {
        const valStr = typeof cond.value === 'string' ? `"${cond.value}"` : cond.value;
        condStr = `${cyan(cond.field)} ${magenta(cond.op)} ${green(valStr)}`;
      }

      console.log(`  ${dim('│')}   ${dim(branch)} ${connector}${condStr}`);
    });
  }

  // LIMIT
  if (ast.limit !== null) {
    console.log(`  ${dim('└──')} ${magenta('LIMIT')}   : ${green(ast.limit)}`);
  }

  return ast;
}

// ─── Phase 3: Show query results ──────────────────────────────────────────────

function showQueryOutput(results, columns, stats, query) {
  if (results.length === 0) {
    console.log(`\n  ${yellow('⚠ No matching entries found.')}`);
    return;
  }

  console.log(bold(`\n  Results (${green(results.length)} row(s) matched):`));

  // Calculate widths
  const widths = {};
  for (const col of columns) {
    widths[col] = col.length;
    for (const row of results) {
      const v = String(row[col] ?? '');
      if (v.length > widths[col]) widths[col] = Math.min(v.length, 25);
    }
  }

  const rowSep = '  +' + columns.map(c => '─'.repeat(widths[c] + 2)).join('+') + '+';
  const fmtRow = (cells, colorFn) =>
    '  │' + columns.map((c, i) => {
      let val = String(cells[i] ?? '—').slice(0, 25).padEnd(widths[c]);
      if (colorFn) val = colorFn(val, c, cells[i]);
      return ` ${val} `;
    }).join('│') + '│';

  console.log(rowSep);
  console.log(bold(fmtRow(columns, v => bold(v))));
  console.log(rowSep);

  for (const row of results) {
    const vals = columns.map(c => row[c]);
    console.log(fmtRow(vals, (val, col, raw) => {
      if (col === 'level') {
        if (raw === 'ERROR' || raw === 'CRITICAL') return red(val);
        if (raw === 'WARNING') return yellow(val);
        if (raw === 'INFO')    return green(val);
        return dim(val);
      }
      if (col === 'status' && raw >= 500) return red(val);
      if (col === 'status' && raw >= 400) return yellow(val);
      if (col === 'status' && raw < 400)  return green(val);
      return val;
    }));
  }
  console.log(rowSep);

  // Mini stats
  if (stats && Object.keys(stats.byLevel || {}).length > 0) {
    console.log(bold('\n  Statistics:'));
    const levelEntries = Object.entries(stats.byLevel);
    levelEntries.forEach(([lvl, cnt]) => {
      const bar = '█'.repeat(cnt);
      const colorFn = lvl === 'ERROR' || lvl === 'CRITICAL' ? red : lvl === 'WARNING' ? yellow : green;
      console.log(`    ${lvl.padEnd(10)} ${colorFn(bar)} ${cnt}`);
    });
  }
}

// ─── Run a full demo for one query ───────────────────────────────────────────

async function runDemo(demoTitle, logLines, query, tokens) {
  console.log('\n' + '═'.repeat(66));
  console.log(bold(`  DEMO: ${demoTitle}`));
  console.log('═'.repeat(66));

  // ── PHASE 1 ──
  header('  PHASE 1 — LEXER  (Tokenization)  ', C.bgBlue);
  console.log(dim('\n  What it does: Reads raw log text → breaks into typed tokens'));
  showLexerOutput(logLines);
  await sleep(300);

  // ── PHASE 2 ──
  header('  PHASE 2 — PARSER  (Build AST)  ', '\x1b[45m');
  console.log(dim('\n  What it does: Reads query string → builds Abstract Syntax Tree'));
  const ast = showParserOutput(query);
  await sleep(300);

  // ── PHASE 3 ──
  header('  PHASE 3 — QUERY ENGINE  (Execute)  ', C.bgGreen);
  console.log(dim('\n  What it does: Walks AST → filters tokens → returns results'));
  if (ast) {
    const result = executeQuery(query, tokens);
    showQueryOutput(result.results, result.columns, result.stats, query);
  }

  await sleep(300);
}

// ─── MAIN ─────────────────────────────────────────────────────────────────────

async function main() {
  console.clear();
  console.log('\n' + '█'.repeat(66));
  console.log(bold('  LOG FILE ANALYZER — COMPILER PHASE DEMONSTRATION'));
  console.log('  Shows: Lexer → Parser (AST) → Query Engine');
  console.log('█'.repeat(66));

  const logText = fs.readFileSync('./sample.log', 'utf8');
  const { tokens } = tokenize(logText);

  const sampleLines = [
    '2024-01-10 10:22:15 ERROR 500 192.168.1.1 Login failed',
    '2024-01-10 10:22:20 INFO 200 192.168.1.2 User logged in',
    '2024-01-10 10:23:01 WARNING 404 192.168.1.3 Page not found',
    '2024-01-10 10:24:45 ERROR 500 192.168.1.1 Database timeout',
  ];

  // ── Demo 1: Basic SELECT ALL ──
  await runDemo(
    'SELECT ALL — No filter',
    sampleLines.slice(0, 2),
    'SELECT *',
    tokens
  );

  // ── Demo 2: Shorthand alias ──
  await runDemo(
    'SELECT errors — Shorthand alias',
    sampleLines,
    'SELECT errors',
    tokens
  );

  // ── Demo 3: WHERE with single condition ──
  await runDemo(
    'WHERE with single condition',
    sampleLines,
    'SELECT * WHERE status = 500',
    tokens
  );

  // ── Demo 4: AND condition ──
  await runDemo(
    'WHERE with AND condition',
    sampleLines,
    'SELECT * WHERE level = "ERROR" AND status = 500',
    tokens
  );

  // ── Demo 5: Timestamp range ──
  await runDemo(
    'Timestamp range filter',
    sampleLines.slice(0, 1),
    'SELECT * WHERE timestamp > "2024-01-10 10:00:00" AND status >= 400',
    tokens
  );

  // ── Demo 6: IP Class filter ──
  await runDemo(
    'IP CLASS filter (Class C only)',
    sampleLines,
    'SELECT * WHERE ip CLASS "C"',
    tokens
  );

  // ── Demo 7: IP PRIVATE filter ──
  await runDemo(
    'IP PRIVATE filter',
    sampleLines,
    'SELECT * WHERE ip PRIVATE',
    tokens
  );

  // ── Demo 8: LIKE (message search) ──
  await runDemo(
    'LIKE — message substring search',
    sampleLines,
    'SELECT * WHERE message LIKE "failed"',
    tokens
  );

  // ── Demo 9: Parse error handling ──
  console.log('\n' + '═'.repeat(66));
  console.log(bold('  DEMO 9: Error Handling — Bad Query'));
  console.log('═'.repeat(66));
  header('  PHASE 2 — PARSER  (Error Case)  ', '\x1b[45m');
  console.log(dim('\n  What it does: Detects invalid query and reports error'));
  showParserOutput('SELECT * WHERE unknownfield = 5');

  // ── Summary ──
  console.log('\n\n' + '═'.repeat(66));
  console.log(bold('  SUMMARY'));
  console.log('═'.repeat(66));
  console.log(`
  ${bold('Phase 1 — Lexer')}
  ${dim('─────────────────────────────────────────────────')}
  • Reads each log line character by character
  • Uses ${cyan('Regular Expressions')} to identify token types
  • Tokens: TIMESTAMP, LEVEL, STATUS, IP, MESSAGE
  • IP Semantic check: first octet 1–223, others 0–255
  • Classifies IP into Class A / B / C / Loopback
  • Detects private IP ranges (10.x, 172.16–31.x, 192.168.x)

  ${bold('Phase 2 — Parser')}
  ${dim('─────────────────────────────────────────────────')}
  • Reads query string using ${cyan('Recursive Descent Parsing')}
  • Builds an ${cyan('Abstract Syntax Tree (AST)')}
  • Validates field names, operators, value types
  • Throws ${red('ParseError')} for invalid queries

  ${bold('Phase 3 — Query Engine')}
  ${dim('─────────────────────────────────────────────────')}
  • Walks the AST and evaluates each WHERE condition
  • Filters log tokens, projects selected fields
  • Builds statistics (by level, status, top IPs)
  • Detects suspicious IPs (same IP, different messages)
  • Exports to ${cyan('CSV')}, ${cyan('JSON')}, or ${cyan('Report')}
  `);

  console.log('█'.repeat(66) + '\n');
}

main();