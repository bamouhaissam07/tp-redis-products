import test from 'node:test';
import assert from 'node:assert/strict';
import { createProductService, pagination } from '../src/products.js';

function setup() {
  const data = [];
  const storage = new Map();
  let reads = 0;
  const collection = {
    async bulkWrite(ops) {
      let upsertedCount = 0;
      for (const { updateOne } of ops) {
        if (!data.some(p => p.id === updateOne.filter.id)) {
          data.push(updateOne.update.$setOnInsert);
          upsertedCount++;
        }
      }
      return { upsertedCount };
    },
    find() {
      reads++;
      let offset = 0, max = 10;
      const cursor = {
        sort() { return cursor; },
        skip(n) { offset = n; return cursor; },
        limit(n) { max = n; return cursor; },
        async toArray() { return [...data].sort((a,b) => a.id-b.id).slice(offset, offset + max); }
      };
      return cursor;
    },
    async countDocuments() { return data.length; }
  };
  const redis = {
    async get(key) { return storage.get(key) ?? null; },
    async setEx(key, ttl, value) { assert.equal(ttl, 60); storage.set(key, value); },
    async incr(key) { storage.set(key, String(Number(storage.get(key) ?? 0) + 1)); }
  };
  const source = [{ id: 1, title: 'Produit A' }, { id: 2, title: 'Produit B' }];
  const service = createProductService(collection, redis, {
    fetchProducts: async url => {
      assert.match(url, /limit=0$/);
      return { ok: true, async json() { return { products: source, total: source.length }; } };
    }
  });
  return { service, getReads: () => reads };
}

test('import sans doublons', async () => {
  const { service } = setup();
  assert.equal((await service.seed()).inserted, 2);
  assert.equal((await service.seed()).inserted, 0);
});

test('MISS puis HIT, avec durée et pagination indépendante', async () => {
  const {service, getReads} = setup();
  await service.seed();
  const q = { limit: '1', skip: '0' };
  const url = '/products?limit=1&skip=0';
  const first = await service.list(q, url);
  const second = await service.list(q, url);
  assert.equal(first.cache, 'MISS');
  assert.equal(second.cache, 'HIT');
  assert.equal(getReads(), 1);
  assert.deepEqual(first.products, second.products);
  assert.ok(first.duration >= 0 && second.duration >= 0);
  const third = await service.list({ limit: '1', skip: '1' }, '/products?limit=1&skip=1');
  assert.equal(third.cache, 'MISS');
  assert.equal(third.products[0].id, 2);
});

test('import invalide le cache précédent', async () => {
  const {service} = setup();
  assert.equal((await service.list({}, '/products')).total, 0);
  await service.seed();
  const result = await service.list({}, '/products');
  assert.equal(result.cache, 'MISS');
  assert.equal(result.total, 2);
});

test('paramètres de pagination invalides', () => {
  assert.throws(() => pagination({ limit: '0' }), { status: 400 });
  assert.throws(() => pagination({ skip: '-1' }), { status: 400 });
  assert.throws(() => pagination({ limit: 'abc' }), { status: 400 });
  assert.deepEqual(pagination({}), { limit: 10, skip: 0 });
});
