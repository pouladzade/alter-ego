import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { ZodType } from 'zod';
import { documentSetSchema, documentTypeSchema } from '@alter-ego/shared';
import type { DocumentSet, DocumentType } from '@alter-ego/shared';

/** The shipped document types and sets, validated once at start. */
export interface DocumentCatalog {
  types: DocumentType[];
  sets: DocumentSet[];
  typeById: Map<string, DocumentType>;
  setById: Map<string, DocumentSet>;
}

/** The folder with the shipped document types, found from source and build alike. */
export function findDocumentTypesDir(from: string = __dirname): string {
  return findShipDir(from, 'document-types');
}

/** The folder with the shipped document sets, found from source and build alike. */
export function findDocumentSetsDir(from: string = __dirname): string {
  return findShipDir(from, 'document-sets');
}

function findShipDir(from: string, name: string): string {
  for (let dir = from, i = 0; i < 8; i += 1, dir = dirname(dir)) {
    const candidate = join(dir, name);
    if (existsSync(candidate) && readdirSync(candidate).some((file) => file.endsWith('.json'))) {
      return candidate;
    }
  }
  throw new Error(`cannot find the ${name} directory with the document data`);
}

/**
 * Loads one JSON file per type and per set. An invalid file stops the start
 * with a message that names the file, as the spec requires.
 */
export function loadDocumentCatalog(typesDir: string, setsDir: string): DocumentCatalog {
  const types = loadAll(typesDir, documentTypeSchema, 'document type');
  const sets = loadAll(setsDir, documentSetSchema, 'document set');

  const typeById = new Map<string, DocumentType>();
  for (const type of types) {
    if (typeById.has(type.id)) {
      throw new Error(`duplicate document type id: ${type.id}`);
    }
    typeById.set(type.id, type);
  }

  const setById = new Map<string, DocumentSet>();
  for (const set of sets) {
    if (setById.has(set.id)) {
      throw new Error(`duplicate document set id: ${set.id}`);
    }
    for (const slot of set.slots) {
      for (const typeId of slot.types) {
        if (!typeById.has(typeId)) {
          throw new Error(`invalid document set ${set.id}: unknown type "${typeId}"`);
        }
      }
    }
    setById.set(set.id, set);
  }

  return { types, sets, typeById, setById };
}

function loadAll<T>(dir: string, schema: ZodType<T>, label: string): T[] {
  const files = readdirSync(dir)
    .filter((file) => file.endsWith('.json'))
    .sort();
  const out: T[] = [];
  for (const file of files) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(readFileSync(join(dir, file), 'utf8')) as unknown;
    } catch {
      throw new Error(`invalid ${label} file ${file}: it is not valid JSON`);
    }
    const result = schema.safeParse(parsed);
    if (!result.success) {
      const problems = result.error.issues
        .map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`)
        .join('; ');
      throw new Error(`invalid ${label} file ${file}: ${problems}`);
    }
    out.push(result.data);
  }
  return out;
}
