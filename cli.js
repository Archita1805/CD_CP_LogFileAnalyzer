#!/usr/bin/env node
/**
 * CLI for Log Analyzer
 * Usage:
 *   node cli.js --file sample.log --query 'SELECT errors'
 *   node cli.js --file sample.log --query 'SELECT * WHERE status >= 400 AND level = "ERROR"' --export csv
 *   node cli.js --file sample.log --stats
 */

const fs          = require('fs');
const path        = require('path');
const LogAnalyzer = require('./src/index');

function printHelp() {
  console.log(`
Log File Analyzer CLI
─────────────────────
Usage:
  node cli.js [options]

Options:
  --file   <path>     Path to log file (required)
  --query  <sql>      Mini SQL query to run
  --export <format>   Export format: csv | json | report (default: report)
  --out    <path>     Output file path (default: print to console)
  --stats             Print full statistics for the log file
  --help              Show this help

Query Examples:
  SELECT *
  SELECT errors
  SELECT warnings
  SELECT * WHERE level = "ERROR"
  SELECT * WHERE status >= 400
  SELECT * WHERE timestamp > "2024-01-10"
  SELECT * WHERE status = 500 AND level = "ERROR"
  SELECT * WHERE ip CLASS "C"
  SELECT * WHERE ip PRIVATE
  SELECT * WHERE message LIKE "timeout"
  SELECT * WHERE level = "ERROR" AND timestamp > "2024-01-11" LIMIT 5
`);
}

function parseArgs(argv) {
  const args = {};
  for (let i = 2; i < argv.length; i++) {
    if (argv[i].startsWith('--')) {
      const key = argv[i].slice(2);
      args[key] = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true;
    }
  }
  return args;
}

function printTable(results, columns) {
  if (results.length === 0) { console.log('  (no results)'); return; }

  // Calculate column widths
  const widths = {};
  for (const col of columns) {
    widths[col] = col.length;
    for (const row of results) {
      const val = String(row[col] ?? '');
      if (val.length > widths[col]) widths[col] = Math.min(val.length, 30);
    }
  }

  const sep = columns.map(c => '─'.repeat(widths[c] + 2)).join('┼');
  const header = columns.map(c => ` ${c.padEnd(widths[c])} `).join('│');
  console.log('┌' + columns.map(c => '─'.repeat(widths[c] + 2)).join('┬') + '┐');
  console.log('│' + header + '│');
  console.log('├' + sep + '┤');
  for (const row of results) {
    const line = columns.map(c => {
      const val = String(row[c] ?? '');
      return ` ${val.slice(0, 30).padEnd(widths[c])} `;
    }).join('│');
    console.log('│' + line + '│');
  }
  console.log('└' + columns.map(c => '─'.repeat(widths[c] + 2)).join('┴') + '┘');
}

// ── Main ──────────────────────────────────────────────────────────────────────
const args = parseArgs(process.argv);

if (args.help || (!args.file)) {
  printHelp();
  process.exit(0);
}

// Load file
if (!fs.existsSync(args.file)) {
  console.error(`Error: File not found: ${args.file}`);
  process.exit(1);
}

const logText = fs.readFileSync(args.file, 'utf8');
const analyzer = new LogAnalyzer();
analyzer.loadLog(logText);

console.log(`\nLoaded: ${args.file}`);
console.log(`Parsed: ${analyzer.parseStats.parsedEntries} entries, ${analyzer.parseStats.parseErrors} parse errors`);

// Stats mode
if (args.stats) {
  const stats = analyzer.fullStats();
  console.log('\n── Full Log Statistics ───────────────────────────────');
  console.log(`Total entries : ${stats.total}`);
  console.log(`Time range    : ${stats.timeRange.from} → ${stats.timeRange.to}`);
  console.log(`Errors        : ${stats.errors}`);
  console.log(`Warnings      : ${stats.warnings}`);
  console.log(`Infos         : ${stats.infos}`);
  console.log('\nBy Level:');
  for (const [lvl, count] of Object.entries(stats.byLevel)) {
    console.log(`  ${lvl.padEnd(10)} ${count}`);
  }
  console.log('\nBy Status Code:');
  for (const [code, count] of Object.entries(stats.byStatus)) {
    console.log(`  ${String(code).padEnd(10)} ${count}`);
  }
  if (stats.topIPs.length > 0) {
    console.log('\nTop IPs:');
    for (const { ip, count } of stats.topIPs) {
      console.log(`  ${ip.padEnd(18)} ${count} requests`);
    }
  }
  if (stats.ipWithMultipleMessages.length > 0) {
    console.log('\n⚠ IPs with multiple different messages (suspicious):');
    for (const { ip, uniqueMessages, total } of stats.ipWithMultipleMessages) {
      console.log(`  ${ip} (${total} total entries):`);
      uniqueMessages.forEach(m => console.log(`    - ${m}`));
    }
  }
  process.exit(0);
}

// Query mode
if (!args.query) {
  console.log('\nNo query provided. Use --query or --stats. Run with --help for usage.');
  process.exit(0);
}

console.log(`\nQuery: ${args.query}\n`);
const result = analyzer.query(args.query);

if (!result.success) {
  console.error(`Query Error: ${result.error}`);
  process.exit(1);
}

const fmt = (args.export || 'table').toLowerCase();

if (fmt === 'table' || fmt === 'report') {
  // Default: show table in terminal
  printTable(result.results, result.columns);
  console.log(`\n${result.results.length} result(s) found.`);
  if (result.stats) {
    const byLevel = Object.entries(result.stats.byLevel || {}).map(([k, v]) => `${k}:${v}`).join('  ');
    if (byLevel) console.log(`Levels: ${byLevel}`);
  }
  if (fmt === 'report' && args.out) {
    const report = analyzer.export(result, 'report');
    fs.writeFileSync(args.out, report);
    console.log(`\nReport saved to: ${args.out}`);
  }
} else {
  const output = analyzer.export(result, fmt);
  if (args.out) {
    fs.writeFileSync(args.out, output);
    console.log(`Exported ${result.results.length} rows to: ${args.out}`);
  } else {
    console.log(output);
  }
}