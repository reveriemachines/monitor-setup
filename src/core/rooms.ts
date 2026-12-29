/** Backdrops for the scene. They never affect the layout, so links leave them out. */
export const ROOMS = [
  { id: 'window', name: 'White walls' },
  { id: 'concrete', name: 'Concrete' },
  { id: 'slats', name: 'Wood slats' },
] as const

export type RoomId = (typeof ROOMS)[number]['id']
export const isRoomId = (id: unknown): id is RoomId => ROOMS.some((r) => r.id === id)
