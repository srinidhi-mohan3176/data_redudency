'use strict';

/**
 * Simple in-memory record store.
 * Swap this out for a real database later without touching
 * server.js or dedup.js — they only rely on this module's API.
 */

let records = [];

function getAll() {
  return records;
}

function insert(record) {
  records.push(record);
  return record;
}

function clear() {
  records = [];
}

module.exports = {
  getAll,
  insert,
  clear,
};
