/**
 * True for a request that saves a record. Table reads and previews are also sent as POST, and browser settings (kv)
 * and sign-in calls run in the background: none of those count as a save.
 */
export function isSaveRequest(path: string, method?: string): boolean {
  if (!method || /^(GET|HEAD)$/i.test(method)) return false;
  return !/^\/api\/(kv|auth)\//.test(path) && !/^\/api\/db\/[^/]+\/query$/.test(path) && !/[/-]preview$/.test(path);
}
