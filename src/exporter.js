/**
 * EXPORTER - Export query results to CSV or JSON
 */

/**
 * Export results array to CSV string.
 * @param {Array<Object>} results - projected rows
 * @param {Array<string>} columns - column names
 * @returns {string} CSV text
 */
function toCSV(results, columns) {
  if (!results || results.length === 0) return columns.join(',') + '\n';

  const escape = (val) => {
    if (val === null || val === undefined) return '';
    const str = String(val);
    // Wrap in quotes if contains comma, newline, or quote
    if (str.includes(',') || str.includes('\n') || str.includes('"')) {
      return '"' + str.replace(/"/g, '""') + '"';
    }
    return str;
  };

  const header = columns.map(escape).join(',');
  const rows = results.map(row =>
    columns.map(col => escape(row[col])).join(',')
  );

  return [header, ...rows].join('\n');
}

/**
 * Export results and stats to a JSON report string.
 * @param {Object} queryResult - full result from executeQuery
 * @returns {string} pretty-printed JSON
 */
function toJSON(queryResult) {
  const { query, results, columns, stats } = queryResult;
  return JSON.stringify({
    query,
    exportedAt: new Date().toISOString(),
    totalResults: results.length,
    columns,
    stats,
    data: results,
  }, null, 2);
}

/**
 * Generate a text-based summary report.
 */
function toReport(queryResult) {
  const { query, results, stats } = queryResult;
  const lines = [];

  lines.push('='.repeat(60));
  lines.push('LOG ANALYSIS REPORT');
  lines.push('='.repeat(60));
  lines.push(`Query     : ${query}`);
  lines.push(`Generated : ${new Date().toISOString()}`);
  lines.push(`Total Rows: ${results.length}`);
  lines.push('');

  if (stats) {
    lines.push('── Level Breakdown ──────────────────────');
    for (const [lvl, count] of Object.entries(stats.byLevel || {})) {
      lines.push(`  ${lvl.padEnd(10)} ${count}`);
    }
    lines.push('');

    lines.push('── Status Code Breakdown ────────────────');
    for (const [code, count] of Object.entries(stats.byStatus || {})) {
      lines.push(`  ${String(code).padEnd(10)} ${count}`);
    }
    lines.push('');

    if (stats.topIPs && stats.topIPs.length > 0) {
      lines.push('── Top IPs ──────────────────────────────');
      for (const { ip, count } of stats.topIPs) {
        lines.push(`  ${ip.padEnd(18)} ${count} request(s)`);
      }
      lines.push('');
    }

    if (stats.suspiciousIPs && stats.suspiciousIPs.length > 0) {
      lines.push('⚠ SUSPICIOUS IPs (repeated activity) ───');
      for (const { ip, count } of stats.suspiciousIPs) {
        lines.push(`  ${ip.padEnd(18)} ${count} entries`);
      }
      lines.push('');
    }
  }

  lines.push('='.repeat(60));
  return lines.join('\n');
}

module.exports = { toCSV, toJSON, toReport };