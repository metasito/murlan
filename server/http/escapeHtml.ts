/**
 * Every value a server-rendered page interpolates goes through this. Nothing the pages show is
 * written by a player today, but a page that escapes only what it currently needs to is a page
 * that stops escaping the day it grows a column.
 */
export function escapeHtml(value: unknown): string {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
