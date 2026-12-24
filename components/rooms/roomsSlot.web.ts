import { innerChunk } from "@/components/menuChunks";
import { chunk, useChunk } from "@/lib/chunk";

const rooms = chunk(async () => (await innerChunk()).rooms);

export const useRooms = () => useChunk(rooms).loaded;
