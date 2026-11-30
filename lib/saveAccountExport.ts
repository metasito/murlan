import { Share } from "react-native";
import type { AccountExportDto } from "@/shared/http";
import { accountExportName } from "./accountExportName";

/** Native has no download folder to write to without a file-system module, so the JSON goes through the share sheet. */
export async function saveAccountExport(data: AccountExportDto): Promise<void> {
  await Share.share({ message: JSON.stringify(data, null, 2), title: accountExportName(data) });
}
