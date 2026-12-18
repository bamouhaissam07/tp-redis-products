# TP Redis — API Products

API REST Express qui importe les produits de DummyJSON dans MongoDB et utilise Redis comme cache des réponses paginées.

## Technologies

- Node.js 22.9+ et Express
- MongoDB : stockage permanent des produits
- Redis : cache temporaire des réponses
- Docker Compose : démarrage local des deux bases (facultatif si déjà installées)

## Installation sur Windows (PowerShell)

Prérequis : Node.js 22.9+ et Docker Desktop démarré (ou MongoDB et Redis déjà démarrés localement).

Dans un terminal ouvert dans le dossier contenant `package.json` :

```powershell
Copy-Item .env.example .env
docker compose up -d
npm install
npm start
```

Si MongoDB et Redis sont déjà installés, ne pas lancer Docker Compose : adapter les adresses dans `.env`.
Les services Docker sont accessibles uniquement depuis la machine locale. L'API écoute sur le port 3000.

## Endpoints

| Méthode | URL | Description |
| --- | --- | --- |
| GET | /seed/products | Télécharge tous les produits DummyJSON et ajoute uniquement ceux absents de MongoDB |
| GET | /products?limit=10&skip=0 | Récupère une page de produits avec cache Redis |

### 1. Importer les produits

Dans un navigateur ou Postman, appeler :

`http://localhost:3000/seed/products`

La réponse indique `totalSource`, `inserted` et `existing`. Relancer la même URL : normalement `inserted` vaut 0, car l'index unique sur `id` et les opérations d'upsert empêchent les doublons.

### 2. Tester le cache

Appeler deux fois dans les 60 secondes :

`http://localhost:3000/products?limit=5&skip=0`

1. Premier appel (si absent du cache) : `cache: "MISS"`, lecture MongoDB puis stockage dans Redis.
2. Deuxième appel : `cache: "HIT"`, lecture Redis uniquement.

Exemple de structure de réponse (les valeurs réelles dépendent de l'exécution) :

```json
{
  "products": [],
  "total": 0,
  "limit": 5,
  "skip": 0,
  "cache": "MISS",
  "duration": 4.321
}
```

Après l'import, le tableau contient les produits réels et total indique leur nombre. La durée est exprimée en **millisecondes**, mesurée côté serveur à chaque appel (y compris lorsqu'il provient de Redis).

Tester une nouvelle page :

`http://localhost:3000/products?limit=5&skip=5`

`skip=5` ignore les cinq premiers produits et `limit=5` retourne au plus cinq produits. Cette URL possède une clé de cache différente. Par défaut, limit=10 et skip=0.

### 3. Vérifier les données (facultatif)

```powershell
docker compose exec mongo mongosh tp_redis --eval "db.products.countDocuments()"
docker compose exec redis redis-cli --scan --pattern "tp:products:*"
```

## Fonctionnement

1. `/seed/products` utilise DummyJSON avec `limit=0` afin de récupérer tous les produits et les insère par identifiant unique.
2. `/products` cherche une clé construite à partir de l'URL complète (paramètres inclus) dans Redis.
3. Si la clé existe, la réponse est HIT.
4. Sinon, MongoDB récupère les produits triés par id, applique skip et limit, et Redis conserve la réponse pendant 60 secondes (TTL configurable).
5. Quand de nouveaux produits sont importés, la version du cache est incrémentée pour éviter de relire les anciennes réponses.
6. `cache` et `duration` sont calculés à chaque requête ; ils ne sont pas conservés dans le cache.

## Structure

```text
tp-redis/
├── src/
│   ├── server.js       # Configuration Express, MongoDB, Redis et endpoints
│   └── products.js     # Import, pagination et gestion du cache
├── test/
│   └── products.test.js
├── .env.example
├── .gitignore
├── compose.yaml
├── package.json
└── README.md
```

## Tests

```powershell
npm test
```

Les tests unitaires simulent MongoDB, Redis et DummyJSON : import sans doublons, pagination, MISS/HIT, invalidation après import, paramètres invalides.
Ils ne remplacent pas les tests manuels avec les vrais services décrits ci-dessus.

## Dépôt GitHub

Cloner le dépôt :

```powershell
git clone https://github.com/bamouhaissam07/tp-redis-products.git
cd tp-redis-products
```

Suivre ensuite l'installation ci-dessus. Ne jamais publier le fichier .env ni node_modules.

## Arrêter les bases locales

```powershell
docker compose down
```

Les produits restent dans le volume MongoDB.
