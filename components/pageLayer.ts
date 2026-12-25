import { createContext } from "react";

/** Whether a page stands in a modal of its own (components/PageRoom.tsx): what it lies over stays drawn under it. */
export const InPageModal = createContext(false);
