export const USER_STATUSES = ['active', 'disabled', 'locked'] as const;

export type UserStatus = (typeof USER_STATUSES)[number];
