/* A small stand-in for Google Apps Script, so the real .gs files can run in Node. Test use only. */
const vm = require('vm'), fs = require('fs'), crypto = require('crypto');
const books = {};
class Sheet {
  constructor(name) { this.name = name; this.d = []; this.max = 1000; }
  getName() { return this.name; }
  getLastRow() { let n = this.d.length; while (n && !(this.d[n - 1] || []).some(x => x !== '' && x != null)) n--; return n; }
  getLastColumn() { return Math.max(0, ...this.d.map(r => r.length)); }
  getMaxRows() { return this.max; }
  insertRowsAfter(_, n) { this.max += n; }
  setFrozenRows() {}
  appendRow(r) { this.d[this.getLastRow()] = r.slice(); this.max = Math.max(this.max, this.d.length); }
  deleteRow(r) { this.d.splice(r - 1, 1); this.max--; }
  getDataRange() { return this.getRange(1, 1, Math.max(1, this.getLastRow()), Math.max(1, this.getLastColumn())); }
  getRange(r, c, n = 1, m = 1) {
    if (r < 1 || c < 1 || r + n - 1 > this.max) throw new Error('The coordinates of the range are outside the dimensions of the sheet.');
    const at = (i, j) => { const v = (this.d[r - 1 + i] || [])[c - 1 + j]; return v == null ? '' : v; };
    const put = (i, j, v) => {
      while (this.d.length < r + i) this.d.push([]);
      const row = this.d[r - 1 + i]; while (row.length < c + j) row.push(''); row[c - 1 + j] = v;
    };
    return {
      getValues: () => Array.from({length: n}, (_, i) => Array.from({length: m}, (_, j) => at(i, j))),
      setValues: v => { if (v.length !== n || v.some(x => x.length !== m)) throw new Error('size mismatch'); v.forEach((row, i) => row.forEach((x, j) => put(i, j, x))); },
      setValue: v => put(0, 0, v), setNumberFormats() {},
      clearContent: () => { for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) if (this.d[r - 1 + i]) put(i, j, ''); }
    };
  }
}
class Book {
  constructor(id) { this.id = id; this.s = {}; books[id] = this; }
  getId() { return this.id; }
  getName() { return this.id; }
  getSheets() { return Object.values(this.s); }
  getSheetByName(n) { return this.s[n] || null; }
  insertSheet(n) { return this.s[n] = new Sheet(n); }
}
function load(file, id, props = {}) {
  const book = new Book(id), cache = {}, logs = [];
  const ctx = vm.createContext({
    console, Session: {getScriptTimeZone: () => 'UTC'},
    Logger: {log: m => logs.push(m)},
    LockService: {getScriptLock: () => ({waitLock() {}, releaseLock() {}})},
    PropertiesService: {getScriptProperties: () => ({getProperty: k => props[k] ?? null, setProperty: (k, v) => { props[k] = v; }})},
    CacheService: {getScriptCache: () => ({get: k => cache[k] ?? null, put: (k, v) => { cache[k] = v; }, remove: k => { delete cache[k]; }})},
    ContentService: {MimeType: {JSON: 1}, createTextOutput: t => ({t, setMimeType() { return this; }})},
    SpreadsheetApp: {getActiveSpreadsheet: () => book, openById: k => { if (!books[k]) throw new Error('no sheet ' + k); return books[k]; }},
    Utilities: {
      getUuid: () => crypto.randomUUID(), DigestAlgorithm: {SHA_256: 1}, Charset: {UTF_8: 1},
      computeDigest: (_, s) => [...crypto.createHash('sha256').update(s, 'utf8').digest()].map(b => b > 127 ? b - 256 : b),
      formatDate: d => new Date(d).toISOString().slice(0, 10)
    }
  });
  vm.runInContext(fs.readFileSync(file, 'utf8'), ctx);
  const post = body => JSON.parse(ctx.doPost({postData: {contents: JSON.stringify(body)}}).t);
  return {ctx, book, props, logs, post,
    ok(body) { const r = post(body); if (!r.ok) throw new Error(body.action + ': ' + r.error); return r.data || r; },
    run: name => vm.runInContext(name + '()', ctx)};
}
module.exports = {load, books};
