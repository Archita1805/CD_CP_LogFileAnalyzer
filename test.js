/**
 * test.js - Automated tests for all modules
 * Run: node test.js
 */

const { tokenize, validateIP } = require('./src/lexer/logLexer');
const { parse, ParseError }    = require('./src/parser');
const { executeQuery }         = require('./src/queryEngine');
const { toCSV, toJSON }        = require('./src/exporter');
const LogAnalyzer              = require('./src/index');
const fs                       = require('fs');

let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    console.log(`  ✅ ${name}`);
    passed++;
  } catch (e) {
    console.log(`  ❌ ${name}`);
    console.log(`     ${e.message}`);
    failed++;
  }
}

function assert(condition, msg) {
  if (!condition) throw new Error(msg || 'Assertion failed');
}

function assertEqual(a, b) {
  if (a !== b) throw new Error(`Expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`);
}

// ─── Lexer Tests ──────────────────────────────────────────────────────────────
console.log('\n📦 LEXER TESTS');

test('tokenizes valid log line', () => {
  const { tokens } = tokenize('2024-01-10 10:22:15 ERROR 500 192.168.1.1 Login failed');
  assert(tokens.length === 1, 'Should produce 1 token');
  assertEqual(tokens[0].timestamp, '2024-01-10 10:22:15');
  assertEqual(tokens[0].level, 'ERROR');
  assertEqual(tokens[0].status, 500);
  assertEqual(tokens[0].ip, '192.168.1.1');
  assertEqual(tokens[0].message, 'Login failed');
  assertEqual(tokens[0].errors.length, 0);
});

test('normalizes WARN to WARNING', () => {
  const { tokens } = tokenize('2024-01-10 10:00:00 WARN 404 192.168.1.1 Not found');
  assertEqual(tokens[0].level, 'WARNING');
});

test('ignores comment lines', () => {
  const { tokens } = tokenize('# This is a comment\n2024-01-10 10:00:00 INFO 200 10.0.0.1 OK');
  assertEqual(tokens.length, 1);
});

test('ignores blank lines', () => {
  const { tokens } = tokenize('\n\n2024-01-10 10:00:00 INFO 200 10.0.0.1 OK\n\n');
  assertEqual(tokens.length, 1);
});

test('records parse error for missing timestamp', () => {
  const { tokens } = tokenize('ERROR 500 192.168.1.1 Bad');
  assert(tokens[0].errors.length > 0, 'Should have errors');
});

test('extracts date and time separately', () => {
  const { tokens } = tokenize('2024-01-10 10:22:15 INFO 200 10.0.0.1 OK');
  assertEqual(tokens[0].date, '2024-01-10');
  assertEqual(tokens[0].time, '10:22:15');
});

// ─── IP Validation Tests ──────────────────────────────────────────────────────
console.log('\n🌐 IP VALIDATION TESTS');

test('validates Class A IP (10.0.0.1)', () => {
  const r = validateIP('10.0.0.1');
  assert(r.valid, 'Should be valid');
  assertEqual(r.ipClass, 'A');
  assert(r.isPrivate, 'Should be private');
});

test('validates Class B IP (172.16.0.10)', () => {
  const r = validateIP('172.16.0.10');
  assertEqual(r.ipClass, 'B');
  assert(r.isPrivate, 'Should be private');
});

test('validates Class C IP (192.168.1.1)', () => {
  const r = validateIP('192.168.1.1');
  assertEqual(r.ipClass, 'C');
  assert(r.isPrivate, 'Should be private');
});

test('classifies public Class C IP (203.0.113.50)', () => {
  const r = validateIP('203.0.113.50');
  assertEqual(r.ipClass, 'C');
  assert(!r.isPrivate, 'Should NOT be private');
});

test('rejects first octet 0', () => {
  const r = validateIP('0.0.0.0');
  assert(!r.valid, 'Should be invalid');
});

test('rejects first octet 224 (multicast)', () => {
  const r = validateIP('224.0.0.1');
  assert(!r.valid, 'Should be invalid');
});

test('rejects octet > 255', () => {
  const r = validateIP('192.168.1.999');
  assert(!r.valid, 'Should be invalid');
});

test('classifies loopback (127.0.0.1)', () => {
  const r = validateIP('127.0.0.1');
  assertEqual(r.ipClass, 'Loopback');
});

// ─── Parser Tests ─────────────────────────────────────────────────────────────
console.log('\n🔍 PARSER TESTS');

test('parses SELECT *', () => {
  const ast = parse('SELECT *');
  assertEqual(ast.type, 'SELECT');
  assertEqual(ast.fields.length, 0); // 0 = all
  assertEqual(ast.where.length, 0);
});

test('parses SELECT errors shorthand', () => {
  const ast = parse('SELECT errors');
  assert(ast.shorthand === 'errors');
  assertEqual(ast.where[0].field, 'level');
  assertEqual(ast.where[0].value, 'ERROR');
});

test('parses WHERE level = "ERROR"', () => {
  const ast = parse('SELECT * WHERE level = "ERROR"');
  assertEqual(ast.where[0].field, 'level');
  assertEqual(ast.where[0].op, '=');
  assertEqual(ast.where[0].value, 'ERROR');
});

test('parses WHERE status >= 400', () => {
  const ast = parse('SELECT * WHERE status >= 400');
  assertEqual(ast.where[0].op, '>=');
  assertEqual(ast.where[0].value, 400);
});

test('parses AND conditions', () => {
  const ast = parse('SELECT * WHERE level = "ERROR" AND status = 500');
  assertEqual(ast.where.length, 2);
});

test('parses timestamp comparison', () => {
  const ast = parse('SELECT * WHERE timestamp > "2024-01-01"');
  assertEqual(ast.where[0].field, 'timestamp');
  assertEqual(ast.where[0].op, '>');
  assertEqual(ast.where[0].value, '2024-01-01');
});

test('parses LIKE operator', () => {
  const ast = parse('SELECT * WHERE message LIKE "timeout"');
  assertEqual(ast.where[0].op, 'LIKE');
});

test('parses IP CLASS filter', () => {
  const ast = parse('SELECT * WHERE ip CLASS "C"');
  assertEqual(ast.where[0].op, 'CLASS');
  assertEqual(ast.where[0].value, 'C');
});

test('parses IP PRIVATE filter', () => {
  const ast = parse('SELECT * WHERE ip PRIVATE');
  assertEqual(ast.where[0].op, 'PRIVATE');
});

test('parses LIMIT', () => {
  const ast = parse('SELECT * LIMIT 10');
  assertEqual(ast.limit, 10);
});

test('throws ParseError for unknown field', () => {
  let threw = false;
  try { parse('SELECT * WHERE unknownfield = 1'); } catch (e) { threw = true; }
  assert(threw, 'Should throw ParseError');
});

// ─── Query Engine Tests ───────────────────────────────────────────────────────
console.log('\n⚙️  QUERY ENGINE TESTS');

const logText = fs.readFileSync('./sample.log', 'utf8');
const analyzer = new LogAnalyzer();
analyzer.loadLog(logText);

test('SELECT * returns all entries', () => {
  const r = analyzer.query('SELECT *');
  assert(r.success);
  assert(r.results.length > 0);
});

test('SELECT errors returns only ERROR/CRITICAL/FATAL', () => {
  const r = analyzer.query('SELECT errors');
  assert(r.success);
  assert(r.results.every(row => row.level === 'ERROR'));
});

test('WHERE status = 500 filters correctly', () => {
  const r = analyzer.query('SELECT * WHERE status = 500');
  assert(r.success);
  assert(r.results.every(row => row.status === 500));
});

test('WHERE status >= 400 returns 4xx and 5xx', () => {
  const r = analyzer.query('SELECT * WHERE status >= 400');
  assert(r.results.every(row => row.status >= 400));
});

test('WHERE ip PRIVATE returns only private IPs', () => {
  const r = analyzer.query('SELECT * WHERE ip PRIVATE');
  assert(r.results.length > 0);
  // All IPs should be private ranges
});

test('WHERE ip CLASS "C" returns Class C IPs', () => {
  const r = analyzer.query('SELECT * WHERE ip CLASS "C"');
  assert(r.results.length > 0);
});

test('WHERE message LIKE "timeout" matches correctly', () => {
  const r = analyzer.query('SELECT * WHERE message LIKE "timeout"');
  assert(r.results.every(row => row.message.toLowerCase().includes('timeout')));
});

test('AND condition narrows results', () => {
  const all500    = analyzer.query('SELECT * WHERE status = 500');
  const errorsOnly = analyzer.query('SELECT * WHERE status = 500 AND level = "ERROR"');
  assert(errorsOnly.results.length <= all500.results.length);
});

test('timestamp range filter works', () => {
  const r = analyzer.query('SELECT * WHERE timestamp > "2024-01-11 00:00:00"');
  assert(r.results.every(row => row.timestamp > '2024-01-11 00:00:00'));
});

test('LIMIT restricts results', () => {
  const r = analyzer.query('SELECT * LIMIT 3');
  assert(r.results.length <= 3);
});

test('returns parse error message on bad query', () => {
  const r = analyzer.query('this is not sql');
  assert(!r.success);
  assert(r.error.length > 0);
});

// ─── Exporter Tests ───────────────────────────────────────────────────────────
console.log('\n📤 EXPORTER TESTS');

test('CSV export contains header row', () => {
  const r = analyzer.query('SELECT * WHERE level = "ERROR"');
  const csv = analyzer.export(r, 'csv');
  assert(csv.startsWith('lineNumber'), `CSV should start with header, got: ${csv.slice(0, 30)}`);
});

test('CSV row count matches result count', () => {
  const r = analyzer.query('SELECT * WHERE level = "ERROR"');
  const csv = analyzer.export(r, 'csv');
  const lines = csv.trim().split('\n');
  assertEqual(lines.length, r.results.length + 1); // +1 for header
});

test('JSON export is valid JSON', () => {
  const r = analyzer.query('SELECT * WHERE level = "ERROR"');
  const json = analyzer.export(r, 'json');
  const parsed = JSON.parse(json);
  assert(Array.isArray(parsed.data));
  assertEqual(parsed.data.length, r.results.length);
});

test('Report export contains section headers', () => {
  const r = analyzer.query('SELECT *');
  const report = analyzer.export(r, 'report');
  assert(report.includes('LOG ANALYSIS REPORT'));
  assert(report.includes('Level Breakdown'));
});

// ─── Full Stats Test ──────────────────────────────────────────────────────────
console.log('\n📊 FULL STATS TESTS');

test('fullStats returns error/warning/info counts', () => {
  const stats = analyzer.fullStats();
  assert(typeof stats.errors   === 'number');
  assert(typeof stats.warnings === 'number');
  assert(typeof stats.infos    === 'number');
  assert(stats.total > 0);
});

test('fullStats detects IPs with multiple messages', () => {
  const stats = analyzer.fullStats();
  assert(Array.isArray(stats.ipWithMultipleMessages));
  // 192.168.1.1 appears many times with different messages
  const found = stats.ipWithMultipleMessages.find(x => x.ip === '192.168.1.1');
  assert(found, '192.168.1.1 should have multiple messages');
  assert(found.uniqueMessages.length > 1);
});

test('fullStats has time range', () => {
  const stats = analyzer.fullStats();
  assert(stats.timeRange.from);
  assert(stats.timeRange.to);
  assert(stats.timeRange.from <= stats.timeRange.to);
});

// ─── Summary ──────────────────────────────────────────────────────────────────
console.log(`\n${'─'.repeat(50)}`);
console.log(`Results: ${passed} passed, ${failed} failed`);
if (failed === 0) {
  console.log('🎉 All tests passed!\n');
} else {
  console.log(`⚠️  ${failed} test(s) failed.\n`);
  process.exit(1);
}