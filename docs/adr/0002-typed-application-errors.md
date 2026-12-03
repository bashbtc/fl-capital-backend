# ADR 0002: Типизированные ошибки приложения

Дата: 24.11.2026. Статус: решение согласовано владельцем; реализация проходит проверку.

## Контекст

Бизнес-сервисы, repositories и файловые adapters создавали Nest HTTP exceptions. Два user services дублировали проверку SQLSTATE 23505; customer transaction wrapper смешивал DB classification с HTTP и переводимым текстом. Catch вокруг user write и audit мог выдать сбой audit за занятый email. Frontend напрямую показывал часть сообщений сервера, включая английский текст validators/регулярных выражений.

## Решение

`ApplicationError` содержит feature-owned typed code, семантический kind и безопасные field issues `{ field, code }`. Ошибка не содержит HTTP status, русских UI messages, SQL, значения полей или исходный cause. Связанные definitions/classes сгруппированы по feature. Program invariants и startup errors не маскируются под business outcomes.

Repositories используют общий PostgreSQL classifier и точный allowlist constraints для конкретной записи. Email conflict распознаётся только вокруг user/customer write; audit failure не классифицируется как email. Неизвестные unique/FK/CHECK failures передаются безопасной границе как server failures. TypeORM transaction остаётся механизмом атомарности; business operation и AuditWriter используют один EntityManager. Новая transaction framework/repository hierarchy не вводится.

HTTP filter выбирает status по kind и выдаёт `statusCode`, `errorCode`, `issues`, optional `requestId`. Известные authentication flow codes сохраняются. Framework guards/pipes остаются HTTP boundary. ValidationPipe преобразует constraint names в semantic issues, исключает targets/values и raw messages. Unknown failure — 500; распознанная недоступность БД — 503. В логи передаются только безопасный code и correlation ID, не caught error object.

Frontend парсит codes/issues, отбрасывает server messages и локализует русский текст через общий catalogue/resolver. Неизвестные коды имеют безопасный fallback. Клиентская валидация формы не заменяет server validation. CLI/фоновые jobs обрабатывают application errors без зависимости от HTTP exception class.

## Последствия

Application tests проверяют typed errors, HTTP tests — wire contract; integration tests сохраняют race/rollback и доказывают различие email conflict и audit unique failure. OpenAPI и frontend types меняются вместе. Схема БД и существующие миграции для этого решения не изменяются.

Серверные тексты больше не являются UI API. Произвольный вызов `error.message` в компоненте не считается обработкой ошибок. Это намеренное изменение контракта internal API, поставляется согласованно с frontend. Прикреплённые файлы, PII protection, audit и MFA/CSRF policies остаются прежними.

План и фактические gates: sibling docs `typed-application-errors-implementation-plan.md`.
