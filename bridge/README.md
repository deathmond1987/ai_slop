# Steam Calendar Bridge

Удалённый релей для подписки календаря Steam Calendar в Google Calendar.

## Зачем это нужно

Google Calendar не умеет читать `.ics` с localhost или с приватных адресов — ему нужен
публичный HTTPS-URL. Bridge — это маленький stateless-сервис (Node 24, `node:sqlite`,
ноль зависимостей), который:

1. принимает от локального приложения готовый `.ics` (`POST /ingest`, авторизация Bearer-ключом);
2. отдаёт его по публичному HTTPS-адресу (`GET /f/<token>`), который можно добавить в Google Calendar
   как «подписку по URL (ICS)».

Данные хранятся только на удалённой машине (SQLite volume), секреты не логируются.

## API

| Метод | Путь | Описание |
| --- | --- | --- |
| `GET` | `/healthz` | `{"ok":true,"version","feeds","lastIngestAt"}` |
| `POST` | `/ingest` | Bearer-ключ; тело `{"token","ics","generatedAt"}`; сохраняет снапшот `.ics` |
| `DELETE` | `/ingest` | Bearer-ключ; тело `{"token"}`; удаляет фид (отзыв) |
| `GET` | `/f/<token>` | публичная выдача `.ics` (`text/calendar`), ETag/Last-Modified, `no-cache`, `noindex` |

Ограничения: тело ingest ≤ `BRIDGE_MAX_INGEST_BYTES` (по умолчанию 5 MiB); rate-limit на IP
(по умолчанию 60/мин на `/f/`, 30/мин на `/ingest`); фиды older `BRIDGE_FEED_TTL_DAYS` (по умолчанию 60)
автомически удаляются.

## Конфигурация (env)

| Переменная | По умолчанию | Назначение |
| --- | --- | --- |
| `BRIDGE_HOST` | `0.0.0.0` | адрес бинда |
| `BRIDGE_PORT` | `3001` | порт |
| `BRIDGE_DB_PATH` | `/app/data/bridge.sqlite` | путь к SQLite |
| `BRIDGE_INGEST_KEYS` | пусто | Bearer-ключи ingest (через запятую/пробел); хранятся только в виде sha256 в памяти |
| `BRIDGE_VERSION` | `dev` | версия для `/healthz` |
| `BRIDGE_FEED_TTL_DAYS` | `60` | TTL хранимых фидов |
| `BRIDGE_MAX_INGEST_BYTES` | `5242880` | максимум тела ingest |
| `BRIDGE_FEED_RATE_PER_MIN` | `60` | rate-limit `/f/` в минуту на IP |
| `BRIDGE_INGEST_RATE_PER_MIN` | `30` | rate-limit `/ingest` в минуту на IP |

## Локальный запуск

```bash
cd bridge
BRIDGE_INGEST_KEYS=test-key BRIDGE_DB_PATH=./data/bridge.sqlite npm start
curl -s localhost:3001/healthz
```

Тесты (без зависимостей):

```bash
npm --prefix bridge test
```

## Деплой на удалённую машину

Рекомендуемый способ — кнопка «Задеплоить bridge» в приложении (меню подписки на `/calendar`):
приложение само подключится по SSH, запишет `compose.yml`, `Caddyfile`, `.env` (ключ ingest
генерирует и хранит в зашифрованном виде), выполнит `docker compose pull && up -d` и проверит
`https://<домен>/healthz` снаружи. Требуется: docker + docker compose plugin на машине,
домен (например duckdns), направленный на машину, открытые порты 80/443, SSH-доступ по ключу.

Образ публикуется в GHCR: `ghcr.io/<owner>/steam-calendar-bridge` (теги: semver, `latest`).

Ручной вариант:

```bash
cp .env.example .env   # заполнить BRIDGE_DOMAIN и BRIDGE_INGEST_KEYS
docker compose up -d --build          # без TLS, порт 3001 не наружу
docker compose --profile tls up -d   # Caddy + Let's Encrypt на 80/443
```