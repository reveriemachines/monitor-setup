/** Line icons drawn for this app on a 20 × 20 grid. */
const PATHS = {
  undo: 'M7.5 4.5 4 8l3.5 3.5M4.5 8H12a4 4 0 0 1 0 8H8.5',
  redo: 'M12.5 4.5 16 8l-3.5 3.5M15.5 8H8a4 4 0 0 0 0 8h3.5',
  camera: 'M10 2.8 16.4 6.4v7.2L10 17.2 3.6 13.6V6.4zM3.8 6.5 10 10l6.2-3.5M10 10v7',
  snap: 'M4.5 3.5h3.2v6.3a2.3 2.3 0 0 0 4.6 0V3.5h3.2v6.3a5.5 5.5 0 0 1-11 0zM4.5 6.8h3.2M12.3 6.8h3.2',
  ruler: 'M2.8 6.5h14.4v7H2.8zM6 6.5v3M8.7 6.5v2M11.3 6.5v3M14 6.5v2',
  room: 'M3 3h14v14H3zM3 3l4 4M17 3l-4 4M3 17l4-4M17 17l-4-4M7 7h6v6H7z',
  link: 'M8.6 11.4a3 3 0 0 0 4.3 0l2.8-2.8a3 3 0 0 0-4.3-4.3l-1 1M11.4 8.6a3 3 0 0 0-4.3 0l-2.8 2.8a3 3 0 0 0 4.3 4.3l1-1',
  search: 'M9 14.5a5.5 5.5 0 1 0 0-11 5.5 5.5 0 0 0 0 11zM13 13l3.8 3.8',
  chevron: 'M6 8l4 4 4-4',
  back: 'M12 6l-4 4 4 4',
  plus: 'M10 4.5v11M4.5 10h11',
}

export function Icon({ name }: { name: keyof typeof PATHS }) {
  return <svg className={`icon icon-${name}`} viewBox="0 0 20 20" aria-hidden="true"><path d={PATHS[name]} /></svg>
}
