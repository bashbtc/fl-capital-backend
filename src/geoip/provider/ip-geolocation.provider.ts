export interface IpLocation {
  countryCode: string | null;
  region: string | null;
  city: string | null;
}

export const UNKNOWN_IP_LOCATION: Readonly<IpLocation> = Object.freeze({
  countryCode: null,
  region: null,
  city: null,
});

export abstract class IpGeolocationProvider {
  abstract lookup(ipAddress: string): Promise<IpLocation>;
}
