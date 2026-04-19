/**
 * PARSER - Phase 2: Parse mini SQL-like query language into AST
 *
 * Supported syntax:
 *
 *   SELECT *
 *   SELECT errors
 *   SELECT warnings
 *   SELECT <field>, <field>, ...   WHERE <condition> [AND <condition> ...]
 *
 * Fields: timestamp, level, status, ip, message, date, time
 *
 * Conditions:
 *   level    = "ERROR"
 *   status   = 500
 *   status   > 400
 *   status   < 500
 *   status  >= 400
 *   status  != 200
 *   ip       = "192.168.1.1"
 *   timestamp > "2024-01-01"
 *   timestamp < "2024-01-10 10:00:00"
 *   message  LIKE "timeout"      (substring match)
 *   ip       CLASS "A"           (IP class filter)
 *   ip       PRIVATE             (private IP only)
 *
 * Examples:
 *   SELECT *
 *   SELECT errors
 *   SELECT * WHERE level = "ERROR"
 *   SELECT * WHERE status >= 400 AND level = "ERROR"
 *   SELECT * WHERE timestamp > "2024-01-10" AND status = 500
 *   SELECT * WHERE ip CLASS "C"
 *   SELECT * WHERE ip PRIVATE
 *   SELECT * WHERE message LIKE "timeout"
 */

// Known shorthand aliases
const SHORTHANDS = {
  errors:   { field: 'level', op: '=',  value: 'ERROR' },
  warnings: { field: 'level', op: '=',  value: 'WARNING' },
  infos:    { field: 'level', op: '=',  value: 'INFO' },
  criticals:{ field: 'level', op: '=',  value: 'CRITICAL' },
};

const VALID_FIELDS = new Set(['timestamp', 'level', 'status', 'ip', 'message', 'date', 'time', 'lineNumber']);
const COMPARISON_OPS = new Set(['=', '!=', '>', '<', '>=', '<=']);

class ParseError extends Error {
  constructor(message, position) {
    super(message);
    this.name = 'ParseError';
    this.position = position;
  }
}

// ─── Tokenizer for query string ──────────────────────────────────────────────

function tokenizeQuery(query) {
  const tokens = [];
  let i = 0;
  query = query.trim();

  while (i < query.length) {
    // Skip whitespace
    if (/\s/.test(query[i])) { i++; continue; }

    // String literal (single or double quoted)
    if (query[i] === '"' || query[i] === "'") {
      const quote = query[i++];
      let str = '';
      while (i < query.length && query[i] !== quote) {
        str += query[i++];
      }
      i++; // closing quote
      tokens.push({ type: 'STRING', value: str });
      continue;
    }

    // Number
    if (/\d/.test(query[i])) {
      let num = '';
      while (i < query.length && /[\d.]/.test(query[i])) num += query[i++];
      tokens.push({ type: 'NUMBER', value: parseFloat(num) });
      continue;
    }

    // Multi-char operators
    if (i + 1 < query.length && ['>=', '<=', '!='].includes(query.slice(i, i + 2))) {
      tokens.push({ type: 'OP', value: query.slice(i, i + 2) });
      i += 2;
      continue;
    }

    // Single-char operators
    if (['=', '>', '<'].includes(query[i])) {
      tokens.push({ type: 'OP', value: query[i++] });
      continue;
    }

    // Comma
    if (query[i] === ',') { tokens.push({ type: 'COMMA' }); i++; continue; }

    // Word / keyword / identifier
    if (/[a-zA-Z_*]/.test(query[i])) {
      let word = '';
      while (i < query.length && /[a-zA-Z0-9_.*]/.test(query[i])) word += query[i++];
      const upper = word.toUpperCase();
      if (['SELECT', 'WHERE', 'AND', 'OR', 'LIKE', 'CLASS', 'PRIVATE', 'LIMIT'].includes(upper)) {
        tokens.push({ type: upper, value: word });
      } else {
        tokens.push({ type: 'IDENT', value: word.toLowerCase() });
      }
      continue;
    }

    throw new ParseError(`Unexpected character: ${query[i]}`, i);
  }

  return tokens;
}

// ─── Recursive descent parser ─────────────────────────────────────────────────

function parse(query) {
  const queryTokens = tokenizeQuery(query);
  let pos = 0;

  function peek() { return queryTokens[pos]; }
  function consume(expectedType) {
    const t = queryTokens[pos];
    if (!t) throw new ParseError(`Expected ${expectedType} but got end of query`, pos);
    if (expectedType && t.type !== expectedType) {
      throw new ParseError(`Expected ${expectedType} but got ${t.type} ("${t.value || ''}")`, pos);
    }
    pos++;
    return t;
  }
  function maybe(type) {
    if (peek() && peek().type === type) { pos++; return true; }
    return false;
  }

  // SELECT
  consume('SELECT');

  const ast = {
    type: 'SELECT',
    fields: [],          // [] means all fields
    shorthand: null,     // e.g. 'errors'
    where: [],           // array of condition objects (AND-joined)
    limit: null,
  };

  // Parse field list or shorthand
  const first = peek();
  if (!first) throw new ParseError('Expected field list after SELECT', pos);

  if (first.type === 'IDENT' && SHORTHANDS[first.value]) {
    // Shorthand: SELECT errors / SELECT warnings
    ast.shorthand = first.value;
    ast.where.push(SHORTHANDS[first.value]);
    pos++;
  } else if (first.value === '*' || first.type === 'IDENT') {
    // Field list: * or field1, field2, ...
    if (first.value === '*') {
      pos++; // consume *
    } else {
      // named fields
      const fieldToken = consume('IDENT');
      if (!VALID_FIELDS.has(fieldToken.value)) {
        throw new ParseError(`Unknown field "${fieldToken.value}". Valid: ${[...VALID_FIELDS].join(', ')}`, pos);
      }
      ast.fields.push(fieldToken.value);
      while (peek() && peek().type === 'COMMA') {
        pos++;
        const f = consume('IDENT');
        if (!VALID_FIELDS.has(f.value)) {
          throw new ParseError(`Unknown field "${f.value}"`, pos);
        }
        ast.fields.push(f.value);
      }
    }
  }

  // Optional WHERE
  if (peek() && peek().type === 'WHERE') {
    pos++; // consume WHERE
    ast.where.push(parseCondition());
    while (peek() && peek().type === 'AND') {
      pos++; // consume AND
      ast.where.push(parseCondition());
    }
  }

  // Optional LIMIT
  if (peek() && peek().type === 'LIMIT') {
    pos++;
    const n = consume('NUMBER');
    ast.limit = n.value;
  }

  return ast;

  // ── Condition parsers ──
  function parseCondition() {
    const fieldToken = peek();
    if (!fieldToken || fieldToken.type !== 'IDENT') {
      throw new ParseError('Expected field name in condition', pos);
    }
    const field = fieldToken.value;
    if (!VALID_FIELDS.has(field)) {
      throw new ParseError(`Unknown field "${field}" in WHERE clause`, pos);
    }
    pos++;

    const opToken = peek();
    if (!opToken) throw new ParseError('Expected operator after field', pos);

    // PRIVATE keyword (no operand)
    if (opToken.type === 'PRIVATE') {
      pos++;
      return { field, op: 'PRIVATE', value: null };
    }

    // CLASS keyword
    if (opToken.type === 'CLASS') {
      pos++;
      const classVal = consume('STRING');
      return { field, op: 'CLASS', value: classVal.value.toUpperCase() };
    }

    // LIKE keyword
    if (opToken.type === 'LIKE') {
      pos++;
      const likeVal = consume('STRING');
      return { field, op: 'LIKE', value: likeVal.value };
    }

    // Comparison operators
    if (opToken.type === 'OP') {
      const op = opToken.value;
      if (!COMPARISON_OPS.has(op)) {
        throw new ParseError(`Unknown operator "${op}"`, pos);
      }
      pos++;
      const valToken = peek();
      if (!valToken) throw new ParseError('Expected value after operator', pos);

      let value;
      if (valToken.type === 'STRING') { value = valToken.value; pos++; }
      else if (valToken.type === 'NUMBER') { value = valToken.value; pos++; }
      else if (valToken.type === 'IDENT') { value = valToken.value; pos++; } // unquoted word
      else throw new ParseError(`Expected value, got ${valToken.type}`, pos);

      return { field, op, value };
    }

    throw new ParseError(`Expected operator after "${field}", got "${opToken.value || opToken.type}"`, pos);
  }
}

module.exports = { parse, ParseError };