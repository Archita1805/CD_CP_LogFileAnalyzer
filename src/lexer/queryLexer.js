/**
 * queryLexer.js — Tokenizes query strings
 *
 * This is the QUERY LEXER — it only understands query language:
 *   SELECT * WHERE level = "ERROR" AND status >= 500
 *
 * Has nothing to do with log lines, timestamps, or IPs.
 * That is handled separately by logLexer.js
 *
 * Token types produced:
 *   SELECT, WHERE, AND, OR, LIKE, CLASS, PRIVATE, LIMIT  ← keywords
 *   IDENT   ← field names like level, status, ip
 *   OP      ← operators: =  !=  >  <  >=  <=
 *   STRING  ← quoted values like "ERROR"
 *   NUMBER  ← numeric values like 500
 *   COMMA   ← , separator for field lists
 */

// Keywords that get their own token type
const KEYWORDS = [
  'SELECT', 'WHERE', 'AND', 'OR',
  'LIKE', 'CLASS', 'PRIVATE', 'LIMIT'
];

class LexError extends Error {
  constructor(message, position) {
    super(message);
    this.name     = 'LexError';
    this.position = position;
  }
}

/**
 * Tokenize a query string into an array of tokens.
 *
 * Example:
 *   Input:  'SELECT * WHERE level = "ERROR" AND status >= 500'
 *   Output: [
 *     { type: 'SELECT' },
 *     { type: 'IDENT',  value: '*' },
 *     { type: 'WHERE' },
 *     { type: 'IDENT',  value: 'level' },
 *     { type: 'OP',     value: '=' },
 *     { type: 'STRING', value: 'ERROR' },
 *     { type: 'AND' },
 *     { type: 'IDENT',  value: 'status' },
 *     { type: 'OP',     value: '>=' },
 *     { type: 'NUMBER', value: 500 }
 *   ]
 */
function tokenizeQuery(query) {
  const tokens = [];
  let i = 0;
  query = query.trim();

  while (i < query.length) {

    // Skip whitespace
    if (/\s/.test(query[i])) { i++; continue; }

    // String literal — single or double quoted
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

    // Multi-character operators: >= <= !=
    if (i + 1 < query.length && ['>=', '<=', '!='].includes(query.slice(i, i + 2))) {
      tokens.push({ type: 'OP', value: query.slice(i, i + 2) });
      i += 2;
      continue;
    }

    // Single-character operators: = > <
    if (['=', '>', '<'].includes(query[i])) {
      tokens.push({ type: 'OP', value: query[i++] });
      continue;
    }

    // Comma
    if (query[i] === ',') {
      tokens.push({ type: 'COMMA' });
      i++;
      continue;
    }

    // Word — keyword or identifier
    if (/[a-zA-Z_*]/.test(query[i])) {
      let word = '';
      while (i < query.length && /[a-zA-Z0-9_.*]/.test(query[i])) word += query[i++];
      const upper = word.toUpperCase();
      if (KEYWORDS.includes(upper)) {
        tokens.push({ type: upper, value: word }); // keyword token
      } else {
        tokens.push({ type: 'IDENT', value: word.toLowerCase() }); // field name
      }
      continue;
    }

    throw new LexError(`Unexpected character: ${query[i]}`, i);
  }

  return tokens;
}

module.exports = { tokenizeQuery, LexError, KEYWORDS };