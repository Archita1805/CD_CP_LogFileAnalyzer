/**
 * QUERY ENGINE - Phase 3: Execute AST against tokenized log entries
 *
 * Evaluates WHERE conditions, projects fields, applies LIMIT.
 * Also produces aggregate statistics.
 */

const { parse, ParseError } = require('./parser');

// ─── Condition evaluator ──────────────────────────────────────────────────────

function getField(entry, field) {
  switch (field) {
    case 'timestamp':   return entry.timestamp;
    case 'date':        return entry.date;
    case 'time':        return entry.time;
    case 'level':       return entry.level;
    case 'status':      return entry.status;
    case 'ip':          return entry.ip;
    case 'message':     return entry.message;
    case 'lineNumber':  return entry.lineNumber;
    default:            return undefined;
  }
}

function applyCondition(entry, cond) {
  const { field, op, value } = cond;
  const entryVal = getField(entry, field);

  // NULL guard
  if (entryVal === null || entryVal === undefined) return false;

  switch (op) {
    case 'PRIVATE':
      return field === 'ip' && entry.ipMeta && entry.ipMeta.isPrivate === true;

    case 'CLASS':
      return field === 'ip' && entry.ipMeta && entry.ipMeta.ipClass === value;

    case 'LIKE':
      return String(entryVal).toLowerCase().includes(String(value).toLowerCase());

    case '=':
      // Numeric or string equality
      if (typeof entryVal === 'number') return entryVal === Number(value);
      return String(entryVal).toLowerCase() === String(value).toLowerCase();

    case '!=':
      if (typeof entryVal === 'number') return entryVal !== Number(value);
      return String(entryVal).toLowerCase() !== String(value).toLowerCase();

    case '>':
      // Timestamps are strings in ISO-ish format – lexicographic compare works
      if (typeof entryVal === 'string') return entryVal > String(value);
      return Number(entryVal) > Number(value);

    case '<':
      if (typeof entryVal === 'string') return entryVal < String(value);
      return Number(entryVal) < Number(value);

    case '>=':
      if (typeof entryVal === 'string') return entryVal >= String(value);
      return Number(entryVal) >= Number(value);

    case '<=':
      if (typeof entryVal === 'string') return entryVal <= String(value);
      return Number(entryVal) <= Number(value);

    default:
      return false;
  }
}

function matchesAll(entry, conditions) {
  return conditions.every(cond => applyCondition(entry, cond));
}

// ─── Field projection ─────────────────────────────────────────────────────────

const ALL_FIELDS = ['lineNumber', 'timestamp', 'level', 'status', 'ip', 'message'];

function projectEntry(entry, fields) {
  const cols = fields.length === 0 ? ALL_FIELDS : fields;
  const result = {};
  for (const f of cols) result[f] = getField(entry, f);
  return result;
}

// ─── Main query executor ──────────────────────────────────────────────────────

function executeQuery(queryStr, tokens) {
  // Parse
  let ast;
  try {
    ast = parse(queryStr);
  } catch (e) {
    return {
      success: false,
      error: e.message,
      results: [],
      columns: [],
      stats: null,
    };
  }

  // Filter
  let results = tokens.filter(entry => matchesAll(entry, ast.where));

  // Limit
  if (ast.limit !== null) {
    results = results.slice(0, ast.limit);
  }

  // Project
  const columns = ast.fields.length > 0 ? ast.fields : ALL_FIELDS;
  const projected = results.map(e => projectEntry(e, ast.fields));

  return {
    success: true,
    ast,
    results: projected,
    rawResults: results,
    columns,
    stats: buildStats(results),
    query: queryStr,
  };
}

// ─── Statistics builder ───────────────────────────────────────────────────────

function buildStats(entries) {
  if (entries.length === 0) {
    return { total: 0, byLevel: {}, byStatus: {}, byIP: {}, ipPatterns: {} };
  }

  const byLevel   = {};
  const byStatus  = {};
  const byIP      = {};
  const ipClasses = {};

  for (const e of entries) {
    if (e.level)  byLevel[e.level]   = (byLevel[e.level]   || 0) + 1;
    if (e.status) byStatus[e.status] = (byStatus[e.status] || 0) + 1;
    if (e.ip) {
      byIP[e.ip] = (byIP[e.ip] || 0) + 1;
      const cls = e.ipMeta ? (e.ipMeta.ipClass || 'Unknown') : 'Unknown';
      ipClasses[cls] = (ipClasses[cls] || 0) + 1;
    }
  }

  // Detect repeated failures (same IP, error entries > 1)
  const suspiciousIPs = Object.entries(byIP)
    .filter(([, count]) => count > 1)
    .map(([ip, count]) => ({ ip, count }))
    .sort((a, b) => b.count - a.count);

  // Top IPs
  const topIPs = Object.entries(byIP)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([ip, count]) => ({ ip, count }));

  return {
    total: entries.length,
    byLevel,
    byStatus,
    byIP,
    topIPs,
    suspiciousIPs,
    ipClasses,
  };
}

// ─── Full log statistics (entire dataset) ────────────────────────────────────

function buildFullStats(tokens) {
  const errors  = tokens.filter(t => t.level === 'ERROR' || t.level === 'CRITICAL' || t.level === 'FATAL');
  const warns   = tokens.filter(t => t.level === 'WARNING');
  const infos   = tokens.filter(t => t.level === 'INFO');

  const stats = buildStats(tokens);
  stats.errors  = errors.length;
  stats.warnings = warns.length;
  stats.infos   = infos.length;

  // Time range
  const timestamps = tokens.map(t => t.timestamp).filter(Boolean).sort();
  stats.timeRange = {
    from: timestamps[0]  || null,
    to:   timestamps[timestamps.length - 1] || null,
  };

  // Pattern detection: same IP, multiple messages
  const ipMessages = {};
  for (const t of tokens) {
    if (!t.ip) continue;
    if (!ipMessages[t.ip]) ipMessages[t.ip] = [];
    ipMessages[t.ip].push(t.message);
  }

  // IPs with varying messages (potential enumeration/attack)
  stats.ipWithMultipleMessages = Object.entries(ipMessages)
    .filter(([, msgs]) => new Set(msgs).size > 1)
    .map(([ip, msgs]) => ({ ip, uniqueMessages: [...new Set(msgs)], total: msgs.length }));

  return stats;
}

module.exports = { executeQuery, buildFullStats, buildStats };