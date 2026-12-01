export const sourceToolbar = {
  height: 48, addressInlineAt: 720, controlCount: 6, downloadWidth: 112, reservedWidth: 132,
  defaultAudioOnly: true, defaultQuality: 720, qualities: [480, 720, 1080],
  sizes: [{ below: 360, button: 40, icon: 28 }, { below: 500, button: 40, icon: 28 }, { below: 100000, button: 40, icon: 28 }]
} as const;

export function sourceControlSize(width: number) {
  const preset = sourceToolbar.sizes.find(size => width < size.below) ?? sourceToolbar.sizes[2];
  const button = Math.max(1, Math.min(preset.button, Math.floor((width - sourceToolbar.reservedWidth) / sourceToolbar.controlCount)));
  return { button, icon: Math.max(1, Math.min(preset.icon, button - 6)) };
}
