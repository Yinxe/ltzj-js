// `GET /api/zones`: the zone table of `cfg_zone_data`, read from the catalog packaged with
// `@ltzj/protocol`. The example of an endpoint that answers with JSON and touches no network.

import { loadCatalogSync, RELEASE_ZONE } from '@ltzj/protocol';
import { Hono } from 'hono';
import type { Zones } from '../../shared/schemas.ts';

const catalog = loadCatalogSync();

export function zonesRoute(): Hono {
  return new Hono().get('/', (c) =>
    c.json<Zones>({
      releaseZone: RELEASE_ZONE,
      clientVersion: catalog.constants.clientVersion,
      buildVersion: catalog.constants.buildVersion,
      zones: catalog.zones,
    }));
}
