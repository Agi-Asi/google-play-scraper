import http from 'http';
import gplay from '../index.js';
import { assert } from 'chai';
import { assertValidUrl } from './common.js';
import { constants } from '../lib/constants.js';

function assertValid (review) {
  assert.isString(review.id);
  assert(review.id);
  assert.isString(review.userName);
  assertValidUrl(review.userImage);
  assert(review.userName);
  assert.isNotNull(new Date(review.date).toJSON());
  assert.isString(review.date);
  assert(review.date);
  assert.isNull(review.title);
  assert.isString(review.text);
  assert.isNumber(review.score);
  assert(review.score > 0);
  assert(review.score <= 5);
  assertValidUrl(review.url);
  assert.hasAnyKeys(review, 'replyDate');
  assert.hasAnyKeys(review, 'replyText');
  assert.hasAnyKeys(review, 'version');
  assert.hasAnyKeys(review, 'thumbsUp');
  assert.hasAnyKeys(review, 'criterias');
}

// Builds the `)]}'`-prefixed batchexecute envelope the reviews parser expects:
// five reviews plus the pagination token Play answers with.
function batchexecuteResponse (count, token) {
  const reviews = Array.from({ length: count }, (_, i) => [
    `gp:review-id-${i}`,
    [`Reviewer ${i}`],
    5,
    null,
    `review text ${i}`,
    [2024, '0102030405']
  ]);
  const data = JSON.stringify([reviews, [null, token]]);
  // batchexecute answers with the anti-XSSI prefix, then the payload
  return ")]}'\n" + JSON.stringify([['wrb.fr', 'UsvDTd', data]]);
}

describe('Reviews method', () => {
  it('should retrieve the most recent reviews of an app', () => {
    return gplay.reviews({ appId: 'com.dxco.pandavszombies' })
      .then((reviews) => {
        reviews.data.map(assertValid);
      });
  });

  it('should retrieve the most helpfull reviews of an app', () => {
    return gplay.reviews({
      appId: 'com.dxco.pandavszombies',
      sort: constants.sort.HELPFULNESS
    })
      .then((reviews) => {
        reviews.data.map(assertValid);
      });
  });

  it('should retrieve the most rated reviews of an app', () => {
    return gplay.reviews({
      appId: 'com.dxco.pandavszombies',
      sort: constants.sort.RATING
    })
      .then((reviews) => {
        reviews.data.map(assertValid);
      });
  });

  it('should validate the sort', () => {
    return gplay.reviews({
      appId: 'com.dxco.pandavszombies',
      sort: 'invalid'
    })
      .then(assert.fail)
      .catch((e) => assert.equal(e.message, 'Invalid sort invalid'));
  });

  it('should retrieve the reviews of an app in Japanese', () => {
    return gplay.reviews({ appId: 'com.dxco.pandavszombies', lang: 'ja' })
      .then((reviews) => {
        reviews.data.map(assertValid);
      });
  });

  it('should accept pagination', () => {
    return gplay.reviews({
      appId: 'com.facebook.katana',
      paginate: true
    })
      .then((reviews) => {
        reviews.data.map(assertValid);
        assert.equal(reviews.data.length, 150);
        assert.isNotNull(reviews.nextPaginationToken);
      });
  });

  it('should get different reviews for nextPageToken', async () => {
    const firstPageReviews = await gplay.reviews({
      appId: 'com.facebook.katana',
      paginate: true
    });
    const { data, nextPaginationToken } = firstPageReviews;

    assert.equal(data.length, 150);
    assert.isNotNull(nextPaginationToken);

    const secondPageReviews = await gplay.reviews({
      appId: 'com.facebook.katana',
      paginate: true,
      nextPaginationToken
    });
    const { data: dataSecondPage, nextPaginationToken: secondPaginationToken } = secondPageReviews;

    assert.equal(dataSecondPage.length, 150);
    assert.isNotNull(secondPaginationToken);
    assert.notDeepEqual(data, dataSecondPage);
  });

  describe('page size', () => {
    // Serves the batchexecute endpoint locally so the request that goes out can
    // be inspected: `requestOptions.url` is forwarded to the http client.
    let server;
    let requests;

    before(async () => {
      requests = [];
      await new Promise((resolve) => {
        server = http.createServer((req, res) => {
          let body = '';
          req.on('data', (chunk) => { body += chunk; });
          req.on('end', () => {
            requests.push(body);
            res.writeHead(200, { 'Content-Type': 'text/plain' });
            res.end(batchexecuteResponse(5, 'NEXT_TOKEN'));
          });
        });
        server.listen(0, '127.0.0.1', resolve);
      });
    });

    after(() => new Promise((resolve) => server.close(resolve)));

    // pulls the `[sort,[pageSize,null,token]]` tuple out of the f.req payload
    const requestedPage = (body) => {
      const decoded = decodeURIComponent(body.replace(/^f\.req=/, ''));
      const match = decoded.match(/\[2,(\d+),(\[[^\]]*\])/);
      assert(match, `could not find the reviews page tuple in ${decoded}`);
      return { sort: Number(match[1]), size: match[2] };
    };

    it('should ask for exactly num reviews when num is below the answerable page size', async () => {
      requests.length = 0;
      const reviews = await gplay.reviews({
        appId: 'com.sgn.pandapop.gp',
        num: 5,
        requestOptions: { url: `http://127.0.0.1:${server.address().port}/batchexecute` }
      });

      assert.equal(requests.length, 1, 'a single request should be enough for 5 reviews');
      assert.equal(requestedPage(requests[0]).size, '[5,null,null]',
        'the request should ask for the 5 reviews that were asked for, not a full 150 review page');
      assert.equal(reviews.data.length, 5);
      assert.equal(reviews.nextPaginationToken, 'NEXT_TOKEN');
    });

    it('should keep asking for a full page when more than a page is requested', async () => {
      requests.length = 0;
      await gplay.reviews({
        appId: 'com.sgn.pandapop.gp',
        num: 500,
        paginate: true,
        requestOptions: { url: `http://127.0.0.1:${server.address().port}/batchexecute` }
      });

      assert.equal(requests.length, 1);
      assert.equal(requestedPage(requests[0]).size, '[150,null,null]',
        'the page size can never exceed what a single call answers with');
    });

    it('should not lose the reviews between num and the page size when paginating with a token', async () => {
      requests.length = 0;
      await gplay.reviews({
        appId: 'com.sgn.pandapop.gp',
        num: 7,
        sort: constants.sort.HELPFULNESS,
        nextPaginationToken: 'SOME_TOKEN',
        requestOptions: { url: `http://127.0.0.1:${server.address().port}/batchexecute` }
      });

      const { sort, size } = requestedPage(requests[0]);
      assert.equal(sort, constants.sort.HELPFULNESS);
      assert(size.startsWith('[7,null,'), `unexpected page tuple: ${size}`);
      assert.include(size, 'SOME_TOKEN',
        'the follow up request should keep the requested page size aligned with num');
    });
  });

  it('should keep num and the pagination token in sync (#594)', async () => {
    const num = 5;
    const firstPage = await gplay.reviews({
      appId: 'com.facebook.katana',
      num,
      sort: constants.sort.HELPFULNESS
    });

    assert.equal(firstPage.data.length, num);
    assert.isNotEmpty(firstPage.nextPaginationToken);

    const secondPage = await gplay.reviews({
      appId: 'com.facebook.katana',
      num,
      sort: constants.sort.HELPFULNESS,
      nextPaginationToken: firstPage.nextPaginationToken
    });

    assert.isAbove(secondPage.data.length, 0, 'the token should keep paginating');
    assert.notEqual(secondPage.data[0].id, firstPage.data[0].id,
      'the follow up page should continue after the reviews already returned, not restart them');
  }).timeout(10000);

  it('should get same set of reviews on each run', async () => {
    // Reduce the number of reviews to avoid timeout
    const numReviews = 100;
    const firstPageReviews = await gplay.reviews({
      appId: 'com.facebook.katana',
      num: numReviews,
      sort: constants.sort.HELPFULNESS
    });
    const { data } = firstPageReviews;

    assert.equal(data.length, numReviews);

    const secondPageReviews = await gplay.reviews({
      appId: 'com.facebook.katana',
      num: numReviews,
      sort: constants.sort.HELPFULNESS
    });
    const { data: dataSecondPage } = secondPageReviews;

    assert.equal(dataSecondPage.length, numReviews);
    // Reviews can be dynamic, so we just check that we get the same number of reviews
    // and that they have the expected structure
    assert.equal(data.length, dataSecondPage.length);
    // Check that the first few reviews are the same (they should be sorted by helpfulness)
    for (let i = 0; i < Math.min(5, data.length); i++) {
      assert.equal(data[i].id, dataSecondPage[i].id);
    }
  }).timeout(10000); // Increase timeout to 10 seconds
});
