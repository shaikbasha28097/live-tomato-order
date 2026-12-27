# AI-Powered Smart Delivery & Dispatch Management System

This workspace contains four React applications, one centralized FastAPI backend, SQLAlchemy models, and PostgreSQL/Alembic database configuration.

## Applications

- Customer: `CUSTOMER/FrontEnd`
- Driver: `Delivery patner/FrontEnd`
- Seller: `Seller/FrontEnd`
- Admin: `ADMIN/FrontEnd`
- Backend: `backend`
- Database migrations: `database`

## Run infrastructure

```powershell
docker compose up -d postgres
cd backend
python -m pip install -r requirements.txt
$env:DATABASE_URL="postgresql+psycopg://postgres:postgres@localhost:5432/smart_delivery"
$env:JWT_SECRET="replace-with-a-long-random-secret"
uvicorn main:app --reload
```

API documentation is available at `http://localhost:8000/docs`.

## PostgreSQL database

The live backend is configured for the `Software Engineering backend` PostgreSQL database through `.env`.
The existing `customers` table was preserved and renamed to `legacy_customers`; platform registration data is stored in
the new `users` and `customers` tables, with delivery, seller, product, assignment, OTP and payment records in their
related tables.

## India AI Open Round 2 API

The backend implements the evaluator contract:

- `POST /api/orders` with `Idempotency-Key`
- `POST /api/orders/{id}/status`
- `POST /api/riders/{id}/location`
- `POST /api/riders/{id}/offers/{offerId}/accept`
- `GET /api/riders/{id}/offers`
- `GET /api/orders/{id}`
- `GET /api/orders/{id}/track` as Server-Sent Events
- `POST /api/payments/webhook`
- `POST /api/support/ask`
- `POST /api/support/classify`
- `POST /api/eval/actors`

Enable evaluation actors with `EVAL_ACTORS_ENABLED=1`. The default webhook secret is
`whsec_aiopen_r2_test`.

Order state transitions are `PLACED -> ACCEPTED -> READY -> PICKED_UP -> DELIVERED`.
Cancellation is allowed only from `PLACED`, `ACCEPTED`, or `READY`.

Dispatch runs from an async queue, not inside order HTTP requests. It offers each order to
the nearest available rider for 30 seconds, then reassigns. Acceptances use database
locks and assignment uniqueness rules to prevent double assignment and rider overload.

### Deployment environment

```text
DATABASE_URL=postgresql+psycopg://USER:PASSWORD@HOST:5432/DATABASE
JWT_SECRET=<long-random-secret>
WEBHOOK_SECRET=whsec_aiopen_r2_test
EVAL_ACTORS_ENABLED=1
ALLOWED_ORIGINS=*
```

## Run frontends

Run each frontend in its own terminal:

```powershell
cd CUSTOMER/FrontEnd; npm install; npm run dev
cd Delivery` patner/FrontEnd; npm install; npm run dev
cd Seller/FrontEnd; npm install; npm run dev
cd ADMIN/FrontEnd; npm install; npm run dev
```

## Configuration

Copy `.env.example` to `.env`. Set `DATABASE_URL`, `JWT_SECRET`, `MAPS_API_KEY`, and `ALLOWED_ORIGINS`. Frontends use browser geolocation and speech recognition APIs; both require HTTPS or localhost and user permission.

## Database migrations

```powershell
cd database
alembic upgrade head
```
