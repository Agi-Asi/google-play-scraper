import { assert } from 'chai';
import { withFullDetails } from '../lib/utils/processPages.js';

const appNotFound = (appId) => {
  // this is what lib/utils/request.js throws for a page that Play does not serve
  const err = Error('App not found (404)');
  err.status = 404;
  return err;
};

const entries = [
  { appId: 'a.first', title: 'First', free: true },
  { appId: 'a.second', title: 'Second', free: true },
  { appId: 'a.third', title: 'Third', free: false }
];

describe('processPages withFullDetails', () => {
  it('should keep the list entry of an app whose detail page is a 404', () => {
    const fetchDetail = (app) => app.appId === 'a.second'
      ? Promise.reject(appNotFound(app.appId))
      : Promise.resolve({ ...app, score: 4.2, description: `detail of ${app.appId}` });

    return withFullDetails(entries, fetchDetail).then((apps) => {
      assert.deepEqual(apps.map((app) => app.appId), ['a.first', 'a.second', 'a.third']);
      assert.equal(apps[0].description, 'detail of a.first');
      assert.equal(apps[2].description, 'detail of a.third');
      // the unreachable app keeps what the list/cluster gave us, instead of
      // taking the whole page down with it (#714)
      assert.deepEqual(apps[1], entries[1]);
    });
  });

  it('should not reject a page because of a single missing app', async () => {
    const onlyMissing = [{ appId: 'a.gone', title: 'Gone' }];
    const apps = await withFullDetails(onlyMissing, () => Promise.reject(appNotFound('a.gone')));
    assert.deepEqual(apps, onlyMissing);
  });

  it('should resolve the details of every app when all of them are available', () => {
    const apps = entries.map((app) => ({ ...app, full: true }));
    return withFullDetails(entries, (app) => Promise.resolve(apps.find((a) => a.appId === app.appId)))
      .then((result) => {
        assert.deepEqual(result, apps);
        result.forEach((app) => assert.isTrue(app.full));
      });
  });

  it('should still raise errors that are not a missing app', () => {
    const fetchDetail = (app) => app.appId === 'a.second'
      ? Promise.reject(Error('Error requesting Google Play:socket hang up'))
      : Promise.resolve(app);

    return withFullDetails(entries, fetchDetail).then(assert.fail)
      .catch((err) => {
        assert.equal(err.message, 'Error requesting Google Play:socket hang up');
      });
  });

  it('should treat a 404 coming from the http layer as a missing app', () => {
    const httpError = Error('Response code 404 (Not Found)');
    httpError.statusCode = 404;

    return withFullDetails(entries, (app) => app.appId === 'a.third'
      ? Promise.reject(httpError)
      : Promise.resolve(app))
      .then((apps) => assert.deepEqual(apps[2], entries[2]));
  });
});
