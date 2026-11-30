export const EXPORT_SECTIONS: Record<string, (userId: string) => Promise<Record<string, unknown>[]>> = {};

export const NOT_EXPORTED: Record<string, string> = {};
