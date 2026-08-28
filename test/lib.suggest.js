import gplay from '../index.js';
import { assert } from 'chai';

describe('Suggest method', () => {
  it('should return five suggestion for a common term', () => gplay.suggest({ term: 'p' })
    .then((results) => {
      assert.equal(results.length, 5, `expected ${results} to have 5 elements`);
      results.map((r) => assert.include(r.toLowerCase(), 'p'));
    }));

  it('should return different results for different languages', () => Promise.all([
    gplay.suggest({ term: 'p' }),
    gplay.suggest({ term: 'p', country: 'fr', lang: 'fr' })
  ])
    .then(([resultsEn, resultsFr]) => {
      assert.notSameOrderedMembers(resultsEn, resultsFr, `expected ${resultsEn} and ${resultsFr} not to be the same`);
    }));

  it('should throw a "term missing" error when the term is not given', () =>
    gplay.suggest({}).then(assert.fail)
      .catch((e) => assert.equal(e.message, 'term missing')));

  it('should throw a "term missing" error when no options are given', () =>
    gplay.suggest().then(assert.fail)
      .catch((e) => assert.equal(e.message, 'term missing')));
});
