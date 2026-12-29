/** Desk top materials. The first is the default, and links leave it out. `swatch` is the color shown in the panel. */
export const TOPS = [
  { id: 'oak', name: 'Oak', swatch: '#cfae84' },
  { id: 'walnut', name: 'Walnut', swatch: '#74503a' },
  { id: 'white', name: 'White', swatch: '#f4f4f2' },
  { id: 'black', name: 'Black', swatch: '#2b2c2f' },
  { id: 'marble', name: 'Marble', swatch: 'linear-gradient(125deg, #efeeec 38%, #a9a9ad 46%, #f3f2f0 54%, #e9e8e6 72%, #bdbdc0 78%, #efeeec 86%)' },
  { id: 'concrete', name: 'Concrete', swatch: '#a9a8a5' },
] as const

export type TopId = (typeof TOPS)[number]['id']
export const isTopId = (id: unknown): id is TopId => TOPS.some((t) => t.id === id)
export const topName = (id: TopId) => TOPS.find((t) => t.id === id)!.name
