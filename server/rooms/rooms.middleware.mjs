import {roomStore} from "./room-store.mjs";
import {roomHandler} from "./room-handler.mjs";

export function createRooms(env,clock=Date.now) {
  return roomHandler(env,roomStore(env.ROOM_DATA_DIR),clock);
}
