/**
 * LEXER - Phase 1: Tokenization of log entries
 *
 * Log Format: YYYY-MM-DD HH:MM:SS LEVEL STATUS IP MESSAGE
 * Example:    2024-01-10 10:22:15 ERROR 500 192.168.1.1 Login failed
 *
 * Token Types:
 *   TIMESTAMP  - YYYY-MM-DD HH:MM:SS (fixed format)
 *   LEVEL      - ERROR | WARNING | INFO | DEBUG | CRITICAL
 *   STATUS     - HTTP status code (100–599)
 *   IP         - IPv4 address (validated per octet in semantic phase)
 *   MESSAGE    - remaining text after IP
 */

const TOKEN_PATTERNS = {
  // Fixed format: YYYY-MM-DD HH:MM:SS
  TIMESTAMP: /^(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2})/,

  // Log level enum
  LEVEL: /^(ERROR|WARNING|WARN|INFO|DEBUG|CRITICAL|FATAL)\b/,

  // HTTP status codes
  STATUS: /^([1-5]\d{2})\b/,

  // IPv4: exactly 4 dot-separated groups (semantic validation happens later)
  IP: /^(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})\b/,
};

const LOG_LEVELS = new Set(['ERROR', 'WARNING', 'WARN', 'INFO', 'DEBUG', 'CRITICAL', 'FATAL']);

/**
 * Validate an IPv4 address semantically:
 *  - Extract 4 octets
 *  - First octet: 1–223 (excludes 0 = unspecified, 224+ = multicast/reserved)
 *  - Other octets: 0–255
 */
function validateIP(ipStr) {
  const octets = ipStr.split('.').map(Number);
  if (octets.length !== 4) return { valid: false, reason: 'Must have exactly 4 octets' };

  const [first, ...rest] = octets;

  // First octet semantic check (class-based heuristic)
  if (first < 1 || first > 223) {
    return { valid: false, reason: `First octet ${first} invalid (must be 1-223)` };
  }

  // Remaining octets
  for (const octet of rest) {
    if (octet < 0 || octet > 255) {
      return { valid: false, reason: `Octet ${octet} out of range (0-255)` };
    }
  }

  // Classify IP
  let ipClass;
  if (first >= 1 && first <= 126)   ipClass = 'A';
  else if (first === 127)            ipClass = 'Loopback';
  else if (first >= 128 && first <= 191) ipClass = 'B';
  else if (first >= 192 && first <= 223) ipClass = 'C';

  const isPrivate = (
    (first === 10) ||
    (first === 172 && octets[1] >= 16 && octets[1] <= 31) ||
    (first === 192 && octets[1] === 168)
  );

  return { valid: true, ipClass, isPrivate };
}

/**
 * Tokenize a single log line into structured fields.
 * Returns null if the line is blank or a comment.
 */
function tokenizeLine(line, lineNumber) {
  const original = line;
  line = line.trim();

  if (!line || line.startsWith('#')) return null;

  const token = {
    lineNumber,
    raw: original,
    timestamp: null,
    level: null,
    status: null,
    ip: null,
    message: null,
    errors: [],        // lexer/semantic errors on this line
    ipMeta: null,      // { ipClass, isPrivate }
  };

  // --- TIMESTAMP ---
  let m = line.match(TOKEN_PATTERNS.TIMESTAMP);
  if (m) {
    token.timestamp = m[1];
    token.date = m[1].split(' ')[0];
    token.time = m[1].split(' ')[1];
    line = line.slice(m[1].length).trim();
  } else {
    token.errors.push('Missing or invalid timestamp (expected YYYY-MM-DD HH:MM:SS)');
  }

  // --- LEVEL ---
  m = line.match(TOKEN_PATTERNS.LEVEL);
  if (m) {
    token.level = m[1] === 'WARN' ? 'WARNING' : m[1]; // normalize WARN → WARNING
    line = line.slice(m[1].length).trim();
  } else {
    token.errors.push('Missing or unrecognized log level');
  }

  // --- STATUS CODE ---
  m = line.match(TOKEN_PATTERNS.STATUS);
  if (m) {
    token.status = parseInt(m[1], 10);
    line = line.slice(m[1].length).trim();
  } else {
    token.status = null; // optional field
  }

  // --- IP ADDRESS (lexer: extract 4-number groups) ---
  m = line.match(TOKEN_PATTERNS.IP);
  if (m) {
    const rawIP = m[1];
    const validation = validateIP(rawIP);
    if (validation.valid) {
      token.ip = rawIP;
      token.ipMeta = { ipClass: validation.ipClass, isPrivate: validation.isPrivate };
    } else {
      token.errors.push(`Invalid IP "${rawIP}": ${validation.reason}`);
      token.ip = rawIP; // keep it but mark error
    }
    line = line.slice(rawIP.length).trim();
  }

  // --- MESSAGE (everything remaining) ---
  token.message = line || null;

  return token;
}

/**
 * Tokenize an entire log string (multi-line).
 * Returns { tokens, stats }
 */
function tokenize(logText) {
  const lines = logText.split('\n');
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
      totalLines: lines.length,
      parsedEntries: tokens.length,
      parseErrors: errorCount,
    },
  };
}

module.exports = { tokenize, validateIP, LOG_LEVELS };