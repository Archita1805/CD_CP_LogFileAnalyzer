/**
 * run.js — Input a query, see Phase 1 + Phase 2 + Phase 3 output
 * 
 * Usage:
 *   node run.js
 *   node run.js --file sample.log   (custom log file)
 * 
 * Folder structure expected:
 *   src/lexer.js
 *   src/parser.js
 *   src/queryEngine.js
 *   sample.log
 */

const readline    = require('readline');
const fs          = require('fs');
const { tokenize }     = require('./src/lexer/logLexer');
const { parse }        = require('./src/parser');
const { executeQuery } = require('./src/queryEngine');

// ── Load log file ─────────────────────────────────────────────────────────────
const args     = process.argv.slice(2);
const fileIdx  = args.indexOf('--file');
const logFile  = fileIdx !== -1 ? args[fileIdx + 1] : './sample.log';

if (!fs.existsSync(logFile)) {
  console.log(`Error: Log file not found: ${logFile}`);
  process.exit(1);
}

const logText = fs.readFileSync(logFile, 'utf8');
const { tokens, stats: parseStats } = tokenize(logText);

// ─────────────────────────────────────────────────────────────────────────────
// PHASE 1 DISPLAY
// ─────────────────────────────────────────────────────────────────────────────

function showPhase1() {
  console.log('');
  console.log('============================================================');
  console.log('PHASE 1 -- LEXER (Tokenization)');
  console.log('============================================================');
  console.log('What it does: Reads each log line and breaks it into tokens.');
  console.log('');
  console.log('Log file loaded  : ' + logFile);
  console.log('Total lines      : ' + parseStats.totalLines);
  console.log('Entries parsed   : ' + parseStats.parsedEntries);
  console.log('Lines with errors: ' + parseStats.parseErrors);
  console.log('');

  // Table header
  const LINE_W  = 5;
  const TS_W    = 21;
  const LVL_W   = 9;
  const STAT_W  = 7;
  const IP_W    = 16;
  const CLS_W   = 9;
  const PRIV_W  = 9;
  const MSG_W   = 28;

  function pad(val, width) {
    return String(val === null || val === undefined ? '-' : val)
      .slice(0, width)
      .padEnd(width);
  }

  function rowSep() {
    return '+' + [LINE_W, TS_W, LVL_W, STAT_W, IP_W, CLS_W, PRIV_W, MSG_W]
      .map(w => '-'.repeat(w + 2)).join('+') + '+';
  }

  function row(line, ts, lvl, stat, ip, cls, priv, msg) {
    return '| ' + pad(line, LINE_W) +
           ' | ' + pad(ts,   TS_W)  +
           ' | ' + pad(lvl,  LVL_W) +
           ' | ' + pad(stat, STAT_W)+
           ' | ' + pad(ip,   IP_W)  +
           ' | ' + pad(cls,  CLS_W) +
           ' | ' + pad(priv, PRIV_W)+
           ' | ' + pad(msg,  MSG_W) + ' |';
  }

  console.log(rowSep());
  console.log(row('LINE', 'TIMESTAMP', 'LEVEL', 'STATUS', 'IP', 'IP CLASS', 'PRIVATE?', 'MESSAGE'));
  console.log(rowSep());

  for (const t of tokens) {
    const cls  = t.ipMeta ? t.ipMeta.ipClass   : '-';
    const priv = t.ipMeta ? (t.ipMeta.isPrivate ? 'YES' : 'NO') : '-';
    console.log(row(
      t.lineNumber,
      t.timestamp,
      t.level,
      t.status,
      t.ip,
      cls,
      priv,
      t.message
    ));

    // If this token had lexer errors, show them below the row
    if (t.errors.length > 0) {
      for (const err of t.errors) {
        console.log('  >> LEXER ERROR on line ' + t.lineNumber + ': ' + err);
      }
    }
  }

  console.log(rowSep());
  console.log('');
  console.log('Phase 1 complete. ' + tokens.length + ' tokens produced.');
}

// ─────────────────────────────────────────────────────────────────────────────
// PHASE 2 DISPLAY
// ─────────────────────────────────────────────────────────────────────────────

function showPhase2(query) {
  console.log('');
  console.log('============================================================');
  console.log('PHASE 2 -- PARSER (Query -> AST)');
  console.log('============================================================');
  console.log('What it does: Reads your query and builds an Abstract Syntax Tree.');
  console.log('');
  console.log('Input query: ' + query);
  console.log('');

  let ast;
  try {
    ast = parse(query);
  } catch (e) {
    // Determine error type
    const msg = e.message || '';

    // Semantic errors — caught by parser but about meaning
    const semanticPatterns = [
      'Unknown field',
      'invalid',
      'out of range',
    ];

    const isSemantic = semanticPatterns.some(p =>
      msg.toLowerCase().includes(p.toLowerCase())
    );

    if (isSemantic) {
      console.log('SEMANTIC ERROR: ' + msg);
      console.log('');
      console.log('Explanation: The query structure is correct but the meaning is wrong.');
      console.log('Example: Using a field name that does not exist.');
    } else {
      console.log('SYNTAX ERROR: ' + msg);
      console.log('');
      console.log('Explanation: The query is not written correctly.');
      console.log('Example: Missing WHERE keyword, missing value after operator.');
    }

    console.log('');
    console.log('Phase 2 FAILED. Cannot proceed to Phase 3.');
    return null;
  }

  // Print AST
  console.log('AST (Abstract Syntax Tree):');
  console.log('');
  console.log('  SELECT');
  console.log('  |');

  const fieldStr = ast.fields.length === 0 ? '* (all fields)' : ast.fields.join(', ');
  console.log('  +-- FIELDS  : ' + fieldStr);

  if (ast.shorthand) {
    console.log('  |   (shorthand alias: "' + ast.shorthand + '")');
  }

  if (ast.where.length === 0) {
    console.log('  +-- WHERE   : (none - return all entries)');
  } else {
    console.log('  +-- WHERE');
    for (let i = 0; i < ast.where.length; i++) {
      const cond   = ast.where[i];
      const branch = i === ast.where.length - 1 && ast.limit === null ? '\\--' : '+--';
      const prefix = i > 0 ? 'AND ' : '    ';

      let condStr;
      if (cond.op === 'PRIVATE') {
        condStr = cond.field + ' PRIVATE';
      } else if (cond.op === 'CLASS') {
        condStr = cond.field + ' CLASS "' + cond.value + '"';
      } else if (cond.op === 'LIKE') {
        condStr = cond.field + ' LIKE "' + cond.value + '"';
      } else {
        const v = typeof cond.value === 'string' ? '"' + cond.value + '"' : cond.value;
        condStr = cond.field + ' ' + cond.op + ' ' + v;
      }

      console.log('  |   ' + branch + ' ' + prefix + condStr);
    }
  }

  if (ast.limit !== null) {
    console.log('  +-- LIMIT   : ' + ast.limit);
  }

  console.log('');
  console.log('Phase 2 complete. AST built successfully.');
  return ast;
}

// ─────────────────────────────────────────────────────────────────────────────
// PHASE 3 DISPLAY
// ─────────────────────────────────────────────────────────────────────────────

function showPhase3(query) {
  console.log('');
  console.log('============================================================');
  console.log('PHASE 3 -- QUERY ENGINE (Filter + Results)');
  console.log('============================================================');
  console.log('What it does: Walks the AST, checks each token against conditions,');
  console.log('              returns matching rows and statistics.');
  console.log('');

  const result = executeQuery(query, tokens);

  if (!result.success) {
    console.log('RUNTIME ERROR: ' + result.error);
    console.log('');
    console.log('Phase 3 FAILED.');
    return;
  }

  const { results, columns, stats } = result;

  if (results.length === 0) {
    console.log('Query ran successfully but no rows matched.');
    console.log('');
    console.log('Phase 3 complete. 0 rows returned.');
    return;
  }

  // Results table
  const widths = {};
  for (const col of columns) {
    widths[col] = col.length;
    for (const row of results) {
      const v = String(row[col] === null || row[col] === undefined ? '-' : row[col]);
      if (v.length > widths[col]) widths[col] = Math.min(v.length, 25);
    }
  }

  const sep = '+' + columns.map(c => '-'.repeat(widths[c] + 2)).join('+') + '+';

  function tableRow(values) {
    return '| ' + columns.map(c => {
      const v = String(values[c] === null || values[c] === undefined ? '-' : values[c]);
      return v.slice(0, 25).padEnd(widths[c]);
    }).join(' | ') + ' |';
  }

  console.log(sep);
  // header row
  const headerObj = {};
  for (const c of columns) headerObj[c] = c.toUpperCase();
  console.log(tableRow(headerObj));
  console.log(sep);

  for (const row of results) {
    console.log(tableRow(row));
  }
  console.log(sep);

  console.log('');
  console.log('Rows matched: ' + results.length);
  console.log('');

  // Statistics
  console.log('---- Statistics ----');
  if (stats.byLevel && Object.keys(stats.byLevel).length > 0) {
    console.log('By Level:');
    for (const [lvl, cnt] of Object.entries(stats.byLevel)) {
      console.log('  ' + lvl.padEnd(12) + cnt);
    }
  }

  if (stats.byStatus && Object.keys(stats.byStatus).length > 0) {
    console.log('By Status Code:');
    for (const [code, cnt] of Object.entries(stats.byStatus)) {
      console.log('  ' + String(code).padEnd(12) + cnt);
    }
  }

  if (stats.topIPs && stats.topIPs.length > 0) {
    console.log('Top IPs:');
    for (const { ip, count } of stats.topIPs) {
      console.log('  ' + ip.padEnd(20) + count + ' request(s)');
    }
  }

  if (stats.suspiciousIPs && stats.suspiciousIPs.length > 0) {
    console.log('Suspicious IPs (same IP, multiple different messages):');
    for (const { ip, count } of stats.suspiciousIPs) {
      console.log('  ' + ip.padEnd(20) + count + ' entries');
    }
  }

  console.log('');
  console.log('Phase 3 complete.');
}

// ─────────────────────────────────────────────────────────────────────────────
// MAIN — show prompt, take query, run all phases
// ─────────────────────────────────────────────────────────────────────────────

const rl = readline.createInterface({
  input:  process.stdin,
  output: process.stdout,
});

console.log('');
console.log('============================================================');
console.log('  LOG FILE ANALYZER -- Compiler Phase Output');
console.log('============================================================');
console.log('Log file : ' + logFile);
console.log('Entries  : ' + parseStats.parsedEntries);
console.log('');
console.log('Commands:');
console.log('  Type any query and press Enter');
console.log('  Type "exit" to quit');
console.log('');
console.log('Example queries:');
console.log('  SELECT *');
console.log('  SELECT errors');
console.log('  SELECT * WHERE level = "ERROR"');
console.log('  SELECT * WHERE status >= 400');
console.log('  SELECT * WHERE level = "ERROR" AND status = 500');
console.log('  SELECT * WHERE ip CLASS "C"');
console.log('  SELECT * WHERE ip PRIVATE');
console.log('  SELECT * WHERE message LIKE "timeout"');
console.log('  SELECT * WHERE timestamp > "2024-01-10"');
console.log('');

function prompt() {
  rl.question('Enter query > ', (input) => {
    input = input.trim();

    if (!input) {
      prompt();
      return;
    }

    if (input.toLowerCase() === 'exit') {
      console.log('Goodbye.');
      rl.close();
      return;
    }

    // ── Run all 3 phases ──

    showPhase1();

    const ast = showPhase2(input);

    // Only run Phase 3 if Phase 2 succeeded
    if (ast !== null) {
      showPhase3(input);
    }

    console.log('');
    console.log('============================================================');
    console.log('END OF OUTPUT FOR: ' + input);
    console.log('============================================================');
    console.log('');

    prompt();
  });
}

prompt();