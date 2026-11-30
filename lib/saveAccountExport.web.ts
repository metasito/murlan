import { accountExportName } from "@/shared/accountExportName";
import { api } from "./query-client";

export async function saveAccountExport(): Promise<void> {
  const data = await api("GET users/me/export");
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = accountExportName(data);
  document.body.appendChild(link);
  link.click();
  link.remove();
  // After the click has handed the file to the browser; revoking in the same task can cancel it.
  setTimeout(() => URL.revokeObjectURL(url));
}
