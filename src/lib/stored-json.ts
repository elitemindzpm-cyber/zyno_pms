/** Reads a saved object. Some rows were saved as JSON inside a JSON string, so unwrap until an object comes out. */
export function parseStoredObject<T extends object>(raw: string | null): T {
  try {
    let value: unknown = raw ? JSON.parse(raw) : {};
    while (typeof value === 'string') value = JSON.parse(value);
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as T) : ({} as T);
  } catch {
    return {} as T;
  }
}
