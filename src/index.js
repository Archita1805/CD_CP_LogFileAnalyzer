/**
 * LOG FILE ANALYZER & QUERY ENGINE
 * ──────────────────────────────────
 * Public API entry point.
 *
 * Usage:
 *   const LogAnalyzer = require('./src/index');
 *   const analyzer = new LogAnalyzer();
 *   analyzer.loadLog(logText);
 *   const result = analyzer.query('SELECT * WHERE level = "ERROR"');
 *   console.log(result.results);
 */

const { tokenize }         = require('./lexer/logLexer');
const { executeQuery }     = require('./queryEngine');
const { buildFullStats }   = require('./queryEngine');
const { toCSV, toJSON, toReport } = require('./exporter');

class LogAnalyzer {
  constructor() {
    this.tokens    = [];
    this.rawText   = '';
    this.parseStats = null;
  }

  /**
   * Load and tokenize a log string.
   * @param {string} logText
   */
  loadLog(logText) {
    this.rawText = logText;
    const result = tokenize(logText);
    this.tokens    = result.tokens;
    this.parseStats = result.stats;
    return this;
  }

  /**
   * Run a query against the loaded log entries.
   * @param {string} queryStr  mini-SQL query
   * @returns {Object}  { success, results, columns, stats, error? }
   */
  query(queryStr) {
    if (this.tokens.length === 0) {
      return { success: false, error: 'No log data loaded. Call loadLog() first.', results: [], columns: [] };
    }
    const result = executeQuery(queryStr, this.tokens);
    return result;
  }

  /**
   * Get full statistics for the entire loaded dataset.
   */
  fullStats() {
    return buildFullStats(this.tokens);
  }

  /**
   * Export a query result.
   * @param {Object} queryResult  result from query()
   * @param {'csv'|'json'|'report'} format
   */
  export(queryResult, format = 'csv') {
    switch (format.toLowerCase()) {
      case 'csv':    return toCSV(queryResult.results, queryResult.columns);
      case 'json':   return toJSON(queryResult);
      case 'report': return toReport(queryResult);
      default:       throw new Error(`Unknown export format: ${format}`);
    }
  }

  /**
   * Convenience: get all entries with parse errors.
   */
  getParseErrors() {
    return this.tokens.filter(t => t.errors.length > 0);
  }
}

module.exports = LogAnalyzer;