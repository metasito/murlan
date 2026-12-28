import { innerChunk } from "@/components/menuChunks";
import { chunk, lineClear, useChunk } from "@/lib/chunk";

const rooms = chunk(async () => {
  // Home asks for them as it mounts, under the opening, and has no use for them until that is over.
  await lineClear();
  return (await innerChunk()).rooms;
});

export const useRooms = () => useChunk(rooms).loaded;
