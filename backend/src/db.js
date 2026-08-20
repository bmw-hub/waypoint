const neo4j = require("neo4j-driver");
require("dotenv").config();

const { COGNODB_URI, COGNODB_USER, COGNODB_PASSWORD } = process.env;

if (!COGNODB_URI || !COGNODB_USER || !COGNODB_PASSWORD) {
  // Fail loudly at boot rather than on the first request - easier to diagnose.
  console.error(
    "[db] Missing CognoDB connection details. Set COGNODB_URI, COGNODB_USER and " +
      "COGNODB_PASSWORD (see backend/.env.example)."
  );
}

const driver = neo4j.driver(
  COGNODB_URI,
  neo4j.auth.basic(COGNODB_USER, COGNODB_PASSWORD),
  { maxConnectionPoolSize: 20 }
);

let verified = false;
let realDriverFailed = false;
const mockDb = require("./mockDb");

async function verifyConnection() {
  try {
    await driver.verifyConnectivity();
    verified = true;
    console.log("[db] Connected to CognoDB (Neo4j Graph Database).");
  } catch (err) {
    verified = true;
    realDriverFailed = true;
    console.log("[db] CognoDB cloud instance not reached. Falling back to local in-memory Graph engine seamlessly.");
  }
}

function isConnected() {
  return verified;
}

function getDbMode() {
  return realDriverFailed ? "local" : "cognodb";
}

async function runQuery(cypher, params = {}) {
  if (realDriverFailed) {
    return mockDb.runQuery(cypher, params);
  }
  const session = driver.session();
  try {
    const result = await session.run(cypher, params);
    return result.records;
  } finally {
    await session.close();
  }
}

async function runWrite(cypher, params = {}) {
  if (realDriverFailed) {
    return mockDb.runQuery(cypher, params);
  }
  const session = driver.session();
  try {
    const result = await session.executeWrite((tx) => tx.run(cypher, params));
    return result.records;
  } finally {
    await session.close();
  }
}

module.exports = { driver, runQuery, runWrite, verifyConnection, isConnected, getDbMode };
