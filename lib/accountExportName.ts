import type { AccountExportDto } from "@/shared/http";

export function accountExportName(data: AccountExportDto): string {
  return `murlan-data-${data.exportedAt.slice(0, 10)}.json`;
}
