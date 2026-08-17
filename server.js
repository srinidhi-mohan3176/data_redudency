'use strict';

const express = require('express');
const path = require('path');
const { v4: uuidv4 } = require('uuid');
const { classifyRecord } = require('./dedup');
const store = require('./store');

const app = express();
app.use(express.json());

// Serve index.html from the same folder as server.js
app.use(express.static(__dirname));

const PORT = process.env.PORT || 3000;

/**
 * GET /
 * Open the Data Redundancy Removal System frontend.
 */
app.get('/', (_req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

/**
 * POST /records/validate
 */
app.post('/records/validate', (req, res) => {
  const { data, fields } = req.body || {};

  if (!data || typeof data !== 'object') {
    return res.status(400).json({
      error: 'Body must include a "data" object.'
    });
  }

  const existing = store.getAll();

  const result = classifyRecord(
    data,
    existing,
    fields
  );

  return res.json({
    classification: result.classification,
    similarityScore: Number(result.score.toFixed(4)),
    matchedRecordId: result.matchedRecord
      ? result.matchedRecord.id
      : null,
  });
});

/**
 * POST /records
 */
app.post('/records', (req, res) => {
  const {
    data,
    fields,
    forceInsert
  } = req.body || {};

  if (!data || typeof data !== 'object') {
    return res.status(400).json({
      error: 'Body must include a "data" object.'
    });
  }

  const existing = store.getAll();

  const result = classifyRecord(
    data,
    existing,
    fields
  );

  // Exact duplicate
  if (result.classification === 'redundant') {

    return res.status(409).json({
      status: 'rejected',
      reason: 'redundant',
      similarityScore: Number(
        result.score.toFixed(4)
      ),
      matchedRecordId: result.matchedRecord
        ? result.matchedRecord.id
        : null,
      message:
        'Duplicate of an existing record. Not added to the database.',
    });
  }

  // Similar record requiring review
  if (
    result.classification === 'false_positive' &&
    !forceInsert
  ) {

    return res.status(202).json({
      status: 'needs_review',
      reason: 'false_positive',
      similarityScore: Number(
        result.score.toFixed(4)
      ),
      matchedRecordId: result.matchedRecord
        ? result.matchedRecord.id
        : null,
      message:
        'Record is similar enough to an existing entry that it needs manual verification. ' +
        'Resubmit with forceInsert: true after review to append it anyway.',
    });
  }

  // Unique OR manually verified
  const record = {
    id: uuidv4(),
    ...data,
    __hash: result.hash,
    createdAt: new Date().toISOString()
  };

  store.insert(record);

  return res.status(201).json({
    status: 'inserted',

    reason:
      forceInsert &&
      result.classification === 'false_positive'
        ? 'manually_verified'
        : 'unique',

    record,
  });
});

/**
 * GET /records
 */
app.get('/records', (_req, res) => {
  res.json(store.getAll());
});

/**
 * DELETE /records
 */
app.delete('/records', (_req, res) => {
  store.clear();
  res.status(204).end();
});


if (require.main === module) {

  app.listen(PORT, () => {

    console.log(
      `Data Redundancy Removal System listening on port ${PORT}`
    );

  });

}

module.exports = app;
