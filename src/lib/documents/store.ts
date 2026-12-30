import { stableUuid } from "@/lib/chatgpt-app/material";

/** Server only: how an author's file is filed. The same file in the same book always gets the same row. */
export const documentRowId = (projectId: string, documentId: string) => stableUuid("dscribe:document:v1", `${projectId}\n${documentId}`);

export const tidyFileName = (name: string) =>
  name.replace(/[\u0000-\u001F\u007F\u2028\u2029]+/g, " ").trim().slice(0, 200) || "Your document";
