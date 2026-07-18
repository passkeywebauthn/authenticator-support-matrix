#!/usr/bin/env node
/**
 * Zero-dependency validator for data/authenticators.json.
 *
 * Two layers of checking:
 *   1. Structural validation against data/authenticators.schema.json using a
 *      tiny hand-rolled JSON Schema (draft-07 subset) validator. Only the
 *      keywords actually used by our schema are implemented.
 *   2. Referential-integrity checks that a JSON Schema cannot express, e.g.
 *      every per-authenticator feature key references a declared feature, and
 *      that ids are unique.
 *
 * Exits 0 on success, 1 on any validation failure.
 */

import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, "..");
const DATA_PATH = resolve(ROOT, "data/authenticators.json");
const SCHEMA_PATH = resolve(ROOT, "data/authenticators.schema.json");

/* ---------------------------------------------------------------------------
 * Tiny JSON Schema (draft-07 subset) validator
 * Supported keywords: type, enum, const, pattern, minLength, minItems,
 * minProperties, required, properties, additionalProperties, items.
 * ------------------------------------------------------------------------ */

function typeOf(value) {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  return typeof value; // "object" | "string" | "number" | "boolean"
}

function matchesType(value, expected) {
  const actual = typeOf(value);
  if (expected === "integer") return actual === "number" && Number.isInteger(value);
  return actual === expected;
}

function validate(schema, value, path, errors) {
  // type
  if (schema.type !== undefined) {
    const types = Array.isArray(schema.type) ? schema.type : [schema.type];
    if (!types.some((t) => matchesType(value, t))) {
      errors.push(`${path}: expected type ${types.join(" | ")} but got ${typeOf(value)}`);
      return; // further checks are meaningless on a type mismatch
    }
  }

  // enum
  if (schema.enum !== undefined && !schema.enum.includes(value)) {
    errors.push(`${path}: value ${JSON.stringify(value)} is not one of ${JSON.stringify(schema.enum)}`);
  }

  // const
  if (schema.const !== undefined && value !== schema.const) {
    errors.push(`${path}: value ${JSON.stringify(value)} does not equal const ${JSON.stringify(schema.const)}`);
  }

  // string constraints
  if (typeOf(value) === "string") {
    if (schema.minLength !== undefined && value.length < schema.minLength) {
      errors.push(`${path}: string is shorter than minLength ${schema.minLength}`);
    }
    if (schema.pattern !== undefined && !new RegExp(schema.pattern).test(value)) {
      errors.push(`${path}: string ${JSON.stringify(value)} does not match pattern /${schema.pattern}/`);
    }
  }

  // array constraints
  if (typeOf(value) === "array") {
    if (schema.minItems !== undefined && value.length < schema.minItems) {
      errors.push(`${path}: array has ${value.length} items, fewer than minItems ${schema.minItems}`);
    }
    if (schema.items !== undefined) {
      value.forEach((item, i) => validate(schema.items, item, `${path}[${i}]`, errors));
    }
  }

  // object constraints
  if (typeOf(value) === "object") {
    const keys = Object.keys(value);

    if (schema.minProperties !== undefined && keys.length < schema.minProperties) {
      errors.push(`${path}: object has ${keys.length} properties, fewer than minProperties ${schema.minProperties}`);
    }

    if (Array.isArray(schema.required)) {
      for (const req of schema.required) {
        if (!Object.prototype.hasOwnProperty.call(value, req)) {
          errors.push(`${path}: missing required property "${req}"`);
        }
      }
    }

    const props = schema.properties || {};
    for (const key of keys) {
      const childPath = `${path}.${key}`;
      if (Object.prototype.hasOwnProperty.call(props, key)) {
        validate(props[key], value[key], childPath, errors);
      } else if (schema.additionalProperties === false) {
        errors.push(`${childPath}: additional property not allowed`);
      } else if (schema.additionalProperties && typeof schema.additionalProperties === "object") {
        validate(schema.additionalProperties, value[key], childPath, errors);
      }
    }
  }
}

/* ---------------------------------------------------------------------------
 * Referential integrity checks
 * ------------------------------------------------------------------------ */

const ALLOWED_VALUES = ["yes", "no", "partial", "unknown"];

function checkIntegrity(data, errors) {
  if (typeOf(data) !== "object") return; // structural stage already reported this

  const features = Array.isArray(data.features) ? data.features : [];
  const authenticators = Array.isArray(data.authenticators) ? data.authenticators : [];

  // Unique feature ids
  const featureIds = new Set();
  for (const f of features) {
    if (f && typeof f.id === "string") {
      if (featureIds.has(f.id)) errors.push(`features: duplicate feature id "${f.id}"`);
      featureIds.add(f.id);
    }
  }

  // Unique authenticator ids
  const authIds = new Set();
  for (const a of authenticators) {
    if (a && typeof a.id === "string") {
      if (authIds.has(a.id)) errors.push(`authenticators: duplicate authenticator id "${a.id}"`);
      authIds.add(a.id);
    }
  }

  // Every per-authenticator feature key must reference a declared feature id,
  // and its value must be within the allowed enum. Also flag any declared
  // feature the authenticator forgot to rate.
  for (const a of authenticators) {
    if (!a || typeof a.id !== "string" || typeOf(a.features) !== "object") continue;
    const rated = Object.keys(a.features);

    for (const key of rated) {
      if (!featureIds.has(key)) {
        errors.push(`authenticators."${a.id}".features: key "${key}" is not a declared feature id`);
      }
      const entry = a.features[key];
      if (entry && typeof entry.value === "string" && !ALLOWED_VALUES.includes(entry.value)) {
        errors.push(`authenticators."${a.id}".features."${key}": value "${entry.value}" is not one of ${ALLOWED_VALUES.join(", ")}`);
      }
    }

    for (const fid of featureIds) {
      if (!rated.includes(fid)) {
        errors.push(`authenticators."${a.id}".features: missing rating for declared feature "${fid}"`);
      }
    }
  }
}

/* ---------------------------------------------------------------------------
 * Runner
 * ------------------------------------------------------------------------ */

async function readJson(path, label) {
  let text;
  try {
    text = await readFile(path, "utf8");
  } catch (err) {
    throw new Error(`Could not read ${label} at ${path}: ${err.message}`);
  }
  try {
    return JSON.parse(text);
  } catch (err) {
    throw new Error(`${label} is not valid JSON (${path}): ${err.message}`);
  }
}

async function main() {
  let schema, data;
  try {
    [schema, data] = await Promise.all([
      readJson(SCHEMA_PATH, "schema"),
      readJson(DATA_PATH, "data file"),
    ]);
  } catch (err) {
    console.error(`✗ ${err.message}`);
    process.exit(1);
  }

  const errors = [];
  validate(schema, data, "$", errors);
  checkIntegrity(data, errors);

  if (errors.length > 0) {
    console.error(`✗ Validation failed with ${errors.length} error(s):\n`);
    for (const e of errors) console.error(`  • ${e}`);
    console.error("");
    process.exit(1);
  }

  const featureCount = Array.isArray(data.features) ? data.features.length : 0;
  const authCount = Array.isArray(data.authenticators) ? data.authenticators.length : 0;
  console.log(`✓ data/authenticators.json is valid — ${authCount} authenticators × ${featureCount} features.`);
  process.exit(0);
}

main();
