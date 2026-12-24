/** What home needs to fly into a room. On web it comes with the inner screens, after the first load: until then a room simply opens. */
import { framePictures } from "@/components/parts/Frame";
import { portraitPictures } from "@/components/parts/Portrait";

export { warmInsides } from "@/components/parts/Room";
export { FlyingRoom } from "./FlyingRoom";
export { hasJester } from "./Seats";

/** Every picture a room's things are drawn from. */
export const roomPictures = (): number[] => [...framePictures(), ...portraitPictures()];
