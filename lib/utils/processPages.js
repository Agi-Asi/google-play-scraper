import * as R from 'ramda';
import request from '../utils/request.js';
import scriptData from '../utils/scriptData.js';
import appList from '../utils/appList.js';
import { BASE_URL } from '../constants.js';
import appDetails from '../app.js';
import createDebug from 'debug';
const debug = createDebug('google-play-scraper:processPages');

// FIXME this should be its own helper, and live in utils
// FIXME should receive mappings.apps and mappings.token as separate variables
// FIXME opts should be the last element?
// TODO add a good docstring for this one
async function processPages (html, opts, savedApps, mappings) {
  if (R.is(String, html)) {
    html = scriptData.parse(html);
  }

  const processedApps = appList.extract(mappings.apps, html);
  const apps = opts.fullDetail
    ? await processFullDetailApps(processedApps, opts)
    : processedApps;
  const token = R.path(mappings.token, html);

  return checkFinished(opts, [...savedApps, ...apps], token);
}

/**
 * Look up the detail of every app of a list-style result.
 *
 * A result entry whose detail page Google Play does not serve (delisted app,
 * app not available in the requested country, ...) used to reject the whole
 * call with "App not found (404)", taking every other app of the page down
 * with it (#714). Those entries now keep the lighter data scraped from the
 * list/cluster itself, so one unreachable app costs its own detail fields and
 * nothing else. Any other failure (throttled, parser error, ...) is still
 * raised, since silently returning half a result set would hide it.
 */
async function processFullDetailApps (apps, opts) {
  return withFullDetails(apps, (app) => appDetails({
    appId: app.appId,
    lang: opts.lang,
    country: opts.country,
    cache: opts.cache,
    throttle: opts.throttle,
    requestOptions: opts.requestOptions
  }));
}

/**
 * Apply `fetchDetail` to every app in parallel, falling back to the given app
 * entry when the detail lookup answers that the app does not exist.
 */
async function withFullDetails (apps, fetchDetail) {
  return Promise.all(apps.map(async (app) => {
    try {
      return await fetchDetail(app);
    } catch (err) {
      if (!isAppNotFound(err)) throw err;
      debug('Full detail unavailable for %s (%s), keeping the list entry', app.appId, err.message);
      return app;
    }
  }));
}

function isAppNotFound (err) {
  // request() turns a 404 into `Error('App not found (404)')` and keeps the status
  return Boolean(err) && (err.status === 404 || err.statusCode === 404);
}

const REQUEST_MAPPINGS = {
  apps: [0, 0, 0],
  token: [0, 0, 7, 1]
};

function checkFinished (opts, savedApps, nextToken) {
  if (savedApps.length >= opts.num || !nextToken) {
    return savedApps.slice(0, opts.num);
  }

  const body = getBodyForRequests({
    numberOfApps: opts.numberOfApps,
    withToken: nextToken
  });
  const url = `${BASE_URL}/_/PlayStoreUi/data/batchexecute?rpcids=qnKhOb&f.sid=-697906427155521722&bl=boq_playuiserver_20190903.08_p0&hl=${opts.lang}&gl=${opts.country}&authuser&soc-app=121&soc-platform=1&soc-device=1&_reqid=1065213`;

  debug('batchexecute URL: %s', url);
  debug('with body: %s', body);

  const requestOptions = Object.assign({
    url,
    method: 'POST',
    body,
    followRedirect: true,
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8'
    }
  }, opts.requestOptions);

  return request(requestOptions, opts.throttle)
    .then((html) => {
      const input = JSON.parse(html.substring(5));
      const data = JSON.parse(input[0][2]);

      return (data === null)
        ? savedApps
        : processPages(data, opts, savedApps, REQUEST_MAPPINGS);
    });
}

function getBodyForRequests ({
  numberOfApps = 100,
  withToken = '%token%'
}) {
  const body = `f.req=%5B%5B%5B%22qnKhOb%22%2C%22%5B%5Bnull%2C%5B%5B10%2C%5B10%2C${numberOfApps}%5D%5D%2Ctrue%2Cnull%2C%5B96%2C27%2C4%2C8%2C57%2C30%2C110%2C79%2C11%2C16%2C49%2C1%2C3%2C9%2C12%2C104%2C55%2C56%2C51%2C10%2C34%2C77%5D%5D%2Cnull%2C%5C%22${withToken}%5C%22%5D%5D%22%2Cnull%2C%22generic%22%5D%5D%5D`;

  return body;
}

export { processPages, processFullDetailApps, withFullDetails, checkFinished };
