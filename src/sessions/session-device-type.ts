export const SESSION_DEVICE_TYPES = [
  'desktop',
  'mobile',
  'tablet',
  'unknown',
] as const;

export type SessionDeviceType = (typeof SESSION_DEVICE_TYPES)[number];
