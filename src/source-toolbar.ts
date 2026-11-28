export const sourceToolbar = { height: 48, defaultAudioOnly: true, defaultQuality: 720, qualities: [480, 720, 1080], sizes: [{ below: 360, button: 26, icon: 19 }, { below: 500, button: 32, icon: 23 }, { below: 100000, button: 40, icon: 28 }] } as const;
export function sourceControlSize(width: number) { return sourceToolbar.sizes.find(size => width < size.below) ?? sourceToolbar.sizes[2]; }
