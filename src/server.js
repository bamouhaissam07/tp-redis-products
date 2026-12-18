import express from 'express';
import { MongoClient } from 'mongodb';
import { createClient } from 'redis';
import { createProductService } from './products.js';

const app = express();
const port = Number(process.env.PORT ?? 3000);
const ttl = Number(process.env.CACHE_TTL ?? 60);
const mongo = new MongoClient(process.env.MONGODB_URI ?? 'mongodb://127.0.0.1:27017');
const redis = createClient({ url: process.env.REDIS_URL ?? 'redis://127.0.0.1:6379' });
redis.on('error', error => console.error('Redis :', error.message));

async function start() {
  if (!Number.isInteger(ttl) || ttl <= 0) throw new Error('CACHE_TTL doit être un entier positif.');
  await mongo.connect();
  const collection = mongo.db(process.env.MONGODB_DB ?? 'tp_redis').collection('products');
  await collection.createIndex({ id: 1 }, { unique: true });
  await redis.connect();

  const service = createProductService(collection, redis, { ttl });

  app.get('/seed/products', async (req, res) => {
    res.json(await service.seed());
  });

  app.get('/products', async (req, res) => {
    res.json(await service.list(req.query, req.originalUrl));
  });

  app.use((error, req, res, next) => {
    console.error(error.message);
    res.status(error.status ?? 500).json({ error: error.status === 400 ? error.message : 'Erreur interne du serveur' });
  });

  const server = app.listen(port, '127.0.0.1', () => {
    console.log(`API disponible sur http://localhost:${port}`);
  });

  async function stop() {
    server.close(async () => {
      await Promise.allSettled([mongo.close(), redis.quit()]);
      process.exit(0);
    });
  }
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
}

start().catch(async error => {
  console.error('Démarrage impossible :', error.message);
  await Promise.allSettled([mongo.close(), redis.isOpen ? redis.quit() : Promise.resolve()]);
  process.exit(1);
});
