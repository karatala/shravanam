/** Buttons around Play/Pause in the Android notification and on the lock screen. The system decides how many places it shows. */
export const notificationActions = ["none", "seek-back", "seek-forward", "previous", "next", "bookmark", "repeat", "shuffle", "ab-loop", "stop"] as const;
export type NotificationAction = (typeof notificationActions)[number];
/** Places in the order of the screen: Play/Pause stays between back and forward. */
export const notificationPlaces = ["backSecondary", "back", "forward", "forwardSecondary"] as const;
export type NotificationPlace = (typeof notificationPlaces)[number];
export type NotificationButtons = Record<NotificationPlace, NotificationAction>;
/** Android fills an empty place beside Play/Pause with its own Previous or Next button, so only the outer places can be empty. */
export const canBeEmpty = (place: NotificationPlace) => place === "backSecondary" || place === "forwardSecondary";

export const defaultNotificationButtons: NotificationButtons = { backSecondary: "none", back: "seek-back", forward: "seek-forward", forwardSecondary: "bookmark" };

export function validNotificationButtons(value: unknown): value is NotificationButtons {
  if (!value || typeof value !== "object" || Object.keys(value).length !== notificationPlaces.length) return false;
  const actions = notificationPlaces.map(place => (value as Record<string, unknown>)[place]);
  const used = actions.filter(action => action !== "none");
  return notificationPlaces.every((place, idx) => notificationActions.includes(actions[idx] as NotificationAction) && (actions[idx] !== "none" || canBeEmpty(place))) && new Set(used).size === used.length;
}

/** One action has one place: an action that another place already shows changes places with the new choice. */
export function setNotificationButton(buttons: NotificationButtons, place: NotificationPlace, action: NotificationAction): NotificationButtons {
  const next = { ...buttons, [place]: action };
  const other = action === "none" ? undefined : notificationPlaces.find(name => name !== place && buttons[name] === action);
  if (other) next[other] = buttons[place] !== "none" || canBeEmpty(other) ? buttons[place] : notificationActions.find(name => name !== "none" && !Object.values(next).includes(name))!;
  return next;
}
