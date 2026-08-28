import { assert } from 'chai';
import gplay from '../index.js';

describe('probe', () => {
  it('probe 714', async () => {
    const term = 'instant';
    const light = await gplay.search({ term, num: 25 });
    const detail = await Promise.all(light.map((a) =>
      gplay.app({ appId: a.appId }).then(() => null, (e) => `${a.appId}: ${e.message}`)));
    console.log(`PROBE[${term}] results=${light.length} missingDetail=${JSON.stringify(detail.filter(Boolean))}`);
    const full = await gplay.search({ term, num: 25, fullDetail: true });
    console.log(`PROBE[${term}] fullDetail resolved len=${full.length} partials=${JSON.stringify(full.filter((a) => a.description === undefined).map((a) => a.appId))}`);
    assert.isAbove(full.length, 0);
  }).timeout(120000);
});
