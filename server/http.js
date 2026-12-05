// Small HTTP helpers shared by the API handlers.

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export async function readBody(request, limit) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > limit) throw new HttpError(413, 'Request body too large.');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

export async function readJsonBody(request, limit) {
  const body = await readBody(request, limit);
  try {
    return JSON.parse(body.toString('utf8'));
  } catch {
    throw new HttpError(400, 'Invalid JSON body.');
  }
}

export const isPlainObject = (value) =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export function decodePath(encoded) {
  try {
    return decodeURIComponent(encoded);
  } catch {
    throw new HttpError(400, 'Malformed path.');
  }
}

/** Host name without port, e.g. "localhost:5173" -> "localhost", "[::1]:80" -> "[::1]". */
export function hostName(host = '') {
  const match = /^(\[[^\]]*\]|[^:]*)/.exec(host.trim().toLowerCase());
  return match ? match[1] : '';
}
