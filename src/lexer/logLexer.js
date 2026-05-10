/**
 * logLexer.js — Tokenizes raw log file lines
 *
 * This is the LOG LEXER — it only understands log file language:
 *   YYYY-MM-DD HH:MM:SS  LEVEL  STATUS  IP  MESSAGE
 *
 * Has nothing to do with SELECT / WHERE / query language.
 * That is handled separately by queryLexer.js
 */

const TOKEN_PATTERNS = {
  TIMESTAMP: /^(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2})/,
  LEVEL:     /^(ERROR|WARNING|WARN|INFO|DEBUG|CRITICAL|FATAL)\b/,
  STATUS:    /^([1-5]\d{2})\b/,
  IP:        /^(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})\b/,
};

const LOG_LEVELS = new Set(['ERROR', 'WARNING', 'WARN', 'INFO', 'DEBUG', 'CRITICAL', 'FATAL']);

/**
 * Validate an IPv4 address semantically.
 * Lexer extracts 4 numbers — here we check octet ranges and classify.
 */
function validateIP(ipStr) {
  const octets = ipStr.split('.').map(Number);
  if (octets.length !== 4) return { valid: false, reason: 'Must have exactly 4 octets' };

  const [first, ...rest] = octets;

  // First octet: 1–223 (0 = unspecified, 224+ = multicast/reserved)
  if (first < 1 || first > 223) {
    return { valid: false, reason: `First octet ${first} invalid (must be 1-223)` };
  }

  // Other octets: 0–255
  for (const octet of rest) {
    if (octet < 0 || octet > 255) {
      return { valid: false, reason: `Octet ${octet} out of range (0-255)` };
    }
  }

  // Classify by first octet
  let ipClass;
  if (first >= 1   && first <= 126) ipClass = 'A';
  else if (first === 127)            ipClass = 'Loopback';
  else if (first >= 128 && first <= 191) ipClass = 'B';
  else                               ipClass = 'C';

  // Private range check (RFC 1918)
  const isPrivate = (
    (first === 10) ||
    (first === 172 && octets[1] >= 16 && octets[1] <= 31) ||
    (first === 192 && octets[1] === 168)
  );

  return { valid: true, ipClass, isPrivate };
}

/**
 * Tokenize a single log line.
 * Returns null for blank lines and comments.
 */
function tokenizeLine(line, lineNumber) {
  const original = line;
  line = line.trim();

  if (!line || line.startsWith('#')) return null;

  const token = {
    lineNumber,
    raw:       original,
    timestamp: null,
    date:      null,
    time:      null,
    level:     null,
    status:    null,
    ip:        null,
    message:   null,
    ipMeta:    null,
    errors:    [],
  };

  // ── TIMESTAMP ──
  let m = line.match(TOKEN_PATTERNS.TIMESTAMP);
  if (m) {
    token.timestamp = m[1];
    token.date      = m[1].split(' ')[0];
    token.time      = m[1].split(' ')[1];
    line = line.slice(m[1].length).trim();
  } else {
    token.errors.push('Missing or invalid timestamp (expected YYYY-MM-DD HH:MM:SS)');
  }

  // ── LEVEL ──
  m = line.match(TOKEN_PATTERNS.LEVEL);
  if (m) {
    token.level = m[1] === 'WARN' ? 'WARNING' : m[1]; // normalize WARN → WARNING
    line = line.slice(m[1].length).trim();
  } else {
    token.errors.push('Missing or unrecognized log level');
  }

  // ── STATUS CODE ──
  m = line.match(TOKEN_PATTERNS.STATUS);
  if (m) {
    token.status = parseInt(m[1], 10);
    line = line.slice(m[1].length).trim();
  }

  // ── IP ADDRESS ── (lexer extracts 4 numbers, semantic check done by validateIP)
  m = line.match(TOKEN_PATTERNS.IP);
  if (m) {
    const rawIP     = m[1];
    const validation = validateIP(rawIP);
    token.ip        = rawIP;
    if (validation.valid) {
      token.ipMeta = { ipClass: validation.ipClass, isPrivate: validation.isPrivate };
    } else {
      token.errors.push(`Invalid IP "${rawIP}": ${validation.reason}`);
    }
    line = line.slice(rawIP.length).trim();
  }

  // ── MESSAGE ── (everything remaining)
  token.message = line || null;

  return token;
}

/**
 * Tokenize an entire log file string.
 * Returns { tokens, stats }
 */
function tokenize(logText) {
  const lines  = logText.split('\n');
  const tokens = [];
  let errorCount = 0;

  lines.forEach((line, idx) => {
    const token = tokenizeLine(line, idx + 1);
    if (token) {
      if (token.errors.length > 0) errorCount++;
      tokens.push(token);
    }
  });

  return {
    tokens,
    stats: {
      totalLines:    lines.length,
      parsedEntries: tokens.length,
      parseErrors:   errorCount,
    },
  };
}

module.exports = { tokenize, validateIP, LOG_LEVELS };