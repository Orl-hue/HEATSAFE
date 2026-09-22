// PostgreSQL transaction context for the existing synchronous domain operations.
// No disk mirror/fallback: a missing context in postgres mode is a hard failure.
const { AsyncLocalStorage } = require('node:async_hooks');
const context = new AsyncLocalStorage();
const KEYS = ['state', 'config', 'users', 'auth-limits'];
function storageMode(env = process.env) {
  const mode = env.APP_STORAGE || 'file';
  if (!['file', 'postgres'].includes(mode)) throw new Error('APP_STORAGE must be file or postgres');
  return mode;
}
function current() {
  const value = context.getStore();
  if (!value?.active) throw new Error('PostgreSQL operation requires an active storage transaction');
  return value;
}
function transactionClient() { return context.getStore()?.active ? current().db : null; }
function readDocument(key) {
  if (!KEYS.includes(key) || !Object.hasOwn(current().documents, key)) throw new Error('Required PostgreSQL document is missing');
  return structuredClone(current().documents[key]);
}
function writeDocument(key, value) {
  if (!KEYS.includes(key)) throw new Error('Unsupported storage document');
  const scope = current();
  scope.documents[key] = structuredClone(value);
  scope.dirty.add(key);
}
module.exports = { context, current, transactionClient, storageMode, readDocument, writeDocument, KEYS };
