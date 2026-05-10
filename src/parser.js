/**
 * parser.js — Phase 2: Build AST from query tokens
 *
 * Imports tokenizeQuery from lexer/queryLexer.js (query lexer)
 * This file only does parsing — reads tokens, builds AST.
 *
 * Flow:
 *   query string
 *       ↓  tokenizeQuery()  ← from lexer/queryLexer.js
 *   query tokens
 *       ↓  parse()          ← this file
 *   AST object
 */

// ── Import query lexer ────────────────────────────────────────────────────────
const { tokenizeQuery, LexError } = require('./lexer/queryLexer');

// Known shorthand aliases
const SHORTHANDS = {
  errors:    { field: 'level', op: '=', value: 'ERROR'    },
  warnings:  { field: 'level', op: '=', value: 'WARNING'  },
  infos:     { field: 'level', op: '=', value: 'INFO'     },
  criticals: { field: 'level', op: '=', value: 'CRITICAL' },
};

const VALID_FIELDS   = new Set(['timestamp', 'level', 'status', 'ip', 'message', 'date', 'time', 'lineNumber']);
const COMPARISON_OPS = new Set(['=', '!=', '>', '<', '>=', '<=']);

class ParseError extends Error {
  constructor(message, position) {
    super(message);
    this.name     = 'ParseError';
    this.position = position;
  }
}

// ─── Recursive descent parser ─────────────────────────────────────────────────

function parse(query) {
  // Step 1: run query lexer to get tokens
  const queryTokens = tokenizeQuery(query);   // ← comes from lexer/queryLexer.js

  // Step 2: parse those tokens into AST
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

    // PRIVATE — no value needed
    if (opToken.type === 'PRIVATE') {
      pos++;
      return { field, op: 'PRIVATE', value: null };
    }

    // CLASS "A" / "B" / "C"
    if (opToken.type === 'CLASS') {
      pos++;
      const classVal = consume('STRING');
      return { field, op: 'CLASS', value: classVal.value.toUpperCase() };
    }

    // LIKE "text"
    if (opToken.type === 'LIKE') {
      pos++;
      const likeVal = consume('STRING');
      return { field, op: 'LIKE', value: likeVal.value };
    }

    // Comparison operators: = != > < >= <=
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
      else if (valToken.type === 'IDENT') { value = valToken.value; pos++; }
      else throw new ParseError(`Expected value, got ${valToken.type}`, pos);

      return { field, op, value };
    }

    throw new ParseError(`Expected operator after "${field}", got "${opToken.value || opToken.type}"`, pos);
  }

  // ── Main parse logic ──

  consume('SELECT');

  const ast = {
    type:      'SELECT',
    fields:    [],       // [] means all fields (*)
    shorthand: null,
    where:     [],       // conditions joined by AND
    limit:     null,
  };

  const first = peek();
  if (!first) throw new ParseError('Expected field list after SELECT', pos);

  if (first.type === 'IDENT' && SHORTHANDS[first.value]) {
    // Shorthand: SELECT errors / SELECT warnings
    ast.shorthand = first.value;
    ast.where.push(SHORTHANDS[first.value]);
    pos++;
  } else if (first.value === '*' || first.type === 'IDENT') {
    if (first.value === '*') {
      pos++;
    } else {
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
    pos++;
    ast.where.push(parseCondition());
    while (peek() && peek().type === 'AND') {
      pos++;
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
}

module.exports = { parse, ParseError };