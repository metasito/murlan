/**
 * Whether a server log line is only a request that was answered: over nine tenths of what the
 * server says in a browser run. A 4xx or 5xx is not, nor any line this cannot read.
 * @param {string} line
 */
export function routineRequest(line) {
  if (!line.includes('"msg":"request completed"')) return false;
  try {
    const { msg, res } = JSON.parse(line);
    return msg === "request completed" && res.statusCode < 400;
  } catch {
    return false;
  }
}
