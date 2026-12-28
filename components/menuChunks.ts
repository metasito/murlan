import { tableChunk } from "@/components/tableChunk";

/** Of their own because Jest runs no `import()`: a test stands in for the downloads here. */
export const innerChunk = () => import("./screens/innerScreens");
export const rulesChunk = async () => (await import("./RulesScreen")).RulesScreen;
export const settingsChunk = async () => (await innerChunk()).SettingsModal;
export const tutorialChunk = async () => (await tableChunk()).TutorialScreen;
