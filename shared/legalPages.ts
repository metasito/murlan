/** The public pages a store listing and the app link to, served by the server on its own host. */
export const LEGAL_PAGES = {
  privacy: "/privacy",
  terms: "/terms",
  licences: "/licences",
} as const;

export type LegalPage = keyof typeof LEGAL_PAGES;
