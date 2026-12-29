/** Permanent IDs: share links store them. */
export const CONTENT = [
  { id: 'wallpaper-1', name: 'Wallpaper: Dunes' },
  { id: 'wallpaper-2', name: 'Wallpaper: Lagoon' },
  { id: 'wallpaper-3', name: 'Wallpaper: Night' },
  { id: 'code', name: 'Code editor' },
  { id: 'spreadsheet', name: 'Spreadsheet' },
  { id: 'web', name: 'Web page' },
  { id: 'identify', name: 'Identify' },
  { id: 'off', name: 'Off' },
] as const

export const DEFAULT_CONTENT = CONTENT[0].id
export const isContentId = (id: string) => CONTENT.some((c) => c.id === id)
