import { Module } from '@nestjs/common';
import { DbipGeolocationProvider } from './provider/dbip-geolocation.provider.js';
import { IpGeolocationProvider } from './provider/ip-geolocation.provider.js';

@Module({
  providers: [
    DbipGeolocationProvider,
    {
      provide: IpGeolocationProvider,
      useExisting: DbipGeolocationProvider,
    },
  ],
  exports: [IpGeolocationProvider],
})
export class GeoipModule {}
