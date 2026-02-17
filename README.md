# okmess

Production-ready мессенджер для домашнего ПК с публикацией через Cloudflare Tunnel (HTTPS/WSS).

## Что реализовано
- Реальный backend: Node.js + Fastify + WebSocket + SQLite (`okmess_server/server.js`)
- Авторизация: регистрация/вход через bcrypt + JWT
- Реальный список пользователей из БД (без фейковых)
- Presence-статусы: online/offline, печатает, записывает голосовое, в звонке
- Сообщения: отправка, редактирование, удаление, delivery-события по WS
- E2EE для текста: RSA обмен + AES-256-GCM шифрование на клиенте
- Аватарки: загрузка, хранение, раздача, обновление у других пользователей
- Файлы: chunk upload, потоковая запись на диск, докачка по chunk index, hash-check при завершении
- Голосовые: MediaRecorder (opus/webm) + upload + воспроизведение
- Emoji picker и отдельная панель стикеров
- WebRTC P2P signaling через WS (без TURN)
- Тёмная/светлая тема с сохранением в `localStorage`
- Desktop сборка через PyInstaller (`okmess.exe`, без консоли)

## Структура проекта
- `okmess_server/`
- `okmess_server/uploads/YYYY/MM/`
- `okmess_server/avatars/`
- `okmess_server/stickers/`
- `okmess_server/database/database.db`
- `okmess_server/logs/server.log`
- `okmess_client/index.html`
- `okmess_client/app.js`

## 1) Запуск backend на домашнем ПК
```powershell
cd "c:\Users\vika_\Downloads\okmess (11)\okmess_server"
copy .env.example .env
npm install
npm start
```
Сервер поднимется на: `http://localhost:5000`

## 2) Публикация через Cloudflare Tunnel (HTTPS)
Установите `cloudflared`, затем выполните:
```powershell
cloudflared tunnel --url http://localhost:5000
```
Вы получите URL вида:
`https://random-name.trycloudflare.com`

Клиенты должны подключаться только к этому HTTPS адресу.

## 3) Запуск клиентской части в браузере
Откройте:
`https://random-name.trycloudflare.com`

Клиент использует:
- REST по HTTPS
- WebSocket по WSS

## 4) Сборка Windows desktop клиента (`okmess.exe`)
Требования:
- Python 3.10+
- `pip install pywebview pyinstaller`
- Edge WebView2 Runtime

Сборка:
```powershell
cd "c:\Users\vika_\Downloads\okmess (11)"
build_exe.bat
```
Результат:
- `dist\okmess.exe`

## 5) Первый запуск desktop клиента
Если клиент запущен в file-режиме, он запросит адрес сервера.
Введите ваш Cloudflare URL, например:
`https://random-name.trycloudflare.com`

Адрес сохраняется в `localStorage`.

## Примечания по production
- Обязательно задайте сильный `OKMESS_JWT_SECRET`.
- Держите tunnel запущенным, пока есть активные пользователи.
- WebRTC без TURN работает только там, где возможен прямой P2P маршрут.
- Большие файлы отправляются chunk-ами; сервер не загружает файл целиком в RAM.
