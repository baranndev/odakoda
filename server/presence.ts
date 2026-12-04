/** Bellekte tutulan çevrimiçi durumu: oda -> üye -> soket kimlikleri. */
const rooms = new Map<string, Map<string, Set<string>>>();

export const presence = {
  add(roomId: string, memberId: string, socketId: string) {
    let members = rooms.get(roomId);
    if (!members) rooms.set(roomId, (members = new Map()));
    let sockets = members.get(memberId);
    if (!sockets) members.set(memberId, (sockets = new Set()));
    const wasOnline = sockets.size > 0;
    sockets.add(socketId);
    return !wasOnline;
  },

  remove(roomId: string, memberId: string, socketId: string) {
    const members = rooms.get(roomId);
    const sockets = members?.get(memberId);
    if (!members || !sockets) return false;
    sockets.delete(socketId);
    if (sockets.size === 0) members.delete(memberId);
    if (members.size === 0) rooms.delete(roomId);
    return !members.has(memberId);
  },

  isOnline(roomId: string, memberId: string) {
    return (rooms.get(roomId)?.get(memberId)?.size ?? 0) > 0;
  },

  onlineIds(roomId: string) {
    return new Set(rooms.get(roomId)?.keys() ?? []);
  },

  count(roomId: string) {
    return rooms.get(roomId)?.size ?? 0;
  },

  dropRoom(roomId: string) {
    rooms.delete(roomId);
  },
};
