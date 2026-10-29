# Архитектура backend-системы FL Capital

## Статус документа

Это итоговое описание фактически реализованной архитектуры.

При расхождении документа с исполняемыми артефактами источниками истины являются:

1. миграции TypeORM — физическая схема PostgreSQL;
2. сущности, сервисы и репозитории — runtime-поведение и границы модулей;
3. [`openapi.json`](openapi.json) — публичный HTTP-контракт;
4. Nomad- и Ansible-конфигурация репозитория `infra` — DEV-топология;
5. этот документ — объяснение принятых решений и связей между компонентами.

## Архитектурные решения

| Область                 | Решение                                                                                               |
| ----------------------- | ----------------------------------------------------------------------------------------------------- |
| Стиль приложения        | Модульный монолит: один процесс NestJS с явными функциональными модулями                              |
| Основной интерфейс      | JSON over HTTPS, контракт OpenAPI 3                                                                   |
| Основное хранилище      | PostgreSQL 18; схема `auth`; TypeORM без автоматической синхронизации                                 |
| Аутентификация          | Короткоживущий JWT и refresh-токен с ротацией при каждом использовании в host-only `HttpOnly` cookies |
| Авторизация             | Одна роль на пользователя, capabilities в коде, resource-level policies                               |
| Состояние сессий        | PostgreSQL является источником истины при каждом защищённом запросе                                   |
| Категориальные значения | Native PostgreSQL enum для закрытых, редко изменяемых множеств                                        |
| Удаление данных         | Soft-delete через `deleted_at`; runtime-физическое удаление запрещено                                 |
| Очереди                 | Брокер сообщений отсутствует; текущие операции синхронны                                              |
| Кэш                     | Распределённый и доменный кэш отсутствует; решения доступа не кэшируются                              |
| Развёртывание DEV       | Один backend-контейнер в Nomad, PostgreSQL в отдельном Docker Compose, TLS через Traefik              |
| Наблюдаемость           | Структурированные JSON-журналы и опциональные traces/metrics через OpenTelemetry OTLP                 |

Микросервисная декомпозиция на текущем этапе не используется. Реализованные
возможности относятся к одному домену управления пользователями, учётными
данными и сессиями, требуют общих транзакций и развёртываются одной командой.
Отдельные сервисы сейчас увеличили бы число сетевых границ и сценариев
согласованности, не дав независимого масштабирования полезной нагрузки.

## Контекст системы

```mermaid
flowchart LR
  User[Сотрудник back office] -->|HTTPS| Frontend[React frontend<br/>Nginx]
  Frontend -->|JSON over HTTPS<br/>credentials: include| API[FL Capital backend<br/>NestJS]
  API -->|SQL/TLS по настройке| PostgreSQL[(PostgreSQL)]
  API -->|локальное чтение, опционально| GeoIP[(DB-IP City Lite MMDB)]
  API -.->|OTLP/HTTP, опционально| Collector[OpenTelemetry collector]
  Admin[Оператор] -->|CLI bootstrap и deployment| API
```

Frontend обращается к API напрямую. Аутентификационные cookies принадлежат
хосту API, недоступны JavaScript и никогда не возвращаются в JSON. GeoIP
используется только для приблизительного отображения местоположения сессии и не
участвует в принятии решений о доступе.

## Технологический стек

- Node.js 26 и TypeScript со строгой проверкой типов и ESM;
- NestJS 12 на Express;
- TypeORM и PostgreSQL 18.4;
- `@nestjs/authentication` и `@nestjs/authorization`;
- Argon2id из Node.js Crypto для паролей;
- TOTP для второго фактора;
- `@nestjs/swagger` и зафиксированный `openapi.json`;
- Pino для структурированных журналов;
- OpenTelemetry для traces и metrics;
- Vitest, Supertest и Testcontainers для автоматических проверок;
- Docker, Nomad, Traefik и Ansible для DEV-развёртывания.

Версии библиотек фиксируются `package-lock.json`; образы Node.js и PostgreSQL
закреплены в Docker-конфигурации.

## Модульная структура

```mermaid
flowchart TD
  App[AppModule]
  Auth[AuthModule]
  Admin[UserAdministrationModule]
  Access[AccessControlModule]
  Users[UsersModule]
  Sessions[SessionsModule]
  GeoIP[GeoipModule]
  Platform[Config / TypeORM / Throttler / Logger<br/>Authentication / Authorization]

  App --> Auth
  App --> Admin
  App --> Access
  App --> Platform
  Auth --> Users
  Auth --> Sessions
  Admin --> Users
  Admin --> Sessions
  Admin --> Access
  Sessions --> GeoIP
```

| Модуль                         | Ответственность                                                                                   | Основные зависимости                                   |
| ------------------------------ | ------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| `AppModule`                    | Composition root HTTP-приложения, глобальная конфигурация, база данных, логирование и throttling  | Все корневые модули                                    |
| `AuthModule`                   | Вход, refresh, выход, пароли, TOTP, cookies, адаптер authentication framework и retention cleanup | `UsersModule`, `SessionsModule`, PostgreSQL            |
| `UsersModule`                  | Загрузка пользователя и роли, хеширование паролей                                                 | PostgreSQL                                             |
| `UserAdministrationModule`     | Создание пользователя, сброс временного пароля и MFA                                              | `UsersModule`, `SessionsModule`, `AccessControlModule` |
| `SessionsModule`               | Проверка и отзыв сессий, refresh-token families, активность и клиентские данные                   | `GeoipModule`, PostgreSQL                              |
| `AccessControlModule`          | RBAC/capability matrix и resource-level policies                                                  | Текущий `AuthPrincipal`                                |
| `GeoipModule`                  | Изолированный provider приблизительной геолокации IP                                              | Локальная MMDB или unknown-result                      |
| `AdministratorBootstrapModule` | Отдельный composition root CLI для первого администратора                                         | `UsersModule`, PostgreSQL                              |

Конфигурация, OpenAPI и OpenTelemetry являются сквозными техническими
компонентами, а не бизнес-модулями.

### Внутренние слои

- Контроллеры описывают HTTP-контракт, выполняют преобразование DTO и вызывают
  сервисы.
- Сервисы содержат сценарии использования и бизнес-решения.
- Репозитории инкапсулируют запросы с блокировками, SQL, порядок выборки и
  атомарные переходы состояния.
- TypeORM entities отображают схему, но не заменяют миграции.
- Провайдеры и stores адаптируют внешние библиотеки к интерфейсам приложения.

Простые операции с одной сущностью могут использовать TypeORM repository
непосредственно. Операции, от которых зависит решение безопасности или
согласованность нескольких строк, оформляются именованными методами
репозитория.

## Модель данных

Все прикладные таблицы находятся в схеме `auth` и имеют целочисленный surrogate
primary key `<table>_id`. Внешние идентификаторы, например `session_uuid`, не
заменяют внутренние ключи. Все моменты времени хранятся как `timestamptz`.

```mermaid
erDiagram
  ROLE ||--o{ USER : assigns
  USER ||--o{ REFRESH_TOKEN_FAMILY : owns
  USER ||--o{ LOGIN_SESSION : owns
  USER ||--o{ MFA_AUTHENTICATOR : retains
  USER ||--o{ MFA_FAILURE : records
  REFRESH_TOKEN_FAMILY ||--o{ REFRESH_TOKEN : contains
  REFRESH_TOKEN_FAMILY ||--o| LOGIN_SESSION : binds
  LOGIN_SESSION ||--o{ LOGIN_SESSION_ACTIVITY : records

  ROLE {
    int role_id PK
    role_code code UK
    timestamptz deleted_at
  }
  USER {
    int user_id PK
    int role_id FK
    varchar email UK
    user_status status
    int auth_version
    timestamptz deleted_at
  }
  REFRESH_TOKEN_FAMILY {
    int refresh_token_family_id PK
    int user_id FK
    uuid session_uuid UK
    timestamptz revoked_at
    timestamptz expires_at
    timestamptz deleted_at
  }
  REFRESH_TOKEN {
    int refresh_token_id PK
    int refresh_token_family_id FK
    varchar token_hash UK
    timestamptz used_at
    timestamptz deleted_at
  }
  LOGIN_SESSION {
    int login_session_id PK
    int user_id FK
    int refresh_token_family_id FK
    uuid session_uuid UK
    int auth_version
    timestamptz revoked_at
    timestamptz deleted_at
  }
  LOGIN_SESSION_ACTIVITY {
    int login_session_activity_id PK
    int login_session_id FK
    login_session_activity_type activity_type
    timestamptz occurred_at
    timestamptz deleted_at
  }
  MFA_AUTHENTICATOR {
    int mfa_authenticator_id PK
    int user_id FK
    text secret
    boolean confirmed
    bigint last_used_step
    timestamptz deleted_at
  }
  MFA_FAILURE {
    int mfa_failure_id PK
    int user_id FK
    timestamptz failed_at
    timestamptz deleted_at
  }
```

### Назначение таблиц

| Таблица                       | Назначение                                                              |
| ----------------------------- | ----------------------------------------------------------------------- |
| `auth.role`                   | Стабильные роли `administrator` и `user`                                |
| `auth."user"`                 | Учётная запись, password hash, статус и credential epoch `auth_version` |
| `auth.refresh_token_family`   | Общее состояние цепочки вращения refresh-токена одной сессии            |
| `auth.refresh_token`          | Хеши одноразовых вращаемых refresh-токенов                              |
| `auth.login_session`          | Пользовательская сессия, её состояние и последняя сводка о клиенте      |
| `auth.login_session_activity` | История источников входа, access и refresh для сессии                   |
| `auth.mfa_authenticator`      | Зашифрованный активный или ожидающий подтверждения TOTP secret          |
| `auth.mfa_failure`            | Попытки MFA, необходимые для account-level lockout                      |

### Enum-типы

Реализация использует native PostgreSQL enum:

- `auth.user_status`;
- `auth.role_code`;
- `auth.session_revoke_reason`;
- `auth.session_device_type`;
- `auth.authentication_method`;
- `auth.login_session_activity_type`.

Ранее в плане реализации предлагались `varchar` и `CHECK`. Это решение заменено
после уточнения общей политики данных: небольшое закрытое и преимущественно
расширяемое множество хранится как PostgreSQL enum. `CHECK` применяется для
межколоночных инвариантов и допустимой формы массивов. Изменение enum требует
отдельной миграции и синхронного изменения TypeScript, тестов, документации и
OpenAPI.

### Миграции и жизненный цикл

- `synchronize` отключён во всех окружениях;
- схема создаётся и изменяется только миграциями TypeORM;
- миграционный тест выполняет apply, revert и повторный apply;
- таблицы и колонки имеют комментарии PostgreSQL;
- внешние ключи используют `NO ACTION`, каскадное физическое удаление запрещено;
- обычные запросы исключают строки с `deleted_at`;
- `revoked_at`, `expires_at`, `used_at` и `deleted_at` имеют разные значения и
  не подменяют друг друга;
- TOTP secret очищается при выводе аутентификатора из эксплуатации, хотя
  историческая строка сохраняется.

В рабочем окружении роль миграций владеет схемой, а runtime-роль получает только
`USAGE`, `SELECT`, `INSERT`, `UPDATE` и необходимые права на sequences. Runtime
не получает `DELETE` и `TRUNCATE`.

## Аутентификация

### Учетные данные

- Access token — JWT со сроком жизни по умолчанию 10 минут.
- Refresh token — случайный opaque token, одноразовый и вращаемый.
- Оба значения передаются только в cookies `flcapital_access` и
  `flcapital_refresh` с `HttpOnly`, `SameSite=Lax`, `Path=/` и без `Domain`.
- В HTTPS-окружении обязателен `Secure`.
- API не принимает bearer token для пользовательской аутентификации.
- Сырые refresh tokens, пароли, TOTP secrets и cookies не журналируются.

JWT содержит только необходимые claims:

| Claim | Назначение                                                 |
| ----- | ---------------------------------------------------------- |
| `sub` | Идентификатор пользователя                                 |
| `sid` | Публичный UUID login-сессии                                |
| `ver` | Снимок `auth_version`                                      |
| `amr` | Канонический набор методов: `['pwd']` или `['pwd', 'mfa']` |

Роль в JWT не помещается. При каждом защищённом запросе backend проверяет JWT,
а затем загружает актуальные учётную запись, роль, login-сессию,
refresh-token family и `auth_version` из PostgreSQL. Если роль или статус учётной
записи изменены в PostgreSQL, новое значение учитывается при следующем
защищённом запросе. API изменения роли и статуса пользователя в текущей версии
отсутствует.

### Вход и MFA

1. Пароль проверяется Argon2id с нормализацией и dummy verification для
   неизвестного пользователя.
2. Если подтверждённый TOTP уже существует, вход завершается только после
   корректного кода и создаёт `pwd + mfa` сессию с access и refresh cookies.
3. Пользователь без подтверждённого TOTP получает ограниченную `pwd` сессию с
   access cookie, но без refresh cookie.
4. Такая сессия разрешает идентификацию пользователя и enrollment/confirmation
   MFA, но не даёт обычного или административного доступа.
5. Подтверждение MFA инвалидирует существующие credentials и требует нового
   полноценного входа.

Повторное использование уже потраченного refresh token отзывает всё семейство и
связанную login-сессию. Изменение или административный сброс пароля, изменение
MFA и глобальный выход увеличивают `auth_version` и/или отзывают соответствующие
сессии. При административном сбросе пароля или MFA изменение учётных данных и
отзыв сессий выполняются в одной транзакции. Неактивные учётные записи
отклоняются при входе и проверке сессии; API для изменения статуса пользователя
в текущей версии отсутствует.

## Авторизация

Каждый пользователь имеет ровно одну роль. Миграция создаёт роли:

- `administrator` — административное управление пользователями;
- `user` — обычный back-office доступ.

Capabilities принадлежат коду, а не базе данных:

| Capability            | Разрешённая роль |
| --------------------- | ---------------- |
| `user.provision`      | `administrator`  |
| `user.reset-password` | `administrator`  |
| `user.reset-mfa`      | `administrator`  |

Административные capabilities дополнительно требуют полноценной `pwd + mfa`
сессии. Доступ к списку и отзыву сессий ограничен владельцем ресурса. Каждый
контроллерный маршрут должен быть явно объявлен как публичный через `@Public()`
или защищённый через `@Can(...)`; отсутствие декларации считается ошибкой.

Permission-, user-role- и role-permission-таблицы намеренно отсутствуют. Их
следует вводить отдельной миграцией только при появлении настраиваемых прав или
нескольких ролей у одного пользователя.

## HTTP-контракт и интеграции

Канонический контракт хранится в [`openapi.json`](openapi.json). Swagger metadata
на контроллерах является исходником генерации, а `npm run openapi:check`
обнаруживает расхождение зафиксированного файла с кодом.

Основные группы маршрутов:

- `/auth/*` — вход, refresh, выход, пароль и MFA;
- `/sessions/*` — собственные сессии и их активность;
- `/users/*` — административное создание пользователя и сброс credentials;
- `/health/ready` — готовность API и PostgreSQL.

Frontend обязан отправлять запросы с `credentials: 'include'`. CORS разрешает
только точный список frontend origins и credentials. Все unsafe-запросы проходят
origin-based CSRF protection. Глобальный `ValidationPipe` преобразует DTO,
удаляет неизвестные поля и отклоняет лишние значения.

Интерактивная Swagger UI доступна только при явном включении вне production.
В production приложение отказывается запускаться с включённой документацией.

## Согласованность и конкурентный доступ

PostgreSQL обеспечивает согласованность security-sensitive операций:

- транзакции объединяют изменение пользователя, credentials и отзыв сессий;
- pessimistic row locks сериализуют изменения пользователя, семейства токенов и
  login-сессии;
- refresh token расходуется условным update, поэтому только один конкурентный
  запрос может победить;
- advisory locks сериализуют операции, которым нужен прикладной lock вне одной
  строки;
- cleanup workers используют отдельные PostgreSQL advisory locks;
- порядок authentication locks зафиксирован как пользователь → семейство
  refresh-токенов → login-сессия.

Эти блокировки являются механизмом конкурентного доступа к данным. Они не
являются очередью сообщений, кэшем или распределённым mutex-сервисом.

## Фоновые задачи

`SessionCleanupService` и `SessionRetentionRepository` зарегистрированы в
`AuthModule`. Сервис запускает внутри процесса периодическую обработку:

- soft-delete отозванных или истёкших session aggregates после retention period;
- soft-delete устаревших записей неудачных MFA-попыток;
- обработка выполняется ограниченными batch;
- PostgreSQL advisory locks не допускают одновременную работу одинаковых
  cleanup-задач в нескольких процессах;
- ошибка cleanup журналируется и не останавливает аутентификацию.

Обновление локальной DB-IP MMDB выполняется внешним операторским cron/automation,
а не backend-процессом. Установка валидирует файл и атомарно заменяет активную
копию; backend начинает использовать её после перезапуска.

Durable job queue и гарантированная доставка фоновых заданий сейчас не нужны:
текущая периодическая работа повторяема, идемпотентна и координируется через
PostgreSQL.

## Защита HTTP и устойчивость

- `@nestjs/throttler` ограничивает общий поток, sign-in, refresh и MFA setup;
- счётчики throttling находятся в памяти одного backend-процесса;
- CORS и CSRF используют один валидированный allowlist origins;
- security headers устанавливаются на уровне NestJS;
- чувствительные заголовки и поля тела редактируются в Pino;
- параметры конфигурации валидируются до инициализации providers;
- readiness endpoint выполняет `SELECT 1` и не раскрывает конфигурацию;
- GeoIP работает fail-open: ошибка файла даёт неизвестное местоположение, но не
  блокирует аутентификацию.

Локальное throttling-хранилище соответствует текущему DEV-развёртыванию с одним
экземпляром API. Перед постоянным запуском нескольких экземпляров требуется
общее хранилище счётчиков либо внешний rate limiter на доверенной границе.

## Очереди и кэш

### Очереди

RabbitMQ, Kafka, SQS и другие message brokers не входят в текущую архитектуру.
HTTP-сценарии либо возвращают синхронный результат, либо выполняют связанные
изменения одной PostgreSQL-транзакцией. Внутрипроцессные события телеметрии и
периодический cleanup не дают гарантий durable message queue и не описываются
как брокер сообщений.

Брокер следует рассматривать при появлении хотя бы одного требования:

- отправка email или уведомлений вне критического HTTP-пути;
- интеграция с внешней системой с повторными попытками и гарантированной
  доставкой;
- длительные или ресурсоёмкие задания;
- независимое масштабирование producers и consumers.

Для событий, создаваемых вместе с бизнес-данными, потребуется transactional
outbox, чтобы commit PostgreSQL и публикация события не расходились.

### Кэш

Redis, Memcached и другой распределённый доменный кэш отсутствуют. Это
осознанное решение: актуальные роль, статус, `auth_version` и состояние сессии
должны влиять на следующий запрос без окна устаревших данных.

Следующие механизмы не считаются доменным кэшем:

- cache конфигурации NestJS хранит уже провалидированные неизменяемые настройки
  процесса;
- in-memory throttling хранит временные счётчики защиты HTTP;
- DB-IP provider держит локально открытый справочник GeoIP;
- JWT является подписанным credential, но его допустимость всё равно
  подтверждается состоянием PostgreSQL.

Доменный кэш следует добавлять только после измеренного bottleneck. Для данных,
влияющих на безопасность, до внедрения должна быть определена и проверена
политика немедленной инвалидизации.

## Развёртывание

### Локальная разработка

Backend запускается на хосте, PostgreSQL — через `compose.yaml` на
`127.0.0.1:15432`. Опциональный Compose profile `observability` запускает
локальный `grafana/otel-lgtm`. Эти Compose-настройки не являются конфигурацией
рабочего окружения.

### Текущее DEV-окружение

```mermaid
flowchart TB
  Internet[Internet] -->|80 / 443| Traefik[Traefik<br/>systemd, TLS termination]
  Traefik -->|loopback dynamic port| Frontend[Nginx frontend<br/>Nomad service, count 1]
  Traefik -->|loopback dynamic port| Backend[NestJS backend<br/>Nomad service, count 1]
  Backend -->|10.89.0.1:15432| DB[(PostgreSQL 18.4<br/>Docker Compose)]
  Migration[TypeORM migration<br/>Nomad batch job] --> DB
  Backup[systemd backup timer] --> DB
  Operator[Оператор через SSH] --> Nomad[Nomad API<br/>127.0.0.1]
  Nomad --> Frontend
  Nomad --> Backend
```

- Traefik публикует `dev.fortlitecapital.ru` и
  `api.dev.fortlitecapital.ru`, завершает TLS и выполняет service discovery через
  Nomad.
- Backend и frontend работают по одному экземпляру в Nomad bridge network.
- PostgreSQL работает отдельно от Nomad, доступен только через выделенный
  непубличный интерфейс хоста.
- Миграции выполняются отдельным конечным Nomad batch job до обновления API.
- Backend image запускается непривилегированным пользователем Node.js.
- Секреты поступают из Ansible Vault в защищённые env-файлы и монтируются в
  контейнер read-only.
- Nomad проверяет backend через `/health/ready`; deployment требует успешного
  health check.
- PostgreSQL имеет ежедневные локальные backups с семидневным хранением.
  Off-host backup пока не настроен и является известным ограничением DEV.
- Nomad ACL в DEV отключены; API привязан к loopback. SSH-доступ к узлу считается
  привилегированным доступом ко всему кластеру.

Порядок выпуска: проверить приложение → собрать immutable image с commit tag →
передать image на узел → успешно выполнить migration job → назначить runtime
grants → обновить backend → обновить frontend → выполнить smoke tests. Откат
образа допускается только после проверки его совместимости с уже применённой
схемой.

## Наблюдаемость

- Pino пишет структурированные JSON-журналы;
- cookies, authorization headers, passwords, TOTP-коды, tokens и secrets
  редактируются;
- при активном span журнал содержит `trace_id` и `span_id`;
- OpenTelemetry Node SDK экспортирует traces и metrics через OTLP/HTTP при явном
  включении;
- прямой OpenTelemetry logs export отключён;
- service name, version и deployment environment передаются resource attributes;
- приложение корректно завершает NestJS и telemetry SDK по `SIGINT`/`SIGTERM`.

OpenTelemetry collector является опциональной интеграцией приложения. Он не
является обязательной частью текущей DEV-топологии.

## Ограничения и условия развития

| Ограничение сейчас        | Условие изменения                       | Необходимое архитектурное действие                                                 |
| ------------------------- | --------------------------------------- | ---------------------------------------------------------------------------------- |
| Один экземпляр backend    | Горизонтальное масштабирование          | Общее rate-limit storage или внешний limiter; нагрузочная проверка PostgreSQL      |
| Нет брокера               | Durable async integrations              | Выбрать broker, определить retry/DLQ и добавить transactional outbox               |
| Нет доменного кэша        | Измеренный read bottleneck              | Определить владельца данных, TTL и invalidation; не ослаблять immediate revocation |
| Одна роль на пользователя | Несколько ролей или настраиваемые права | Новая модель данных и миграция, а не расширение JWT claims                         |
| Одна PostgreSQL           | Требования HA/DR                        | Репликация, автоматизированный failover и проверяемый off-host restore             |
| Single-node DEV           | Production/HA                           | Отдельный threat model, ACL/identity для orchestrator, multi-node topology         |
| Встроенный cleanup timer  | Тяжёлые фоновые задачи                  | Выделенный worker или scheduler с наблюдаемыми retry и ownership                   |

Микросервис следует выделять только при устойчивой границе владения и данных,
необходимости независимого развёртывания или отдельном профиле масштабирования.
Разделение каталогов NestJS само по себе не является основанием для сетевого
сервиса.

## Проверка архитектурных свойств

Автоматические наборы проверок разделены по ответственности:

- unit tests — решения сервисов, policies и независимых adapters;
- contract tests — OpenAPI и явная декларация доступа маршрутов;
- integration tests — PostgreSQL constraints, transactions, locks и repositories;
- E2E tests — HTTP, cookies, CORS, CSRF, MFA, refresh reuse и authorization;
- migration tests — apply/revert/reapply, физическая схема и комментарии;
- architecture check — запрет runtime hard-delete и cascade deletion;
- configuration check — владение ключами и запрет произвольного чтения env.

Полная локальная проверка выполняется командами:

```bash
npm run format
npm run check
npm run security:check
```

PostgreSQL-наборы используют изолированные контейнеры Testcontainers и не
подключаются к локальной или развёрнутой базе.

## Правила актуализации

Этот документ необходимо обновлять вместе с изменением:

- корневых NestJS modules или направления их зависимостей;
- таблиц, связей, enum и политики удаления;
- authentication claims, cookies, ролей, capabilities и access policies;
- способа фоновой обработки, очередей, кэширования или throttling storage;
- публичных интеграций и протоколов;
- числа экземпляров, ingress, database topology или release procedure.

Изменения только HTTP-схем дополнительно требуют обновления `openapi.json`.
Изменения базы требуют миграции. Исторический implementation plan не заменяет
обновление этого as-built документа.
