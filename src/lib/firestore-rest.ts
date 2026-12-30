import firebaseConfig from '../../firebase-applet-config.json';

type FirestoreValue =
  | { nullValue: null }
  | { booleanValue: boolean }
  | { integerValue: string }
  | { doubleValue: number }
  | { timestampValue: string }
  | { stringValue: string }
  | { arrayValue: { values?: FirestoreValue[] } }
  | { mapValue: { fields?: Record<string, FirestoreValue> } };

export const SERVER_TIMESTAMP_SENTINEL = Symbol('firestore.serverTimestamp');

export interface FirestoreDocumentResult {
  exists: boolean;
  data: Record<string, unknown> | null;
}

export class FirestoreRestError extends Error {
  code: string;
  status: number;

  constructor(message: string, code: string, status: number) {
    super(message);
    this.name = 'FirestoreRestError';
    this.code = code;
    this.status = status;
  }
}

export function encodeFirestoreValue(value: unknown): FirestoreValue {
  if (value === null || value === undefined) {
    return { nullValue: null };
  }
  if (typeof value === 'boolean') {
    return { booleanValue: value };
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      return { nullValue: null };
    }
    if (Number.isInteger(value) && Number.isSafeInteger(value)) {
      return { integerValue: String(value) };
    }
    return { doubleValue: value };
  }
  if (typeof value === 'string') {
    return { stringValue: value };
  }
  if (value instanceof Date) {
    return { timestampValue: value.toISOString() };
  }
  if (Array.isArray(value)) {
    const values = value
      .filter((item) => item !== undefined)
      .map((item) => encodeFirestoreValue(item));
    return { arrayValue: values.length > 0 ? { values } : {} };
  }
  if (typeof value === 'object') {
    const fields: Record<string, FirestoreValue> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v === undefined || v === SERVER_TIMESTAMP_SENTINEL) continue;
      fields[k] = encodeFirestoreValue(v);
    }
    return { mapValue: Object.keys(fields).length > 0 ? { fields } : {} };
  }
  return { stringValue: String(value) };
}

export function decodeFirestoreValue(value: FirestoreValue | undefined): unknown {
  if (!value || typeof value !== 'object') return null;
  if ('nullValue' in value) return null;
  if ('booleanValue' in value) return Boolean(value.booleanValue);
  if ('integerValue' in value) return Number(value.integerValue);
  if ('doubleValue' in value) return Number(value.doubleValue);
  if ('stringValue' in value) return value.stringValue;
  if ('timestampValue' in value) return value.timestampValue;
  if ('arrayValue' in value) {
    const items = value.arrayValue?.values;
    return Array.isArray(items) ? items.map(decodeFirestoreValue) : [];
  }
  if ('mapValue' in value) {
    const result: Record<string, unknown> = {};
    const fields = value.mapValue?.fields;
    if (fields && typeof fields === 'object') {
      for (const [k, v] of Object.entries(fields)) {
        result[k] = decodeFirestoreValue(v);
      }
    }
    return result;
  }
  return null;
}

export function decodeFirestoreFields(
  fields: Record<string, FirestoreValue> | undefined
): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  if (!fields || typeof fields !== 'object') return result;
  for (const [k, v] of Object.entries(fields)) {
    result[k] = decodeFirestoreValue(v);
  }
  return result;
}

function getDatabaseResourcePath(): string {
  const projectId = firebaseConfig.projectId;
  const databaseId = firebaseConfig.firestoreDatabaseId || '(default)';
  return `projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(databaseId)}`;
}

function getDocumentResourceName(segments: string[]): string {
  const encodedPath = segments.map((s) => encodeURIComponent(s)).join('/');
  return `${getDatabaseResourcePath()}/documents/${encodedPath}`;
}

function getFirestoreBaseUrl(): string {
  return `https://firestore.googleapis.com/v1/${getDatabaseResourcePath()}`;
}

function mapGrpcStatusToCode(statusText: string | undefined, httpStatus: number): string {
  const normalized = (statusText || '').toLowerCase();
  if (normalized === 'permission_denied' || httpStatus === 403) return 'permission-denied';
  if (normalized === 'unauthenticated' || httpStatus === 401) return 'unauthenticated';
  if (normalized === 'not_found' || httpStatus === 404) return 'not-found';
  if (normalized === 'unavailable' || httpStatus === 503 || httpStatus === 0) return 'unavailable';
  if (normalized === 'failed_precondition' || httpStatus === 400) return 'failed-precondition';
  return normalized.replace(/_/g, '-') || 'unknown';
}

async function parseErrorResponse(response: Response): Promise<FirestoreRestError> {
  let message = `Firestore request failed (HTTP ${response.status})`;
  let statusText: string | undefined;
  try {
    const body = (await response.json()) as {
      error?: { message?: string; status?: string };
    };
    if (body?.error?.message) message = body.error.message;
    if (body?.error?.status) statusText = body.error.status;
  } catch {
    // Ignore non-JSON error bodies
  }
  return new FirestoreRestError(
    message,
    mapGrpcStatusToCode(statusText, response.status),
    response.status
  );
}

export async function getFirestoreDocument(
  segments: string[],
  idToken?: string | null
): Promise<FirestoreDocumentResult> {
  const url = `https://firestore.googleapis.com/v1/${getDocumentResourceName(segments)}`;
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  if (idToken) {
    headers.Authorization = `Bearer ${idToken}`;
  }

  let response: Response;
  try {
    response = await fetch(url, { method: 'GET', headers });
  } catch (error) {
    throw new FirestoreRestError(
      error instanceof Error
        ? `Network error: ${error.message}`
        : 'Could not reach Cloud Firestore backend: network error',
      'unavailable',
      0
    );
  }

  if (response.status === 404) {
    return { exists: false, data: null };
  }
  if (!response.ok) {
    throw await parseErrorResponse(response);
  }

  const doc = (await response.json()) as {
    fields?: Record<string, FirestoreValue>;
  };
  return {
    exists: true,
    data: decodeFirestoreFields(doc.fields),
  };
}

export async function writeFirestoreDocument(
  segments: string[],
  payload: Record<string, unknown>,
  options: {
    idToken: string;
    mode: 'set' | 'update';
  }
): Promise<void> {
  const docName = getDocumentResourceName(segments);
  const fields: Record<string, FirestoreValue> = {};
  const updateMaskPaths: string[] = [];
  const fieldTransforms: Array<{
    fieldPath: string;
    setToServerValue: 'REQUEST_TIME';
  }> = [];

  for (const [key, value] of Object.entries(payload)) {
    if (value === undefined) continue;
    if (value === SERVER_TIMESTAMP_SENTINEL) {
      fieldTransforms.push({
        fieldPath: key,
        setToServerValue: 'REQUEST_TIME',
      });
      continue;
    }
    fields[key] = encodeFirestoreValue(value);
    if (options.mode === 'update') {
      updateMaskPaths.push(key);
    }
  }

  const writeOp: Record<string, unknown> = {
    update: {
      name: docName,
      fields,
    },
  };

  if (options.mode === 'update') {
    writeOp.updateMask = { fieldPaths: updateMaskPaths };
    writeOp.currentDocument = { exists: true };
  }

  if (fieldTransforms.length > 0) {
    writeOp.updateTransforms = fieldTransforms;
  }

  const url = `${getFirestoreBaseUrl()}/documents:commit`;
  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${options.idToken}`,
      },
      body: JSON.stringify({ writes: [writeOp] }),
    });
  } catch (error) {
    throw new FirestoreRestError(
      error instanceof Error
        ? `Network error: ${error.message}`
        : 'Could not reach Cloud Firestore backend: network error',
      'unavailable',
      0
    );
  }

  if (!response.ok) {
    throw await parseErrorResponse(response);
  }
}

export interface FirestoreWhereClause {
  field: string;
  op: 'EQUAL' | 'GREATER_THAN' | 'LESS_THAN' | 'IN';
  value: unknown;
}

export interface FirestoreQueryDocument {
  id: string;
  data: Record<string, unknown>;
}

/**
 * Executes a bounded structured Firestore REST query (`:runQuery`) with explicit
 * equality filters and a strict document limit so client reads stay predictable.
 */
export async function runFirestoreQuery(
  collectionId: string,
  options: {
    where?: FirestoreWhereClause[];
    orderBy?: { field: string; direction?: 'ASCENDING' | 'DESCENDING' };
    limit?: number;
    idToken?: string | null;
  }
): Promise<FirestoreQueryDocument[]> {
  const safeLimit = Math.max(1, Math.min(100, Math.round(options.limit ?? 30)));
  const structuredQuery: Record<string, unknown> = {
    from: [{ collectionId }],
    limit: safeLimit,
  };

  if (options.where && options.where.length > 0) {
    const filters = options.where.map((clause) => ({
      fieldFilter: {
        field: { fieldPath: clause.field },
        op: clause.op,
        value: encodeFirestoreValue(clause.value),
      },
    }));
    structuredQuery.where =
      filters.length === 1
        ? filters[0]
        : { compositeFilter: { op: 'AND', filters } };
  }

  if (options.orderBy) {
    structuredQuery.orderBy = [
      {
        field: { fieldPath: options.orderBy.field },
        direction: options.orderBy.direction ?? 'DESCENDING',
      },
    ];
  }

  const url = `${getFirestoreBaseUrl()}/documents:runQuery`;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  if (options.idToken) {
    headers.Authorization = `Bearer ${options.idToken}`;
  }

  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify({ structuredQuery }),
    });
  } catch (error) {
    throw new FirestoreRestError(
      error instanceof Error
        ? `Network error: ${error.message}`
        : 'Could not reach Cloud Firestore backend: network error',
      'unavailable',
      0
    );
  }

  if (!response.ok) {
    throw await parseErrorResponse(response);
  }

  const rows = (await response.json()) as Array<{
    document?: {
      name?: string;
      fields?: Record<string, FirestoreValue>;
    };
  }>;

  const docs: FirestoreQueryDocument[] = [];
  for (const row of rows) {
    if (!row?.document?.name) continue;
    const parts = row.document.name.split('/');
    const id = parts[parts.length - 1] ?? '';
    if (!id) continue;
    docs.push({
      id,
      data: decodeFirestoreFields(row.document.fields),
    });
  }
  return docs;
}

export async function deleteFirestoreDocument(
  segments: string[],
  idToken: string
): Promise<void> {
  const url = `https://firestore.googleapis.com/v1/${getDocumentResourceName(segments)}`;
  let response: Response;
  try {
    response = await fetch(url, {
      method: 'DELETE',
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
    });
  } catch (error) {
    throw new FirestoreRestError(
      error instanceof Error
        ? `Network error: ${error.message}`
        : 'Could not reach Cloud Firestore backend: network error',
      'unavailable',
      0
    );
  }

  if (response.status === 404) return;
  if (!response.ok) {
    throw await parseErrorResponse(response);
  }
}

export async function probeFirestoreConnection(): Promise<void> {
  try {
    await getFirestoreDocument(['test', 'connection']);
  } catch (error: unknown) {
    if (
      error instanceof FirestoreRestError &&
      error.code === 'unavailable'
    ) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
