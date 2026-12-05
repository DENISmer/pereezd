import { test } from 'node:test';
import assert from 'node:assert/strict';
import { savedTime } from '../lib/util.js';

test('savedTime: минуты и часы с шагом в полчаса', () => {
  assert.equal(savedTime(1), '~1 мин');
  assert.equal(savedTime(40), '~20 мин');
  assert.equal(savedTime(120), '~1 ч');
  assert.equal(savedTime(218), '~2 ч');
  assert.equal(savedTime(300), '~2,5 ч');
});
