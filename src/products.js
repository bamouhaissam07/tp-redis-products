import { performance } from 'node:perf_hooks';

const SOURCE = 'https://dummyjson.com/products';
const VERSION_KEY = 'tp:products:version';

export function pagination(query) {
  const limit = query.limit ?? '10';
  const skip = query.skip ?? '0';
  if (typeof limit !== 'string' || typeof skip !== 'string' ||
      !/^\d+$/.test(limit) || !/^\d+$/.test(skip) ||
      !Number.isSafeInteger(Number(limit)) || !Number.isSafeInteger(Number(skip)) ||
      Number(limit) < 1) {
    throw Object.assign(new Error('limit doit être un entier positif et skip un entier positif ou nul.'), { status: 400 });
  }
  return { limit: Number(limit), skip: Number(skip) };
}

export function createProductService(collection, redis, { ttl = 60, fetchProducts = fetch } = {}) {
  async function seed() {
    // limit=0 demande tous les produits à DummyJSON.
    const response = await fetchProducts(`${SOURCE}?limit=0`);
    if (!response.ok) throw new Error('Impossible de récupérer les produits DummyJSON.');
    const data = await response.json();
    if (!Array.isArray(data.products) || data.products.length !== data.total) {
      throw new Error('La réponse DummyJSON est incomplète.');
    }

    // Identifiant DummyJSON unique : les produits existants sont conservés.
    const result = data.products.length ? await collection.bulkWrite(
      data.products.map(product => ({
        updateOne: {
          filter: { id: product.id },
          update: { $setOnInsert: product },
          upsert: true
        }
      })),
      { ordered: false }
    ) : { upsertedCount: 0 };

    // Changer la version rend les anciennes clés de cache inutilisables.
    // Les anciennes clés disparaîtront automatiquement après leur TTL.
    if (result.upsertedCount > 0) await redis.incr(VERSION_KEY);
    return {
      message: 'Import terminé',
      totalSource: data.total,
      inserted: result.upsertedCount,
      existing: data.total - result.upsertedCount
    };
  }

  async function list(query, originalUrl) {
    const start = performance.now();
    const { limit, skip } = pagination(query);
    const version = await redis.get(VERSION_KEY) ?? '0';
    const key = `tp:products:${version}:${originalUrl}`;

    // Chercher d'abord l'URL dans Redis.
    const cached = await redis.get(key);
    if (cached !== null) {
      return {
        ...JSON.parse(cached),
        cache: 'HIT',
        duration: Number((performance.now() - start).toFixed(3))
      };
    }

    // Sinon, lire MongoDB puis sauvegarder le résultat dans Redis.
    const products = await collection.find({}, { projection: { _id: 0 } })
      .sort({ id: 1 }).skip(skip).limit(limit).toArray();
    const total = await collection.countDocuments();
    const data = { products, total, limit, skip };
    await redis.setEx(key, ttl, JSON.stringify(data));
    return {
      ...data,
      cache: 'MISS',
      duration: Number((performance.now() - start).toFixed(3))
    };
  }

  return { seed, list };
}
