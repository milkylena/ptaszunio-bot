<p align="center">
  <img src=".github/assets/banner.png" alt="Ptaszunio" width="100%">
</p>

<p align="center">
  <img src="https://img.shields.io/badge/discord.js-v14-8b5cf6?style=for-the-badge&labelColor=0b0a14&logo=discord&logoColor=white" alt="discord.js v14">
  <img src="https://img.shields.io/badge/node-%E2%89%A5%2020-6c8cff?style=for-the-badge&labelColor=0b0a14&logo=nodedotjs&logoColor=white" alt="node 20+">
  <img src="https://img.shields.io/badge/mysql-8-38bdf8?style=for-the-badge&labelColor=0b0a14&logo=mysql&logoColor=white" alt="mysql">
  <img src="https://img.shields.io/badge/panel-express%20%2B%20ejs-a78bfa?style=for-the-badge&labelColor=0b0a14" alt="express + ejs">
  <img src="https://img.shields.io/badge/kod-MIT-c084fc?style=for-the-badge&labelColor=0b0a14" alt="MIT">
</p>

<p align="center">
  <b>Polski bot Discord do reklamowania serwerów, moderacji i zabawy, z pełnym panelem WWW.</b><br>
  <sub>To publiczna wersja starego Ptaszunia. Weź go, postaw u siebie, zmień pod siebie.</sub>
</p>

<br>

<p align="center">
  <img src=".github/assets/home.png" alt="Strona główna" width="860">
</p>

## 🐦 Co potrafi

| | moduł | |
|:-:|---|---|
| 📣 | **Reklamy i katalog** | automatyczne reklamy serwerów i botów, katalog na stronie z wyszukiwarką, kategoriami i rankingiem |
| 🗳️ | **Głosy i bumpy** | `/głosuj`, ranking TOP, przypomnienia o bumpach (Disboard, DZIK, Muzes i własny system głosów) |
| 🛡️ | **Ochrona** | anti-raid z wykrywaniem masowych banów, kicków, spamu wzmiankami i zmian kanałów, weryfikacja, globalne bany, akceptacja akcji moderacyjnych |
| 🎵 | **Muzyka** | DisTube z YouTube, Spotify, SoundCloud i Deezer, kolejka sterowana z panelu |
| 🎮 | **Aktywności** | „Czy osoba poniżej”, pytanie dnia, to czy to, liczenie, ostatnia litera, dokończ zdanie, ciekawostki |
| 🤖 | **AI** | czat z botem (Groq), generowanie obrazów, opcjonalny model lokalny do aktywności (Ollama) |
| 📈 | **Poziomy i statystyki** | XP za pisanie i głos, rankingi, odznaki, profile, codzienne wykresy aktywności |
| 🎫 | **Tickety i propozycje** | panele ticketów, transkrypty, propozycje z głosowaniem, partnerstwa |
| 🧩 | **Kreatory wiadomości** | wizualny kreator embedów i Components V2 z podglądem na żywo |
| 🎉 | **4fun** | memy, ship, 8ball, tłumacz, przeróbki avatarów, ankiety, konkursy |
| 👤 | **Bio** | publiczne profile użytkowników z linkami, księgą gości i statusem na żywo |

## 🖥️ Panel

Prawie wszystko ustawia się w przeglądarce. Logowanie przez Discord, potem wybierasz serwer i masz każdy moduł jako osobny kafelek.

<p align="center">
  <img src=".github/assets/dashboard.png" alt="Panel ustawień" width="860">
</p>

<table>
  <tr>
    <td><img src=".github/assets/catalog.png" alt="Katalog"></td>
    <td><img src=".github/assets/embed-builder.png" alt="Kreator embedów"></td>
  </tr>
  <tr>
    <td align="center"><sub>katalog serwerów i botów</sub></td>
    <td align="center"><sub>kreator embedów z podglądem</sub></td>
  </tr>
</table>

<p align="center">
  <img src=".github/assets/phone-home.png" alt="Telefon: strona główna" width="260">
  &nbsp;&nbsp;
  <img src=".github/assets/phone-dashboard.png" alt="Telefon: panel" width="260">
</p>

## ⚡ Szybki start

### Czego potrzebujesz

* **Node.js 20 lub nowszy** (testowane na 22)
* **MySQL 8** albo MariaDB 10.6+
* aplikacji bota na [Discord Developer Portal](https://discord.com/developers/applications) z włączonymi intentami **Server Members** i **Message Content**
* na Linuksie paczek do kompilacji `canvas` i `opus`:

```bash
sudo apt install build-essential python3 libcairo2-dev libpango1.0-dev libjpeg-dev libgif-dev librsvg2-dev
```

### Instalacja

```bash
git clone https://github.com/<twoj-nick>/ptaszunio-bot.git
cd ptaszunio-bot
npm ci
cp .env.example .env
```

### Baza danych

```sql
CREATE DATABASE ptaszunio CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER 'ptaszunio'@'localhost' IDENTIFIED BY 'mocne-haslo';
GRANT ALL PRIVILEGES ON ptaszunio.* TO 'ptaszunio'@'localhost';
```

Tabele tworzą się same przy pierwszym starcie z `migrations/mysql_schema.sql`. Możesz je też założyć ręcznie:

```bash
node tools/migrate_mysql.js
```

### Minimalny `.env`

```ini
DISCORD_BOT_TOKEN=token-bota
DISCORD_CLIENT_ID=id-aplikacji
DISCORD_CLIENT_SECRET=sekret-oauth
DISCORD_CALLBACK_URL=http://localhost:38765/auth/discord/callback
CLIENT_ID=id-aplikacji

OWNER_IDS=twoje-discord-id

MYSQL_HOST=127.0.0.1
MYSQL_USER=ptaszunio
MYSQL_PASSWORD=mocne-haslo
MYSQL_DATABASE=ptaszunio

WEB_WWW_URL=http://localhost:38765
SESSION_SECRET=dlugi-losowy-ciag-znakow
```

W Developer Portalu, w zakładce **OAuth2 → Redirects**, dodaj ten sam adres co w `DISCORD_CALLBACK_URL`.

### Start

```bash
npm start
```

Bot wstaje w shardach, a panel jest pod `http://localhost:38765`. Na produkcji najlepiej odpalić go przez `pm2` i wystawić panel za reverse proxy (nginx, Caddy) z HTTPS.

```bash
pm2 start app.js --name ptaszunio
```

## ⚙️ Konfiguracja

Wszystko, co było kiedyś wpisane na sztywno (adresy strony, ID serwera wsparcia, kanały, role, zespół), siedzi teraz w `.env` i jest czytane przez [`config/instance.js`](config/instance.js). Pełna lista z opisem grup jest w [`.env.example`](.env.example). Puste pole zwykle oznacza, że dana funkcja jest wyłączona.

| zmienna | do czego |
|---|---|
| `WEB_WWW_URL` | publiczny adres panelu. Z niego budowane są wszystkie linki w bocie i na stronie |
| `OWNER_IDS` | ID właścicieli bota, po przecinku. Dostęp do komend deweloperskich i panelu admina |
| `TEAM_MEMBERS` | zespół pokazywany w `/bot info` i na `/team`, np. `123:Zarząd,456:Support` |
| `SUPPORT_SERVER_ID` | Twój serwer wsparcia: odznaki, rola reklamowa, moderacja AI |
| `SUPPORT_INVITE_URL` | zaproszenie na serwer wsparcia, używane w przyciskach |
| `DONATE_URL` | link „Wesprzyj projekt”. Domyślnie strona `/premium` |
| `*_CHANNEL_ID` | kanały na logi, statystyki, głosy, tickety, podania, ankiety |
| `GROQ_API_KEY` | czat AI i moderacja AI. Bez klucza te funkcje się wyłączają |
| `AI_GENERATE_URL` | endpoint w stylu Ollama do generowania pytań w aktywnościach |
| `SECURITY_ALERTS_WEBHOOK_URL` | webhook na alerty bezpieczeństwa panelu |

### Teksty i emoji

Treści odpowiedzi komend są w [`config/command-messages.json`](config/command-messages.json), a emoji w [`config/command-emojis.json`](config/command-emojis.json). W tekstach działają placeholdery, np. `{{site.site}}`, `{{site.support}}`, `{{site.invite}}`, `{{site.vote}}`, `{{site.donate}}`, które same podstawiają adresy z `.env`. Właściciel może też edytować te pliki prosto z panelu, z hot-reloadem.

Emoji w plikach to custom emoji z oryginalnego serwera. Na swoim bocie wgraj własne (np. jako emoji aplikacji) i podmień ID w `command-emojis.json`, inaczej Discord pokaże sam tekst `:nazwa:`.

### Logo i grafiki

Logo i maskotka nie są objęte licencją MIT (zobacz [LICENSE-ASSETS.md](LICENSE-ASSETS.md)). Jeśli stawiasz bota u siebie, podmień `views/Ptak.png`, `views/Ptaszunio.gif`, `views/Ptaszunio.ico` i oba pliki `banner.png` na własne. Ustaw też własne `PREMIUM_AVATAR_URL` i `PREMIUM_BANNER_URL` oraz obrazek `heroImageUrl` w `config/command-messages.json`.

### Regulamin i polityka prywatności

`views/terms.ejs` i `views/privacy.ejs` to dokumenty oryginalnej usługi. Jeśli wystawiasz bota publicznie, przepisz je pod siebie.

## 🗂️ Struktura

```
ptaszunio-bot/
├── app.js              start: ShardingManager + panel WWW
├── bot.js              pojedynczy shard
├── commands/           komendy slash (podkatalogi = grupy, _.json = opis grupy)
├── events/             eventy Discorda
├── btns/               obsługa przycisków i modali
├── handlers/           muzyka, bumpy, aktywności, zadania dzienne
├── utils/              baza, logi, bezpieczeństwo, helpery
├── config/             instance.js, teksty komend, emoji
├── src/core/           klasa Bot, logger, hot-reload, Sentry
├── src/web/            Express: trasy, middleware, serwisy
├── views/              szablony EJS panelu i strony
├── public/             CSS, JS, grafiki
├── migrations/         schemat MySQL
└── tools/              skrypty migracji
```

## 🔞 Komendy NSFW

W `commands/nsfw/` są komendy 18+. Działają tylko na kanałach oznaczonych jako NSFW. Jeśli ich nie chcesz, po prostu usuń ten katalog.

## 💜 Autorzy

<table>
  <tr>
    <td align="center"><a href="https://github.com/milkylena"><img src="https://github.com/milkylena.png" width="80" alt="milkylena"><br><sub><b>milkylena</b></sub></a></td>
    <td align="center"><a href="https://github.com/patYczakus"><img src="https://github.com/patYczakus.png" width="80" alt="patYczakus"><br><sub><b>patYczakus</b></sub></a></td>
    <td align="center"><a href="https://github.com/K1ch00"><img src="https://github.com/K1ch00.png" width="80" alt="K1ch00"><br><sub><b>K1ch00</b></sub></a></td>
    <td align="center"><a href="https://github.com/Bleckus"><img src="https://github.com/Bleckus.png" width="80" alt="Bleckus"><br><sub><b>Bleckus</b></sub></a></td>
  </tr>
</table>

## 📜 Licencja

**Kod** jest na licencji [MIT](LICENSE). Rób z nim co chcesz, tylko zostaw plik licencji.

**Grafiki nie są na MIT.** Logo, maskotka i pozostałe grafiki Ptaszunia są autorstwa [K1ch00](https://github.com/K1ch00), z zastrzeżonymi prawami. Nie wolno ich używać we własnych projektach bez jej zgody. Szczegóły i lista plików są w [LICENSE-ASSETS.md](LICENSE-ASSETS.md).

<br>

<p align="center">
  <img src=".github/assets/logo.png" alt="Ptaszunio" width="72"><br>
  <sub>ćwir ćwir 💜</sub>
</p>
