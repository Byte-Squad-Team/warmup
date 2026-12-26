# To-Do List Web App: Technical Implementation

This document turns the approved design, the warm-up brief and the team's Figma template into buildable work: exact API contracts, a UI/UX specification, seven phases with exit criteria, and reference code for every file.

**Status:** the code in the appendices is now in the repository, so the build tasks in Phases 1 to 5 are done. What remains is the Railway setup and the live checks in every phase. If the code and an appendix ever differ, the code is right. Files are at the repository root (the design's `todo-app/` folder is this repository).

**What has been checked:** the reference code in the appendices was run before it was written here. The 15 API tests pass on SQLite and PostgreSQL 16, and browser tests at 360, 375 and 1280 px wide cover sign-up, login, lists and items in the Figma-based UI. The Docker image was built and passed the same browser tests against PostgreSQL with secure cookies on. The Railway deployment has **not** been run.

> **Deadline:** the design document gives 23 December 2026 as the submission date, which had passed when this was written on 26 December. Confirm the current deadline with the organisers.

## Contents

1. [Decisions and additions to the design](#1-decisions-and-additions-to-the-design)
2. [Architecture and repository layout](#2-architecture-and-repository-layout)
3. [Data model](#3-data-model)
4. [API contracts](#4-api-contracts)
5. [Frontend contract](#5-frontend-contract)
6. [UI/UX design](#6-uiux-design)
7. [Configuration](#7-configuration)
8. [Development phases](#8-development-phases)
9. [Requirement traceability](#9-requirement-traceability)
10. [Known limitations](#10-known-limitations)
11. [Appendix A: backend code](#appendix-a-backend-code)
12. [Appendix B: frontend code](#appendix-b-frontend-code)
13. [Appendix C: build and repository files](#appendix-c-build-and-repository-files)

## 1. Decisions and additions to the design

The stack, endpoints and status codes follow the design unchanged. The screens now follow the Figma template (section 6). These points were open or would have caused a fault, and are settled here.

| Topic | Decision | Why |
| --- | --- | --- |
| Validation errors | Custom 422 body, never FastAPI's default | The default echoes submitted input, which would send passwords back in the response |
| Text limits | List name 1–100 characters, item text 1–500 | The design set no upper limit |
| Unstorable text | NUL and lone surrogate characters return 422 | PostgreSQL cannot store them, so they would otherwise cause a 500 |
| ID range | IDs outside 1 to 2,147,483,647 return 422 | Larger numbers overflow PostgreSQL's integer type and cause a 500 |
| Database URL | `postgres://` and `postgresql://` are rewritten to `postgresql+psycopg://` | The app uses the psycopg 3 driver, which SQLAlchemy needs named |
| Missing `SECRET_KEY` | The app refuses to start on PostgreSQL | A guessable default would let anyone forge a session |
| Unknown email at login | A dummy hash is still verified | Keeps response time from revealing which emails exist |
| Session lifetime | Fixed 7 days from login, not extended by use | This is how Starlette's session middleware behaves |
| React Router package | `react-router`, not `react-router-dom` | Version 8 is published only as `react-router` |
| Signed-out start page | `#/` shows the Figma onboarding screen; every `#/lists` route redirects to `#/login` | Confirmed by the team. This replaces the design's login-first start; list data is still unreachable when signed out |
| List screens | One overview plus one screen per list, not all lists on one page | Matches the Figma home and task screens |
| Health check | `GET /api/health` added | Lets Railway confirm a deployment before switching to it |
| API tests | A small local `test_api.py` | Repeats the cross-user check on every change; running it in CI stays a stretch goal |

## 2. Architecture and repository layout

One service serves the API and the built React files from one origin, so no CORS setup is needed.

```
Browser --HTTPS, session cookie, JSON--> Railway app service (Docker, Uvicorn)
                                           /api/*  FastAPI endpoints
                                           /*      built React files (static/)
                                              |
                                              v  private network
                                         Railway PostgreSQL
```

```
warmup/
  main.py                 API, models and static file serving
  test_api.py             API tests
  requirements.txt        Production dependencies
  requirements-dev.txt    Adds the test tools
  Dockerfile
  .dockerignore
  .gitignore
  README.md
  docs/TECHNICAL_IMPLEMENTATION.md
  docs/design/            Screenshots of the reference UI
  frontend/
    index.html  package.json  package-lock.json  vite.config.js
    src/
      main.jsx            Entry point, fonts and hash router
      App.jsx             Session check, routes and route protection
      api.js              Every API call and error conversion
      ui.jsx              Shared pieces: header, field, ring, list icon
      WelcomePage.jsx     Onboarding screen
      AuthPage.jsx        Log in and sign up
      ListsLayout.jsx     Loads lists, runs changes, bottom bar
      HomePage.jsx        Overview of all lists
      ListFormPage.jsx    Add or rename a list
      ListPage.jsx        One list and its items
      styles.css          Design tokens and all styles
      assets/             Images exported from Figma
```

## 3. Data model

| Table | Column | Type | Rules |
| --- | --- | --- | --- |
| users | id | integer | Primary key |
| users | email | text | Unique, not null, stored lowercase |
| users | password | text | Not null, Argon2 hash only |
| lists | id | integer | Primary key |
| lists | name | text | Not null |
| lists | owner_id | integer | Not null, references `users.id`, indexed |
| items | id | integer | Primary key |
| items | text | text | Not null |
| items | done | boolean | Not null, false for new items |
| items | list_id | integer | Not null, references `lists.id`, indexed |

- Deleting a list deletes its items through the SQLAlchemy relationship.
- Lists and items are returned in ascending `id` order, which is creation order.
- `create_all` creates missing tables at startup. It never alters an existing table, so agree the columns before Phase 2 is deployed.

## 4. API contracts

These contracts are fixed once Phase 1 ends, so backend and frontend can be built in parallel. Change this section first if a contract must change. The running app also serves interactive documentation at `/api/docs`.

### 4.1 Conventions

- **Base path:** `/api`, on the same origin as the UI.
- **Format:** JSON both ways. Requests with a body need `Content-Type: application/json`.
- **Session:** login sets a cookie named `session`: `HttpOnly; SameSite=Lax; Path=/; Max-Age=604800`, plus `Secure` in production. The browser sends it automatically; the UI never reads it.
- **Success:** always `200`. Creates and updates return the full object; logout and deletes return `{"ok": true}`.
- **Trimming:** `name` and `text` are trimmed before they are checked and stored. Passwords are never trimmed.

### 4.2 Shared types

```ts
type User = { email: string };
type Item = { id: number; text: string; done: boolean };
type List = { id: number; name: string; items: Item[] };
type Ok = { ok: true };

// Every expected 4xx response
type ApiError = {
  detail: string;                    // Ready to show to the user
  errors?: Record<string, string>;   // 422 only: message per field
};
```

### 4.3 Input rules

| Field | Rule | 422 message |
| --- | --- | --- |
| `email` | Valid email address; lowercased | Enter a valid email address. |
| `password` (sign-up) | 8 to 128 characters | Password must be 8 to 128 characters. |
| `password` (login) | 1 to 128 characters | Enter your password. |
| `name` | 1 to 100 characters after trimming | Enter a list name of 1 to 100 characters. |
| `text` | 1 to 500 characters after trimming | Enter item text of 1 to 500 characters. |
| `done` | JSON `true` or `false` only | Done must be true or false. |

Reserved domains such as `.test` and `.local` are rejected as emails. Use `@example.com` for test accounts.

### 4.4 Status codes

| Status | Meaning | `detail` |
| --- | --- | --- |
| 200 | Success | n/a |
| 401 | No valid session | Please log in. |
| 401 | Login failed (same for unknown email and wrong password) | Wrong email or password. |
| 404 | List missing or owned by someone else | List not found. |
| 404 | Item missing or owned by someone else | Item not found. |
| 409 | Email already registered | An account with this email already exists. |
| 422 | Invalid input | First field message, or "The request is not valid." |

A missing record and another user's record give identical 404 responses, so IDs reveal nothing. An unexpected 500 has a plain-text body; the UI shows its generic message.

### 4.5 Endpoint summary

| # | Method and path | Session | Body | 200 response | Errors |
| --- | --- | --- | --- | --- | --- |
| 1 | `POST /api/auth/signup` | No | `{email, password}` | `User` | 409, 422 |
| 2 | `POST /api/auth/login` | No | `{email, password}` | `User` + cookie | 401, 422 |
| 3 | `POST /api/auth/logout` | No | none | `Ok`, cookie cleared | none |
| 4 | `GET /api/auth/me` | Yes | none | `User` | 401 |
| 5 | `GET /api/lists` | Yes | none | `List[]` | 401 |
| 6 | `POST /api/lists` | Yes | `{name}` | `List` | 401, 422 |
| 7 | `PUT /api/lists/{id}` | Yes | `{name}` | `List` | 401, 404, 422 |
| 8 | `DELETE /api/lists/{id}` | Yes | none | `Ok` | 401, 404, 422 |
| 9 | `POST /api/lists/{id}/items` | Yes | `{text}` | `Item` | 401, 404, 422 |
| 10 | `PUT /api/items/{id}` | Yes | `{text}` | `Item` | 401, 404, 422 |
| 11 | `PUT /api/items/{id}/done` | Yes | `{done}` | `Item` | 401, 404, 422 |
| 12 | `DELETE /api/items/{id}` | Yes | none | `Ok` | 401, 404, 422 |
| 13 | `GET /api/health` | No | none | `Ok` | none |

### 4.6 Authentication endpoints

**Sign up.** Creates the account but does not start a session; the UI calls login straight after.

```http
POST /api/auth/signup
{"email": "Ada@example.com", "password": "correct-horse"}

200  {"email": "ada@example.com"}
409  {"detail": "An account with this email already exists."}
422  {"detail": "Enter a valid email address.",
      "errors": {"email": "Enter a valid email address.",
                 "password": "Password must be 8 to 128 characters."}}
```

**Log in.** Clears any earlier session, then stores the user ID in a new one.

```http
POST /api/auth/login
{"email": "ada@example.com", "password": "correct-horse"}

200  {"email": "ada@example.com"}
     Set-Cookie: session=<signed value>; path=/; Max-Age=604800; httponly; samesite=lax; secure
401  {"detail": "Wrong email or password."}
```

**Log out.** Works with or without a session, so it is safe to repeat.

```http
POST /api/auth/logout

200  {"ok": true}
```

**Current user.** The UI calls this on load to decide between login and lists.

```http
GET /api/auth/me

200  {"email": "ada@example.com"}
401  {"detail": "Please log in."}
```

### 4.7 List endpoints

```http
GET /api/lists

200  [{"id": 1, "name": "Groceries",
       "items": [{"id": 4, "text": "Milk", "done": false}]}]
```

Returns `[]` for a user with no lists. The open count is not a field: the UI counts items where `done` is false.

```http
POST /api/lists
{"name": "Groceries"}

200  {"id": 1, "name": "Groceries", "items": []}
```

```http
PUT /api/lists/1
{"name": "Food"}

200  {"id": 1, "name": "Food", "items": [{"id": 4, "text": "Milk", "done": false}]}
404  {"detail": "List not found."}
```

```http
DELETE /api/lists/1

200  {"ok": true}
404  {"detail": "List not found."}
```

Deleting also removes the list's items and cannot be undone. The confirmation step belongs to the UI.

### 4.8 Item endpoints

```http
POST /api/lists/1/items
{"text": "Milk"}

200  {"id": 4, "text": "Milk", "done": false}
404  {"detail": "List not found."}
```

```http
PUT /api/items/4
{"text": "Oat milk"}

200  {"id": 4, "text": "Oat milk", "done": false}
404  {"detail": "Item not found."}
```

```http
PUT /api/items/4/done
{"done": true}

200  {"id": 4, "text": "Oat milk", "done": true}
```

The request states the wanted value instead of toggling, so a repeated request is harmless.

```http
DELETE /api/items/4

200  {"ok": true}
404  {"detail": "Item not found."}
```

### 4.9 Ownership rule

Every `{id}` route loads its record through `owned_list` or `owned_item`, which filter by the session user in the same query. No endpoint may fetch a list or item by ID any other way, and no endpoint accepts a user ID from the client.

## 5. Frontend contract

| Route | Screen | Signed out | Signed in |
| --- | --- | --- | --- |
| `#/` | Welcome | Shown | Redirects to `#/lists` |
| `#/login`, `#/signup` | Log in, Sign up | Shown | Redirects to `#/lists` |
| `#/lists` | Home | Redirects to `#/login` | Shown |
| `#/lists/new` | Add List | Redirects to `#/login` | Shown |
| `#/lists/{id}` | One list | Redirects to `#/login` | Shown, or "List not found" |
| `#/lists/{id}/edit` | Rename List | Redirects to `#/login` | Shown |
| Anything else | n/a | Redirects to `#/` | Redirects to `#/lists` |

| Component | Responsibility |
| --- | --- |
| `App` | Holds `user`: `undefined` while checking, `null` when signed out, otherwise `{email}` |
| `api.js` | One function per endpoint. Failures become an `Error` with `message`, `status` and `fields` |
| `ListsLayout` | Loads the lists once and shares them. Owns `run(change)`: make a change, reload from the server, show any error |
| `HomePage`, `ListPage`, `ListFormPage` | Read `lists` and `run` from the layout; never call `getLists` themselves |
| `ui.jsx` | `ScreenHeader`, `Field`, `ProgressRing`, `ListIcon`, and `progressOf`, the only place counts are calculated |

Behaviour rules:

- A 401 from any call sets `user` to `null`, which returns the user to login.
- No list markup is rendered until `/api/auth/me` succeeds.
- A failed save keeps the typed text so the user can try again.
- Text is rendered as React text. Never use `dangerouslySetInnerHTML`.

## 6. UI/UX design

**Source:** [Task management & to-do list app, Figma Community](https://www.figma.com/design/5BYn1lQM8WqhQkUAXz6hnR/Task-management---to-do-list-app--Community-?node-id=1-87). Four mobile screens at 375 × 812 px. The cover, presentation, credits and asset boards are not app screens.

### 6.1 How the template maps to this app

The template is a project planner. Our data model has lists and items only, so we take its visual system and leave out parts that would need new data or show made-up content. **No API or database change is needed.**

| Figma screen | Becomes | Main changes |
| --- | --- | --- |
| [Let's start](https://www.figma.com/design/5BYn1lQM8WqhQkUAXz6hnR/?node-id=101-100) | `#/` Welcome | Our own copy; a log in link added below the button |
| [Home](https://www.figma.com/design/5BYn1lQM8WqhQkUAXz6hnR/?node-id=101-125) | `#/lists` Home | "Task Groups" becomes **My Lists**; percentages come from done items |
| [Today's tasks](https://www.figma.com/design/5BYn1lQM8WqhQkUAXz6hnR/?node-id=101-265) | `#/lists/{id}` One list | Title is the list name; cards are items with a checkbox |
| [Add project](https://www.figma.com/design/5BYn1lQM8WqhQkUAXz6hnR/?node-id=101-358) | Add List, Rename List, Log in, Sign up | Same header, field surface and button; only fields we store |

| Template element | Decision |
| --- | --- |
| Date strip, task times, start and end dates | Left out. Due dates are a stretch goal |
| "In Progress" item status and filter | Left out. An item is only done or open. **In Progress** on Home means a list with both |
| Task group, description and logo fields | Left out. Not in the data model |
| Notification bell and card overflow menu | Left out. Nothing to open |
| Calendar, Documents and People tabs | Left out. The bar has Home, add list and Log out |
| Profile photo and name | First letter of the email, and the email itself |
| All, To do and Completed chips | Kept, in the browser only. Build last (Phase 5) |

If due dates are added later, the date strip and the clock row on item cards are the designs to use.

### 6.2 Design tokens

Defined once as CSS variables in `styles.css`.

| Token | Value | Use |
| --- | --- | --- |
| `--violet` | `#5F33E1` | Main buttons, summary card, selected chip, active tab, links |
| `--violet-pale` | `#EDE8FF` | Secondary button, chips, count and Done badges |
| `--bar` | `#EEE9FF` | Bottom bar, summary ring |
| `--ink` | `#24252C` | Main text |
| `--muted` | `#6E6A7C` | Captions and supporting text |
| `--surface` | `#FFFFFF` | Page, cards and fields |
| `--error` | `#B3261E` | Errors and delete actions (not in Figma) |
| `--todo-text` on `--todo-bg` | `#005FB3` on `#E3F2FF` | To-do badge (text darkened from Figma's `#0087FF`) |
| `--shadow` | `0 4px 32px` black at 4% | Cards and fields, in place of borders |
| `--glow` | Soft violet, below | Main buttons and the add button |
| `--radius` | 15 px | Cards and fields. Summary card 24 px, progress cards 19 px, main buttons 14 px |
| `--margin`, `--gap` | 22 px, 16 px | Side margins; space between cards |

Each list takes one of four looks from `id % 4`, so it stays the same on every device:

| Remainder | Look | Accent | Tint | Icon |
| --- | --- | --- | --- | --- |
| 0 | Pink | `#F478B8` | `#FFE4F2` | Briefcase |
| 1 | Violet | `#9260F4` | `#EDE4FF` | User octagon |
| 2 | Orange | `#FF9142` | `#FFE6D4` | Book |
| 3 | Yellow | `#FFD12E` | `#FFF6D4` | Book |

**Type:** Lexend Deca, bundled through `@fontsource/lexend-deca` so no request goes to a font service.

| Size and weight | Use |
| --- | --- |
| 24 px semibold | Welcome title |
| 19 px semibold | Screen titles, section headings, main buttons |
| 14 px regular or semibold | Names and body text; semibold for compact actions |
| 16 px regular | Text being typed. Figma uses 14 px, but iPhones zoom in on fields below 16 px |
| 11 px regular | Captions, counts, badges, tab labels. Also replaces Figma's 9 px text |

### 6.3 Screens

**Welcome.** The illustration keeps its Figma positions on a 375 px wide stage, scaled to 72% on screens under 780 px high so the button stays visible. Below it: title, one sentence, **Let’s Start** (to sign-up) and a log in link. No header or bottom bar.

**Log in and Sign up.** Back arrow and centred title, then email and password as white field surfaces with a small caption above the value. The error sits between the fields and the button.

**Home**, top to bottom:

1. A 46 px circle with the email's first letter, "Hello!" and the email, shortened if long.
2. Violet summary card with "4 of 12 items done", **View next list** (first list with open items; hidden when there are none) and a 76 px ring.
3. **In Progress** with a count: 202 px cards that scroll sideways. Hidden when no list is partly done.
4. **My Lists** with a count: white rows with icon, name, "2 open · 3 items" and a 42 px ring.

**One list.** Back arrow and list name; open count, **Rename list** and **Delete list**; the new item field; filter chips; then item cards. Each card has a checkbox and text on top, with a written Done or To-do badge, **Edit** and **Delete** below.

**Add List and Rename List.** One field and one button, without the bottom bar. Saving opens the list.

**Bottom bar.** Home, a raised 44 px add button and Log out. Tabs have visible labels, which Figma does not, so a first-time user need not guess.

### 6.4 States the template does not show

| State | What the user sees |
| --- | --- |
| Loading | "Loading…" |
| No lists | A prompt card with **Create a list** |
| No items | "No items yet. Add your first one above." |
| Filter matches nothing | "No items match this filter." |
| All items done | "All done. Nice work!" at 100% |
| Saving | The button is dimmed and cannot be pressed twice |
| Failed request | The server's message in red; typed text is kept |
| Deleting a list | Browser confirmation naming the list |
| Deleted or unknown list | "List not found" with a back arrow |

### 6.5 Reference screenshots

Taken from the reference code in Appendix B with sample data.

| Welcome | Log in | Home | One list | Add List |
| --- | --- | --- | --- | --- |
| ![Welcome screen](design/welcome.png) | ![Log in screen with an error](design/login.png) | ![Home screen](design/home.png) | ![List screen](design/list.png) | ![Add List screen with an error](design/add-list.png) |

![Home screen on desktop](design/home-desktop.png)

### 6.6 Responsive and accessibility rules

- Figma positions are guides at 375 px, not fixed coordinates. Cards fill the available width.
- Figma has no desktop screen. From 700 px wide, lists and items use two columns inside a centred 760 px column, and forms are capped at 420 px.
- The bottom bar respects the phone's safe area, and pages have enough bottom padding to clear it.
- Buttons and links used as controls have a tap area at least 44 px high. The chips look 34 px high but have a 44 px tap area.
- Colour is never the only signal: items carry a written badge, and rings show a number.
- Body text meets 4.5:1 contrast. Lavender `#AB94FF` on white is 2.5:1 and coral `#FF7D53` on its tint is 2.2:1, so neither is used for text.
- Icon-only controls have accessible names, decorative images have empty `alt` text, and keyboard focus is always visible.

### 6.7 Assets

The images are committed in `frontend/src/assets/` because Figma's download links expire after 7 days.

| Path | Contents |
| --- | --- |
| `background.svg` | Pastel glow behind every screen except Welcome |
| `icons/` | List, home, add and arrow icons |
| `onboarding/` | Seven illustration PNGs, five glows and six dots |

- SVGs are exactly as exported. PNGs were scaled to three times their display size, which cut about 3.8 MB to 240 KB.
- Progress rings and bars are drawn in code because their values change.
- Main buttons use a plain 14 px radius in place of Figma's slightly bulged shape, which would distort when stretched.
- The template's portrait and grocery logo are sample content and are not used.
- **Licence:** check the terms on the template's Community page before submitting, and credit its authors in the README.

## 7. Configuration

| Variable | Local | Production |
| --- | --- | --- |
| `DATABASE_URL` | Unset: uses `./todo.db` (SQLite) | `${{Postgres.DATABASE_URL}}` (Railway reference; `Postgres` is the database service's name) |
| `SECRET_KEY` | Unset: uses a development value | Long random string |
| `COOKIE_SECURE` | Unset: false | `true` |
| `PORT` | Not used | Set by Railway; do not set it yourself |

Generate the production key and paste it straight into Railway, never into the repository or chat:

```bash
python -c "import secrets; print(secrets.token_urlsafe(48))"
```

Changing `SECRET_KEY` later logs everyone out.

## 8. Development phases

Each phase ends deployed and working on the live URL. Do not start the next phase's merge until the exit criteria pass.

| Phase | Outcome | Depends on | Lead |
| --- | --- | --- | --- |
| 1 | Placeholder live on HTTPS | None | Deployment |
| 2 | Authentication API | 1 | Backend |
| 3 | Authentication UI | 1 (contract); 2 to finish | Frontend |
| 4 | Lists, API and UI | 2, 3 | Backend and frontend |
| 5 | Items and open count | 4 | Backend and frontend |
| 6 | Mobile layout, usability and security checks | 5 | All |
| 7 | README, test account, submission | 6 | Deployment |

With three people, Phase 3 starts against the contract while Phase 2 is being built, and the README can start during Phase 4.

**Working method:** use a short branch per phase and merge to `main` when the exit criteria pass locally. Railway redeploys on each push to `main`; then repeat the criteria on the live URL.

### Phase 1: Foundation and first deployment

**Goal:** prove hosting before writing features.

- [ ] Add `requirements.txt`, `requirements-dev.txt`, `.gitignore`, `.dockerignore` and `Dockerfile` (Appendix C).
- [ ] Add a minimal `main.py`: the FastAPI app, `GET /api/health` and the static mount.
- [ ] Add the frontend shell: `package.json`, `vite.config.js`, `index.html` and a `main.jsx` that renders a title in Lexend Deca. Add the design tokens and base rules from `styles.css`. Run `npm install` and commit `package-lock.json`, which the Dockerfile needs.
- [ ] In Railway, create a project from the GitHub repository and add a PostgreSQL service.
- [ ] Set `DATABASE_URL`, `SECRET_KEY` and `COOKIE_SECURE` on the app service.
- [ ] Set the healthcheck path to `/api/health` and generate a public domain.
- [ ] Check the Railway plan covers the whole judging period. Trial services stop when the credit or trial period ends, and Free plan services sleep when idle.

**Done when**

- The public HTTPS URL shows the placeholder on a phone and a desktop.
- `/api/health` returns `{"ok": true}`.
- Opening the `http://` address ends up on `https://`.
- A push to `main` redeploys automatically.

### Phase 2: Authentication API

**Goal:** endpoints 1 to 4, working and safe.

- [ ] Add configuration and the database engine, including the URL rewrite and the `SECRET_KEY` check.
- [ ] Add all three models now, since later column changes need a manual migration.
- [ ] Add `SessionMiddleware` with the cookie settings in section 4.1.
- [ ] Add the validation types and the custom 422 handler.
- [ ] Add sign-up, login, logout, `/me` and the `current_user` dependency.
- [ ] Add the authentication tests from `test_api.py`.

**Done when**

- Authentication tests pass locally.
- On the live URL, the login response's cookie shows `HttpOnly`, `Secure` and `SameSite=Lax`.
- The `users.password` value in PostgreSQL starts with `$argon2`.
- Accounts survive a redeploy, which proves PostgreSQL is in use and not a file in the container.

### Phase 3: Authentication UI

**Goal:** a visitor can sign up, log in, refresh and log out.

- [ ] Add `api.js` with the error conversion and the signed-out handler.
- [ ] Add `App.jsx` with the session check and protected routes.
- [ ] Add `ScreenHeader` and `Field` in `ui.jsx`, then `AuthPage.jsx` for both forms.
- [ ] Add `WelcomePage.jsx`, the onboarding screen.
- [ ] Add `ListsLayout.jsx` with the bottom bar and log out, around a placeholder home page.

**Done when**, on the live URL

- **Let’s Start** leads to sign-up, sign-up leads straight to the home screen, and a refresh stays there.
- Log out returns to login, and opening `#/lists` afterwards shows login.
- Wrong password, duplicate email and empty fields each show a clear message.

### Phase 4: Lists

**Goal:** endpoints 5 to 8, the home screen and the list form.

- [ ] Add the `owned_list` dependency and the four list endpoints.
- [ ] Complete `ListsLayout.jsx` with `run` and error display.
- [ ] Add `ListIcon`, `ProgressRing` and `progressOf` in `ui.jsx`.
- [ ] Add `HomePage.jsx`: greeting, summary card, In Progress row, My Lists and the empty state.
- [ ] Add `ListFormPage.jsx` for adding and renaming.
- [ ] Add `ListPage.jsx` with its header, rename link and confirmed delete.
- [ ] Add the list tests, including user B attempting to rename and delete user A's list.

**Done when**

- Create, rename and delete work live, and cancelling the confirmation keeps the list.
- A second account sees none of the first account's lists.
- User B's requests for user A's list IDs return 404.

### Phase 5: Items and open count

**Goal:** endpoints 9 to 12 and the finished core.

- [ ] Add the `owned_item` dependency and the four item endpoints.
- [ ] Add item cards to `ListPage.jsx` with checkbox, status badge, edit and delete, plus the add-item form.
- [ ] Show the open count on both screens and strike through done items.
- [ ] Last, add the All, To do and Completed chips. Filtering is a stretch goal in the brief, so drop it first if time is short.
- [ ] Complete `test_api.py`, including `test_isolation` across every protected route.

**Done when**

- Add, edit, tick, untick and delete work live, and the open count is right after each.
- The same data appears in a second browser.
- All of `test_api.py` passes.

### Phase 6: Hardening and usability

**Goal:** every requirement checked on the live URL.

- [ ] Finish `styles.css` and check at 360, 375 and 1280 px, including long unbroken text.
- [ ] Compare each screen at 375 × 812 with Figma and the screenshots in section 6.5.
- [ ] Work through the accessibility checks in section 6.6.
- [ ] Watch someone new sign up, create a list and tick an item without help. Fix whatever stops them.
- [ ] Run the isolation check below against the live URL.
- [ ] Search the repository history for secrets.
- [ ] Try the app with the network off and confirm a readable error.

**Live isolation check.** Sign up as A and B in two separate browsers. As A, create a list and an item, and note both IDs from the `GET /api/lists` response in developer tools. Then, in B's browser console, set the two IDs and run:

```js
const listId = 1, itemId = 1; // A's IDs
const send = (method, url, body) => fetch(url, {
  method,
  headers: { "Content-Type": "application/json" },
  body: body && JSON.stringify(body),
}).then((r) => console.log(r.status, method, url));

await send("PUT", `/api/lists/${listId}`, { name: "hacked" });
await send("POST", `/api/lists/${listId}/items`, { text: "hacked" });
await send("PUT", `/api/items/${itemId}`, { text: "hacked" });
await send("PUT", `/api/items/${itemId}/done`, { done: true });
await send("DELETE", `/api/items/${itemId}`);
await send("DELETE", `/api/lists/${listId}`);
```

All six must print 404. Log B out and run it again: all six must print 401. Refresh A's page and confirm nothing changed.

**Done when**

- Both isolation runs give the expected codes and A's data is unchanged.
- No sideways page scrolling at 360 px, and every control works by touch. The In Progress row and filter chips scroll sideways by design.
- Every row of the design's test plan passes on the live URL, with one change: opening the app while logged out shows the welcome screen, and opening `#/lists` shows login. The API still returns 401.

### Phase 7: Documentation and submission

**Goal:** a complete submission.

- [ ] Credit the Figma template's authors in the README, after checking the licence on its Community page.
- [ ] Write `README.md`: what was built, stack and hosting, local setup (Appendix C), known issues (section 10), live URL.
- [ ] Have a teammate follow it from a fresh clone and fix any gap.
- [ ] Create the judges' account on the live URL with at least one list and both done and open items. Give its password in the submission form, not the public repository.
- [ ] Confirm hosting credit and that the service does not sleep during judging.
- [ ] Share the repository with the judges if it is private.
- [ ] Optional: record a demo of up to 3 minutes.

**Done when**

- The live URL, repository link, README and test account are all submitted.
- The live URL and test account work from a device nobody on the team has used.

Stretch goals start only after Phase 7, and only if the core still passes.

## 9. Requirement traceability

| Brief requirement | Endpoint or component | Phase | Automated API test |
| --- | --- | --- | --- |
| Auth 1: sign up | 1, `AuthPage` | 2, 3 | `test_signup_does_not_log_in`, `test_auth_flow` |
| Auth 2: log in and out | 2, 3 | 2, 3 | `test_auth_flow` |
| Auth 3: session persists | Cookie, 4, `App` | 2, 3 | `test_cookie_flags` |
| Auth 4: signed-out visitors blocked | `current_user`, `App` | 2, 3 | `test_isolation`, `test_tampered_cookie` |
| Auth 5: clear errors | 401, 409, 422 | 2, 3 | `test_auth_errors` |
| Lists 1–2: create, rename | 6, 7 | 4 | `test_lists_and_items` |
| Lists 3: delete with confirmation | 8, `ListPage` | 4 | Delete only; confirmation is manual |
| Lists 4: only own lists | 5 | 4 | `test_isolation` |
| Items 1–3, 5 | 9–12 | 5 | `test_lists_and_items` |
| Items 4: done looks different | `styles.css` | 5 | Manual |
| Items 6: open count | `HomePage`, `ListPage` | 5 | Manual |
| Data 1–2: server storage | PostgreSQL | 2, 5 | Manual, second device |
| Data 3: no cross-user access | `owned_list`, `owned_item` | 4, 5, 6 | `test_isolation` |
| Public HTTPS | Railway | 1 | Manual |
| Responsive, usable | `styles.css` | 6 | Manual |
| Reproducible | README | 7 | Manual, fresh clone |

## 10. Known limitations

Repeat these in the README.

- No rate limiting on login or sign-up.
- Logging out clears the browser's cookie, but a copied cookie stays valid until its 7 days end.
- No password reset or email verification, so a forgotten password means a new account.
- Sign-up reveals whether an email is registered, because the brief requires a duplicate-account error.
- Changes made on one device appear on another after a refresh or the next change.
- Database column changes need a manual migration.
- List colours and icons are assigned automatically and cannot be chosen.

## Appendix A: backend code

Final state after Phase 5.

### `main.py`

```python
import os
from pathlib import Path as FilePath
from typing import Annotated

from fastapi import APIRouter, Depends, FastAPI, HTTPException, Path, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from pwdlib import PasswordHash
from pydantic import AfterValidator, BaseModel, ConfigDict, EmailStr, Field, StrictBool, StringConstraints
from sqlalchemy import ForeignKey, create_engine, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import (
    DeclarativeBase, Mapped, Session, mapped_column, relationship, selectinload, sessionmaker,
)
from starlette.middleware.sessions import SessionMiddleware

# --- Configuration ---------------------------------------------------------

DATABASE_URL = os.getenv("DATABASE_URL") or "sqlite:///./todo.db"
# Railway supplies postgres:// or postgresql://; SQLAlchemy needs the driver named.
for prefix in ("postgres://", "postgresql://"):
    if DATABASE_URL.startswith(prefix):
        DATABASE_URL = "postgresql+psycopg://" + DATABASE_URL.removeprefix(prefix)

IS_SQLITE = DATABASE_URL.startswith("sqlite")
COOKIE_SECURE = os.getenv("COOKIE_SECURE", "false").lower() == "true"
SECRET_KEY = os.getenv("SECRET_KEY") or ("dev-only-secret" if IS_SQLITE else "")
if not SECRET_KEY:
    raise RuntimeError("SECRET_KEY must be set when using a non-SQLite database")

SESSION_SECONDS = 7 * 24 * 60 * 60
MAX_ID = 2_147_483_647  # PostgreSQL integer limit

# --- Database --------------------------------------------------------------

engine = create_engine(
    DATABASE_URL,
    pool_pre_ping=True,
    connect_args={"check_same_thread": False} if IS_SQLITE else {},
)
SessionLocal = sessionmaker(engine, expire_on_commit=False)


class Base(DeclarativeBase):
    pass


class User(Base):
    __tablename__ = "users"
    id: Mapped[int] = mapped_column(primary_key=True)
    email: Mapped[str] = mapped_column(unique=True)
    password: Mapped[str]  # Argon2 hash, never plain text


class TodoList(Base):
    __tablename__ = "lists"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str]
    owner_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    items: Mapped[list["Item"]] = relationship(
        back_populates="list", cascade="all, delete-orphan", order_by="Item.id"
    )


class Item(Base):
    __tablename__ = "items"
    id: Mapped[int] = mapped_column(primary_key=True)
    text: Mapped[str]
    done: Mapped[bool] = mapped_column(default=False)
    list_id: Mapped[int] = mapped_column(ForeignKey("lists.id"), index=True)
    list: Mapped[TodoList] = relationship(back_populates="items")


Base.metadata.create_all(engine)


def get_db():
    with SessionLocal() as db:
        yield db


Db = Annotated[Session, Depends(get_db)]

# --- Schemas ---------------------------------------------------------------


def storable(value: str) -> str:
    """Reject text PostgreSQL cannot store (NUL, lone surrogates) instead of returning a 500."""
    if "\x00" in value or any("\ud800" <= c <= "\udfff" for c in value):
        raise ValueError("Unsupported character")
    return value


def text_field(max_length: int):
    return Annotated[
        str,
        StringConstraints(strip_whitespace=True, min_length=1, max_length=max_length),
        AfterValidator(storable),
    ]


Email = Annotated[EmailStr, AfterValidator(str.lower)]


class SignupIn(BaseModel):
    email: Email
    password: Annotated[str, Field(min_length=8, max_length=128), AfterValidator(storable)]


class LoginIn(BaseModel):
    email: Email
    password: Annotated[str, Field(min_length=1, max_length=128), AfterValidator(storable)]


class ListIn(BaseModel):
    name: text_field(100)


class ItemIn(BaseModel):
    text: text_field(500)


class DoneIn(BaseModel):
    done: StrictBool


class Out(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class UserOut(Out):
    email: str


class ItemOut(Out):
    id: int
    text: str
    done: bool


class ListOut(Out):
    id: int
    name: str
    items: list[ItemOut]


class Ok(BaseModel):
    ok: bool = True


# --- App and errors --------------------------------------------------------

app = FastAPI(title="To-Do API", docs_url="/api/docs", redoc_url=None, openapi_url="/api/openapi.json")
app.add_middleware(
    SessionMiddleware,
    secret_key=SECRET_KEY,
    max_age=SESSION_SECONDS,
    same_site="lax",
    https_only=COOKIE_SECURE,
)

FIELD_MESSAGES = {
    "email": "Enter a valid email address.",
    "password": "Password must be 8 to 128 characters.",
    "name": "Enter a list name of 1 to 100 characters.",
    "text": "Enter item text of 1 to 500 characters.",
    "done": "Done must be true or false.",
}


@app.exception_handler(RequestValidationError)
async def validation_error(request: Request, exc: RequestValidationError):
    # FastAPI's default body echoes the submitted input, passwords included. Never do that.
    errors = {}
    for error in exc.errors():
        field = str(error["loc"][-1])
        if field in FIELD_MESSAGES:
            errors[field] = FIELD_MESSAGES[field]
    if "password" in errors and request.url.path.endswith("/login"):
        errors["password"] = "Enter your password."
    detail = next(iter(errors.values()), "The request is not valid.")
    return JSONResponse({"detail": detail, "errors": errors}, status_code=422)


# --- Auth ------------------------------------------------------------------

passwords = PasswordHash.recommended()
DUMMY_HASH = passwords.hash("no-such-user")
auth = APIRouter(prefix="/api/auth", tags=["auth"])


def current_user(request: Request, db: Db) -> User:
    user_id = request.session.get("user_id")
    user = db.get(User, user_id) if user_id else None
    if user is None:
        raise HTTPException(401, "Please log in.")
    return user


CurrentUser = Annotated[User, Depends(current_user)]


@auth.post("/signup")
def signup(body: SignupIn, db: Db) -> UserOut:
    user = User(email=body.email, password=passwords.hash(body.password))
    db.add(user)
    try:
        db.commit()  # The unique constraint decides, so simultaneous sign-ups are safe.
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "An account with this email already exists.")
    return user


@auth.post("/login")
def login(body: LoginIn, request: Request, db: Db) -> UserOut:
    user = db.scalar(select(User).where(User.email == body.email))
    # Always verify something, so response time does not reveal which emails exist.
    valid = passwords.verify(body.password, user.password if user else DUMMY_HASH)
    if not user or not valid:
        raise HTTPException(401, "Wrong email or password.")
    request.session.clear()
    request.session["user_id"] = user.id
    return user


@auth.post("/logout")
def logout(request: Request) -> Ok:
    request.session.clear()
    return Ok()


@auth.get("/me")
def me(user: CurrentUser) -> UserOut:
    return user


# --- Lists and items -------------------------------------------------------

api = APIRouter(prefix="/api", tags=["todo"])
Id = Annotated[int, Path(ge=1, le=MAX_ID)]


def owned_list(id: Id, user: CurrentUser, db: Db) -> TodoList:
    found = db.scalar(select(TodoList).where(TodoList.id == id, TodoList.owner_id == user.id))
    if found is None:
        raise HTTPException(404, "List not found.")
    return found


def owned_item(id: Id, user: CurrentUser, db: Db) -> Item:
    found = db.scalar(select(Item).join(Item.list).where(Item.id == id, TodoList.owner_id == user.id))
    if found is None:
        raise HTTPException(404, "Item not found.")
    return found


OwnedList = Annotated[TodoList, Depends(owned_list)]
OwnedItem = Annotated[Item, Depends(owned_item)]


@api.get("/lists")
def get_lists(user: CurrentUser, db: Db) -> list[ListOut]:
    return db.scalars(
        select(TodoList)
        .where(TodoList.owner_id == user.id)
        .order_by(TodoList.id)
        .options(selectinload(TodoList.items))
    ).all()


@api.post("/lists")
def create_list(body: ListIn, user: CurrentUser, db: Db) -> ListOut:
    new = TodoList(name=body.name, owner_id=user.id, items=[])
    db.add(new)
    db.commit()
    return new


@api.put("/lists/{id}")
def rename_list(body: ListIn, found: OwnedList, db: Db) -> ListOut:
    found.name = body.name
    db.commit()
    return found


@api.delete("/lists/{id}")
def delete_list(found: OwnedList, db: Db) -> Ok:
    db.delete(found)
    db.commit()
    return Ok()


@api.post("/lists/{id}/items")
def add_item(body: ItemIn, found: OwnedList, db: Db) -> ItemOut:
    new = Item(text=body.text, list_id=found.id)
    db.add(new)
    db.commit()
    return new


@api.put("/items/{id}")
def edit_item(body: ItemIn, found: OwnedItem, db: Db) -> ItemOut:
    found.text = body.text
    db.commit()
    return found


@api.put("/items/{id}/done")
def set_done(body: DoneIn, found: OwnedItem, db: Db) -> ItemOut:
    found.done = body.done
    db.commit()
    return found


@api.delete("/items/{id}")
def delete_item(found: OwnedItem, db: Db) -> Ok:
    db.delete(found)
    db.commit()
    return Ok()


@app.get("/api/health", tags=["ops"])
def health() -> Ok:
    return Ok()


app.include_router(auth)
app.include_router(api)

# Mounted last, so /api/* always wins. Absent in local development, where Vite serves the UI.
STATIC_DIR = FilePath(__file__).parent / "static"
if STATIC_DIR.is_dir():
    app.mount("/", StaticFiles(directory=STATIC_DIR, html=True), name="ui")
```

### `test_api.py`

```python
import os
import uuid

os.environ.setdefault("DATABASE_URL", "sqlite:///./test.db")
os.environ.setdefault("SECRET_KEY", "test-secret")

import pytest
from fastapi.testclient import TestClient

from main import app

PASSWORD = "correct-horse"


def new_user():
    client = TestClient(app)
    client.email = f"{uuid.uuid4().hex}@example.com"
    body = {"email": client.email, "password": PASSWORD}
    assert client.post("/api/auth/signup", json=body).status_code == 200
    assert client.post("/api/auth/login", json=body).status_code == 200
    return client


@pytest.fixture
def a():
    return new_user()


@pytest.fixture
def b():
    return new_user()


def test_auth_flow(a):
    assert a.get("/api/auth/me").json() == {"email": a.email}
    assert a.post("/api/auth/logout").json() == {"ok": True}
    assert a.get("/api/auth/me").status_code == 401
    # Email is case-insensitive.
    assert a.post("/api/auth/login", json={"email": a.email.upper(), "password": PASSWORD}).status_code == 200


def test_signup_does_not_log_in():
    c = TestClient(app)
    c.post("/api/auth/signup", json={"email": f"{uuid.uuid4().hex}@example.com", "password": PASSWORD})
    assert c.get("/api/auth/me").status_code == 401


def test_auth_errors(a):
    dup = a.post("/api/auth/signup", json={"email": a.email.upper(), "password": PASSWORD})
    assert dup.status_code == 409
    wrong = a.post("/api/auth/login", json={"email": a.email, "password": "nope"})
    unknown = a.post("/api/auth/login", json={"email": "nobody@example.com", "password": "nope"})
    assert wrong.status_code == unknown.status_code == 401
    assert wrong.json() == unknown.json()
    empty = a.post("/api/auth/signup", json={"email": "", "password": ""})
    assert empty.status_code == 422
    assert set(empty.json()["errors"]) == {"email", "password"}


def test_validation_never_echoes_password():
    r = TestClient(app).post("/api/auth/signup", json={"email": "bad", "password": "s3cret!"})
    assert r.status_code == 422 and "s3cret!" not in r.text


def test_cookie_flags():
    c = TestClient(app)
    body = {"email": f"{uuid.uuid4().hex}@example.com", "password": PASSWORD}
    c.post("/api/auth/signup", json=body)
    cookie = c.post("/api/auth/login", json=body).headers["set-cookie"].lower()
    assert "httponly" in cookie and "samesite=lax" in cookie and "max-age=604800" in cookie


def test_lists_and_items(a):
    lst = a.post("/api/lists", json={"name": "  Groceries "}).json()
    assert lst["name"] == "Groceries" and lst["items"] == []
    url = f"/api/lists/{lst['id']}"
    assert a.put(url, json={"name": "Food"}).json()["name"] == "Food"
    milk = a.post(url + "/items", json={"text": "Milk"}).json()
    a.post(url + "/items", json={"text": "Eggs"})
    assert milk["done"] is False
    item = f"/api/items/{milk['id']}"
    assert a.put(item + "/done", json={"done": True}).json()["done"] is True
    assert a.put(item, json={"text": "Oat milk"}).json() == {"id": milk["id"], "text": "Oat milk", "done": True}
    assert [i["text"] for i in a.get("/api/lists").json()[0]["items"]] == ["Oat milk", "Eggs"]
    assert a.put(item + "/done", json={"done": False}).json()["done"] is False
    assert a.delete(item).json() == {"ok": True}
    assert a.delete(item).status_code == 404
    assert a.delete(url).json() == {"ok": True}
    assert a.get("/api/lists").json() == []


@pytest.mark.parametrize("bad", ["", "   ", "x" * 501, "a\x00b", None])
def test_bad_text(a, bad):
    lst = a.post("/api/lists", json={"name": "L"}).json()
    assert a.post("/api/lists", json={"name": bad}).status_code == 422
    assert a.post(f"/api/lists/{lst['id']}/items", json={"text": bad}).status_code == 422


def test_lone_surrogate_rejected(a):
    r = a.post("/api/lists", content=b'{"name":"\\ud800"}', headers={"content-type": "application/json"})
    assert r.status_code == 422


def protected(list_id, item_id):
    return [
        ("PUT", f"/api/lists/{list_id}", {"name": "hacked"}),
        ("DELETE", f"/api/lists/{list_id}", None),
        ("POST", f"/api/lists/{list_id}/items", {"text": "hacked"}),
        ("PUT", f"/api/items/{item_id}", {"text": "hacked"}),
        ("PUT", f"/api/items/{item_id}/done", {"done": True}),
        ("DELETE", f"/api/items/{item_id}", None),
    ]


def test_isolation(a, b):
    lst = a.post("/api/lists", json={"name": "Private"}).json()
    item = a.post(f"/api/lists/{lst['id']}/items", json={"text": "Secret"}).json()
    before = a.get("/api/lists").json()
    for method, url, body in protected(lst["id"], item["id"]):
        assert b.request(method, url, json=body).status_code == 404, (method, url)
    assert b.get("/api/lists").json() == []
    anon = TestClient(app)
    calls = protected(lst["id"], item["id"]) + [("GET", "/api/lists", None), ("GET", "/api/auth/me", None),
                                               ("POST", "/api/lists", {"name": "x"})]
    for method, url, body in calls:
        assert anon.request(method, url, json=body).status_code == 401, (method, url)
    assert a.get("/api/lists").json() == before


def test_tampered_cookie():
    assert TestClient(app, cookies={"session": "eyJ1c2VyX2lkIjogMX0=.x.y"}).get("/api/lists").status_code == 401


def test_huge_id(a):
    assert a.delete("/api/lists/99999999999999999999").status_code == 422
```

## Appendix B: frontend code

Final state after Phase 6. All paths are under `frontend/`. The images these files import are already committed in `frontend/src/assets/`.

### `package.json`

```json
{
  "name": "todo-frontend",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "vite",
    "build": "vite build"
  },
  "dependencies": {
    "@fontsource/lexend-deca": "^6.0.0",
    "axios": "^1.23.0",
    "react": "^19.3.1",
    "react-dom": "^19.3.1",
    "react-router": "^8.5.5"
  },
  "devDependencies": {
    "@vitejs/plugin-react": "^6.4.0",
    "vite": "^8.4.6"
  }
}
```

### `vite.config.js`

```js
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: { proxy: { "/api": "http://127.0.0.1:8000" } },
});
```

### `index.html`

```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>To-Do Lists</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.jsx"></script>
  </body>
</html>
```

### `src/main.jsx`

```jsx
import { createRoot } from "react-dom/client";
import { HashRouter } from "react-router";
import "@fontsource/lexend-deca/400.css";
import "@fontsource/lexend-deca/600.css";
import App from "./App.jsx";
import "./styles.css";

createRoot(document.getElementById("root")).render(
  <HashRouter>
    <App />
  </HashRouter>,
);
```

### `src/api.js`

```js
import axios from "axios";

const http = axios.create({ baseURL: "/api", timeout: 15000 });

let onSignedOut = () => {};
export const setSignedOutHandler = (handler) => { onSignedOut = handler; };

http.interceptors.response.use(
  (response) => response.data,
  (error) => {
    const status = error.response?.status;
    if (status === 401) onSignedOut();
    const failure = new Error(
      error.response?.data?.detail ??
        (error.response ? "Something went wrong. Please try again." : "Cannot reach the server. Check your connection."),
    );
    failure.status = status;
    failure.fields = error.response?.data?.errors ?? {};
    return Promise.reject(failure);
  },
);

export const api = {
  signup: (email, password) => http.post("/auth/signup", { email, password }),
  login: (email, password) => http.post("/auth/login", { email, password }),
  logout: () => http.post("/auth/logout"),
  me: () => http.get("/auth/me"),

  getLists: () => http.get("/lists"),
  createList: (name) => http.post("/lists", { name }),
  renameList: (id, name) => http.put(`/lists/${id}`, { name }),
  deleteList: (id) => http.delete(`/lists/${id}`),

  addItem: (listId, text) => http.post(`/lists/${listId}/items`, { text }),
  editItem: (id, text) => http.put(`/items/${id}`, { text }),
  setDone: (id, done) => http.put(`/items/${id}/done`, { done }),
  deleteItem: (id) => http.delete(`/items/${id}`),
};
```

### `src/App.jsx`

```jsx
import { useEffect, useState } from "react";
import { Navigate, Route, Routes } from "react-router";
import { api, setSignedOutHandler } from "./api.js";
import AuthPage from "./AuthPage.jsx";
import HomePage from "./HomePage.jsx";
import ListFormPage from "./ListFormPage.jsx";
import ListPage from "./ListPage.jsx";
import ListsLayout from "./ListsLayout.jsx";
import WelcomePage from "./WelcomePage.jsx";

export default function App() {
  const [user, setUser] = useState(undefined); // undefined = checking, null = signed out
  const [error, setError] = useState("");

  useEffect(() => {
    setSignedOutHandler(() => setUser(null));
    api.me().then(setUser).catch((e) => { if (e.status !== 401) setError(e.message); });
  }, []);

  if (user === undefined) {
    return <main className="screen">{error ? <p role="alert" className="error">{error}</p> : <p>Loading…</p>}</main>;
  }
  const guest = (page) => (user ? <Navigate to="/lists" replace /> : page);
  return (
    <Routes>
      <Route path="/" element={guest(<WelcomePage />)} />
      <Route path="/login" element={guest(<AuthPage key="login" mode="login" onLogin={setUser} />)} />
      <Route path="/signup" element={guest(<AuthPage key="signup" mode="signup" onLogin={setUser} />)} />
      <Route
        path="/lists"
        element={user ? <ListsLayout user={user} onLogout={() => setUser(null)} /> : <Navigate to="/login" replace />}
      >
        <Route index element={<HomePage />} />
        <Route path="new" element={<ListFormPage key="new" />} />
        <Route path=":id" element={<ListPage />} />
        <Route path=":id/edit" element={<ListFormPage key="edit" />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
```

### `src/ui.jsx`

```jsx
import { Link } from "react-router";
import arrowDark from "./assets/icons/arrow-dark.svg";
import bookOrange from "./assets/icons/book-orange.svg";
import bookYellow from "./assets/icons/book-yellow.svg";
import briefcase from "./assets/icons/briefcase.svg";
import userOctagon from "./assets/icons/user-octagon.svg";

// The API has no category field, so each list takes a fixed look from its ID.
const LOOKS = [
  { name: "pink", icon: briefcase },
  { name: "violet", icon: userOctagon },
  { name: "orange", icon: bookOrange },
  { name: "yellow", icon: bookYellow },
];
export const lookOf = (list) => LOOKS[list.id % LOOKS.length];

export function progressOf(items) {
  const total = items.length;
  const done = items.filter((item) => item.done).length;
  return { total, done, open: total - done, percent: total ? Math.round((done / total) * 100) : 0 };
}

export function ListIcon({ list }) {
  const look = lookOf(list);
  return <span className={`tile ${look.name}`}><img src={look.icon} alt="" /></span>;
}

export function ProgressRing({ percent, size, stroke }) {
  const circle = { cx: size / 2, cy: size / 2, r: (size - stroke) / 2, fill: "none", strokeWidth: stroke };
  return (
    <span className="ring" style={{ width: size, height: size }}>
      <svg width={size} height={size} aria-hidden="true">
        <circle className="ring-track" {...circle} />
        {percent > 0 && (
          <circle className="ring-value" {...circle} pathLength="100" strokeDasharray={`${percent} 100`}
            strokeLinecap="round" transform={`rotate(-90 ${size / 2} ${size / 2})`} />
        )}
      </svg>
      <span>{percent}%</span>
    </span>
  );
}

export function ScreenHeader({ title, back }) {
  return (
    <header className="screen-header">
      <Link className="icon-button" to={back} aria-label="Back"><img src={arrowDark} alt="" /></Link>
      <h1>{title}</h1>
    </header>
  );
}

export function Field({ label, ...input }) {
  return (
    <label className="field">
      <span>{label}</span>
      <input {...input} />
    </label>
  );
}
```

### `src/WelcomePage.jsx`

```jsx
import { Link } from "react-router";
import arrowWhite from "./assets/icons/arrow-white.svg";

const files = import.meta.glob("./assets/onboarding/*", { eager: true, import: "default", query: "?url" });

// [file, left, top, width, height, transform] on the 375 px wide Figma frame.
// Glow boxes include the blur that extends past the original ellipse.
const ART = [
  ["glow-lavender.svg", 233, 132, 260, 260],
  ["glow-blue.svg", -24, 324, 258, 258],
  ["glow-green.svg", -115, 26, 270, 270],
  ["glow-yellow.svg", 163, -100, 270, 270],
  ["glow-orange.svg", 140, 667, 258, 258],
  ["woman.png", 131, 147, 159, 184],
  ["vase.png", 79, 279, 36, 52],
  ["stopwatch.png", 104, 69, 40, 50],
  ["notifications.png", 245, 225, 62, 42, "scaleX(-1)"],
  ["pie-chart.png", 84, 180, 26, 26],
  ["coffee-cup.png", 67, 310, 18, 22, "scaleX(-1)"],
  ["calendar.png", 278.6, 139.2, 31.35, 26.6, "rotate(12.86deg)"],
  ["dot-yellow.svg", 250, 383, 8, 8],
  ["dot-pink.svg", 138, 391, 8, 8],
  ["dot-blue.svg", 252, 73, 8, 8],
  ["dot-violet-small.svg", 202, 92, 4, 4],
  ["dot-green-small.svg", 281, 362, 4, 4],
  ["dot-blue-small.svg", 176, 405, 4, 4],
];

export default function WelcomePage() {
  return (
    <main className="screen welcome">
      <div className="art" aria-hidden="true">
        {ART.map(([file, left, top, width, height, transform]) => (
          <img key={file} src={files[`./assets/onboarding/${file}`]} alt="" style={{ left, top, width, height, transform }} />
        ))}
      </div>
      <h1>Task Management &<br />To-Do List</h1>
      <p>Create lists, add items and tick them off. Your lists are the same on every device.</p>
      <Link className="primary" to="/signup">Let’s Start<img src={arrowWhite} alt="" /></Link>
      <p>Already have an account? <Link to="/login">Log in</Link></p>
    </main>
  );
}
```

### `src/AuthPage.jsx`

```jsx
import { useState } from "react";
import { Link } from "react-router";
import { api } from "./api.js";
import { Field, ScreenHeader } from "./ui.jsx";

export default function AuthPage({ mode, onLogin }) {
  const signingUp = mode === "signup";
  const title = signingUp ? "Sign up" : "Log in";
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event) {
    event.preventDefault();
    if (!email.trim() || !password) return setError("Enter your email and password.");
    if (signingUp && password.length < 8) return setError("Password must be 8 to 128 characters.");
    setBusy(true);
    setError("");
    try {
      if (signingUp) await api.signup(email.trim(), password);
      onLogin(await api.login(email.trim(), password));
    } catch (e) {
      setError(Object.values(e.fields).join(" ") || e.message);
      setBusy(false);
    }
  }

  return (
    <main className="screen">
      <ScreenHeader title={title} back="/" />
      <form className="stack" onSubmit={submit} noValidate>
        <Field label="Email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        <Field label={signingUp ? "Password (at least 8 characters)" : "Password"} type="password"
          autoComplete={signingUp ? "new-password" : "current-password"}
          value={password} onChange={(e) => setPassword(e.target.value)} />
        {error && <p role="alert" className="error">{error}</p>}
        <button className="primary" disabled={busy}>{title}</button>
      </form>
      <p className="centre">
        {signingUp ? "Already have an account? " : "New here? "}
        <Link to={signingUp ? "/login" : "/signup"}>{signingUp ? "Log in" : "Create an account"}</Link>
      </p>
    </main>
  );
}
```

### `src/ListsLayout.jsx`

```jsx
import { useCallback, useEffect, useState } from "react";
import { NavLink, Outlet, useLocation } from "react-router";
import { api } from "./api.js";
import add from "./assets/icons/add.svg";
import arrowDark from "./assets/icons/arrow-dark.svg";
import home from "./assets/icons/home.svg";
import homeActive from "./assets/icons/home-active.svg";

// Owns the lists for every signed-in screen, plus the bottom bar.
export default function ListsLayout({ user, onLogout }) {
  const [lists, setLists] = useState(null);
  const [error, setError] = useState("");
  const { pathname } = useLocation();
  const showBar = !pathname.endsWith("/new") && !pathname.endsWith("/edit");

  // Runs a change, then reloads from the server.
  // Returns the API result, or undefined if the change failed.
  const run = useCallback(async (change) => {
    let result;
    let message = "";
    try {
      result = await change?.();
    } catch (e) {
      message = e.message;
    }
    try {
      setLists(await api.getLists());
    } catch (e) {
      message ||= e.message;
    }
    setError(message);
    return result;
  }, []);

  useEffect(() => { run(); }, [run]);
  useEffect(() => { setError(""); window.scrollTo(0, 0); }, [pathname]);

  async function logout() {
    try {
      await api.logout();
      onLogout();
    } catch (e) {
      setError(e.message);
    }
  }

  return (
    <>
      <main className={showBar ? "screen with-bar" : "screen"}>
        {error && <p role="alert" className="error">{error}</p>}
        {lists ? <Outlet context={{ user, lists, run }} /> : !error && <p>Loading…</p>}
      </main>
      {showBar && (
        <nav className="bar" aria-label="Main">
          <NavLink to="/lists" end>
            {({ isActive }) => <><img src={isActive ? homeActive : home} alt="" />Home</>}
          </NavLink>
          <NavLink className="add" to="/lists/new" aria-label="New list"><img src={add} alt="" /></NavLink>
          <button onClick={logout}><img className="flip" src={arrowDark} alt="" />Log out</button>
        </nav>
      )}
    </>
  );
}
```

### `src/HomePage.jsx`

```jsx
import { Link, useOutletContext } from "react-router";
import { ListIcon, lookOf, ProgressRing, progressOf } from "./ui.jsx";

const plural = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`;

export default function HomePage() {
  const { user, lists } = useOutletContext();
  const all = progressOf(lists.flatMap((list) => list.items));
  const started = lists.filter((list) => { const { done, open } = progressOf(list.items); return done && open; });
  const next = lists.find((list) => progressOf(list.items).open);

  return (
    <>
      <header className="greeting">
        <span className="avatar" aria-hidden="true">{user.email[0].toUpperCase()}</span>
        <div>Hello!<strong>{user.email}</strong></div>
      </header>

      <section className="summary" aria-label="Overall progress">
        <div>
          <p>{all.total === 0 ? "Nothing to do yet." : all.open === 0 ? "All done. Nice work!" : `${all.done} of ${plural(all.total, "item")} done`}</p>
          {next && <Link className="secondary" to={`/lists/${next.id}`}>View next list</Link>}
        </div>
        <ProgressRing percent={all.percent} size={76} stroke={8} />
      </section>

      {started.length > 0 && (
        <section>
          <h2>In Progress <span className="count">{started.length}</span></h2>
          <div className="carousel">
            {started.map((list) => {
              const { open, percent } = progressOf(list.items);
              return (
                <Link key={list.id} className={`progress-card ${lookOf(list).name}`} to={`/lists/${list.id}`}>
                  <span className="caption">{open} open<ListIcon list={list} /></span>
                  <strong>{list.name}</strong>
                  <span className="track"><span style={{ width: `${percent}%` }} /></span>
                </Link>
              );
            })}
          </div>
        </section>
      )}

      <section>
        <h2>My Lists <span className="count">{lists.length}</span></h2>
        {lists.length === 0 ? (
          <div className="card empty">
            <p>You have no lists yet. Create your first one, for example “Groceries”.</p>
            <Link className="primary" to="/lists/new">Create a list</Link>
          </div>
        ) : (
          <ul className="list-rows">
            {lists.map((list) => {
              const { open, total, percent } = progressOf(list.items);
              return (
                <li key={list.id}>
                  <Link className={`card list-row ${lookOf(list).name}`} to={`/lists/${list.id}`}>
                    <ListIcon list={list} />
                    <span className="list-text">{list.name}<small>{open} open · {plural(total, "item")}</small></span>
                    <ProgressRing percent={percent} size={42} stroke={4} />
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </>
  );
}
```

### `src/ListFormPage.jsx`

```jsx
import { useState } from "react";
import { useNavigate, useOutletContext, useParams } from "react-router";
import { api } from "./api.js";
import { Field, ScreenHeader } from "./ui.jsx";

// Creates a list, or renames the one in the URL.
export default function ListFormPage() {
  const { lists, run } = useOutletContext();
  const { id } = useParams();
  const navigate = useNavigate();
  const [name, setName] = useState(() => lists.find((list) => String(list.id) === id)?.name ?? "");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const title = id ? "Rename List" : "Add List";

  async function submit(event) {
    event.preventDefault();
    if (!name.trim()) return setError("List name cannot be empty.");
    setError("");
    setBusy(true);
    const saved = await run(() => (id ? api.renameList(id, name.trim()) : api.createList(name.trim())));
    setBusy(false);
    if (saved) navigate(`/lists/${saved.id}`, { replace: true });
  }

  return (
    <>
      <ScreenHeader title={title} back={id ? `/lists/${id}` : "/lists"} />
      <form className="stack" onSubmit={submit}>
        <Field label="List Name" maxLength={100} autoFocus value={name} onChange={(e) => setName(e.target.value)} />
        {error && <p role="alert" className="error">{error}</p>}
        <button className="primary" disabled={busy}>{id ? "Save" : "Add List"}</button>
      </form>
    </>
  );
}
```

### `src/ListPage.jsx`

```jsx
import { useState } from "react";
import { Link, useNavigate, useOutletContext, useParams } from "react-router";
import { api } from "./api.js";
import { Field, progressOf, ScreenHeader } from "./ui.jsx";

const FILTERS = {
  All: () => true,
  "To do": (item) => !item.done,
  Completed: (item) => item.done,
};

export default function ListPage() {
  const { lists, run } = useOutletContext();
  const { id } = useParams();
  const navigate = useNavigate();
  const [filter, setFilter] = useState("All");
  const list = lists.find((candidate) => String(candidate.id) === id);

  if (!list) {
    return (
      <>
        <ScreenHeader title="List not found" back="/lists" />
        <p className="centre">This list does not exist or has been deleted.</p>
      </>
    );
  }

  async function remove() {
    if (!window.confirm(`Delete “${list.name}” and all its items?`)) return;
    if (await run(() => api.deleteList(list.id))) navigate("/lists", { replace: true });
  }

  const { open } = progressOf(list.items);
  const shown = list.items.filter(FILTERS[filter]);

  return (
    <>
      <ScreenHeader title={list.name} back="/lists" />
      <div className="list-actions">
        <span className="count">{open} open</span>
        <Link className="text-button" to={`/lists/${list.id}/edit`}>Rename list</Link>
        <button className="text-button danger" onClick={remove}>Delete list</button>
      </div>
      <ItemForm label="New item" button="Add" onSave={(text) => run(() => api.addItem(list.id, text))} />
      <div className="chips" role="group" aria-label="Filter items">
        {Object.keys(FILTERS).map((name) => (
          <button key={name} aria-pressed={filter === name} onClick={() => setFilter(name)}>{name}</button>
        ))}
      </div>
      {shown.length === 0 && (
        <p className="centre">{list.items.length ? "No items match this filter." : "No items yet. Add your first one above."}</p>
      )}
      <ul className="items">
        {shown.map((item) => <ItemCard key={item.id} item={item} run={run} />)}
      </ul>
    </>
  );
}

function ItemCard({ item, run }) {
  const [editing, setEditing] = useState(false);

  async function edit(text) {
    const saved = await run(() => api.editItem(item.id, text));
    if (saved) setEditing(false);
    return saved;
  }

  if (editing) {
    return (
      <li>
        <ItemForm label="Item text" initial={item.text} button="Save" onSave={edit} onCancel={() => setEditing(false)} />
      </li>
    );
  }
  return (
    <li className={item.done ? "card item done" : "card item"}>
      <label>
        <input type="checkbox" checked={item.done}
          onChange={(e) => { const { checked } = e.target; run(() => api.setDone(item.id, checked)); }} />
        <span>{item.text}</span>
      </label>
      <div className="item-actions">
        <span className="badge">{item.done ? "Done" : "To-do"}</span>
        <button className="text-button" onClick={() => setEditing(true)} aria-label={`Edit ${item.text}`}>Edit</button>
        <button className="text-button danger" onClick={() => run(() => api.deleteItem(item.id))} aria-label={`Delete ${item.text}`}>Delete</button>
      </div>
    </li>
  );
}

// onSave returns a falsy value when the save failed, so the typed text is kept for another try.
function ItemForm({ label, initial = "", button, onSave, onCancel }) {
  const [text, setText] = useState(initial);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event) {
    event.preventDefault();
    if (!text.trim()) return setError(`${label} cannot be empty.`);
    setError("");
    setBusy(true);
    const saved = await onSave(text.trim());
    setBusy(false);
    if (saved && !onCancel) setText("");
  }

  return (
    <form className="item-form" onSubmit={submit}>
      <Field label={label} maxLength={500} autoFocus={Boolean(onCancel)} value={text} onChange={(e) => setText(e.target.value)} />
      <button className="primary" disabled={busy}>{button}</button>
      {onCancel && <button type="button" className="text-button" onClick={onCancel}>Cancel</button>}
      {error && <p role="alert" className="error">{error}</p>}
    </form>
  );
}
```

### `src/styles.css`

```css
/* Design tokens from the Figma file. Use these, never raw values, in the rules below. */
:root {
  --violet: #5f33e1;
  --violet-pale: #ede8ff;
  --bar: #eee9ff;
  --ink: #24252c;
  --muted: #6e6a7c;
  --surface: #fff;
  --error: #b3261e;
  --todo-text: #005fb3; /* darker than Figma's #0087ff, for contrast */
  --todo-bg: #e3f2ff;
  --shadow: 0 4px 32px rgb(0 0 0 / 4%);
  --glow: 0 12px 24px -8px rgb(95 51 225 / 45%);
  --radius: 15px;
  --margin: 22px;
  --gap: 16px;
}
.pink { --accent: #f478b8; --tint: #ffe4f2; }
.violet { --accent: #9260f4; --tint: #ede4ff; }
.orange { --accent: #ff9142; --tint: #ffe6d4; }
.yellow { --accent: #ffd12e; --tint: #fff6d4; }

/* Base */
* { box-sizing: border-box; }
body { margin: 0; background: var(--surface); color: var(--ink); font: 14px/1.3 "Lexend Deca", system-ui, sans-serif; }
body::before { content: ""; position: fixed; inset: 0; z-index: -1; background: url("./assets/background.svg") center / cover; }
h1, h2 { margin: 0; font-size: 19px; font-weight: 600; }
h2 { display: flex; align-items: center; gap: 8px; margin: 24px 0 var(--gap); }
strong { font-weight: 600; }
ul { margin: 0; padding: 0; list-style: none; }
a { color: var(--violet); }
button, input { font: inherit; color: inherit; }
button { border: 0; background: none; cursor: pointer; }
button:disabled { opacity: 0.6; cursor: default; }
:focus-visible { outline: 3px solid var(--violet); outline-offset: 2px; }

/* Layout */
.screen { max-width: 760px; min-height: 100dvh; margin: 0 auto; padding: 28px var(--margin); }
.with-bar { padding-bottom: calc(110px + env(safe-area-inset-bottom)); }
.stack { display: grid; gap: 24px; }
.centre { text-align: center; color: var(--muted); }
.error { margin: 0; color: var(--error); }
main > .error { margin-bottom: var(--gap); }

/* Shared controls */
.primary { position: relative; display: flex; align-items: center; justify-content: center; min-height: 52px; padding: 8px 20px; border-radius: 14px; background: var(--violet); box-shadow: var(--glow); color: #fff; font-size: 19px; font-weight: 600; text-decoration: none; }
.primary img { position: absolute; right: 24px; transform: rotate(180deg); }
.secondary, .text-button { display: inline-flex; align-items: center; min-height: 44px; border-radius: 9px; color: var(--violet); font-weight: 600; text-decoration: none; }
.secondary { padding: 0 20px; background: var(--violet-pale); }
.text-button { padding: 0 8px; }
.text-button.danger { color: var(--error); }
.icon-button { display: grid; place-items: center; width: 44px; height: 44px; }
.card { border-radius: var(--radius); background: var(--surface); box-shadow: var(--shadow); }
.count { padding: 2px 6px; border-radius: 9px; background: var(--violet-pale); color: var(--violet); font-size: 11px; font-weight: 400; }
.tile { display: grid; flex: none; place-items: center; width: 34px; height: 34px; border-radius: 9px; background: var(--tint); }
.ring { position: relative; display: grid; flex: none; place-items: center; font-size: 11px; }
.ring svg { position: absolute; inset: 0; }
.ring-track { stroke: var(--tint); }
.ring-value { stroke: var(--accent); }
.field { display: grid; gap: 2px; padding: 12px var(--gap); border-radius: var(--radius); background: var(--surface); box-shadow: var(--shadow); }
.field:focus-within { outline: 2px solid var(--violet); }
.field span { color: var(--muted); font-size: 11px; }
.field input { width: 100%; min-width: 0; padding: 2px 0; border: 0; outline: 0; background: none; font-size: 16px; } /* 16px stops iOS zooming in */
.screen-header { display: grid; grid-template-columns: 44px 1fr 44px; align-items: center; min-height: 44px; margin: -10px -10px 20px; }
.screen-header h1 { overflow-wrap: anywhere; min-width: 0; text-align: center; }

/* Welcome */
body:has(.welcome)::before { content: none; } /* This screen draws its own glows */
.welcome { display: flex; flex-direction: column; align-items: center; gap: 24px; padding-top: 0; overflow: hidden; text-align: center; }
.welcome h1 { font-size: 24px; }
.welcome p { max-width: 280px; margin: 0; color: var(--muted); }
.welcome .primary { width: 100%; max-width: 331px; }
.art { position: relative; flex: none; width: 375px; height: 489px; margin: 0 calc(-1 * var(--margin)); }
.art img { position: absolute; object-fit: contain; }
.welcome > :not(.art) { position: relative; }
@media (max-height: 780px) { .art { zoom: 0.72; } }

/* Home */
.greeting { display: flex; align-items: center; gap: var(--gap); margin-bottom: 24px; }
.greeting div { min-width: 0; }
.greeting strong { display: block; overflow: hidden; font-size: 19px; text-overflow: ellipsis; white-space: nowrap; }
.avatar { display: grid; flex: none; place-items: center; width: 46px; height: 46px; border-radius: 50%; background: var(--violet); color: #fff; font-size: 19px; font-weight: 600; }
.summary { --accent: var(--bar); --tint: #8764ff; display: flex; align-items: center; justify-content: space-between; gap: var(--gap); min-height: 146px; padding: 22px; padding-right: 48px; border-radius: 24px; background: var(--violet); color: #fff; }
.summary p { margin: 0 0 var(--gap); }
.summary .ring { font-size: 14px; }
.carousel { display: flex; gap: var(--gap); margin: 0 calc(-1 * var(--margin)); padding: 0 var(--margin); overflow-x: auto; scrollbar-width: none; }
.progress-card { display: flex; flex: none; flex-direction: column; justify-content: space-between; width: 202px; min-height: 116px; padding: 12px var(--gap) var(--gap); border-radius: 19px; background: var(--tint); color: var(--ink); text-decoration: none; }
.progress-card strong { display: -webkit-box; overflow: hidden; font-weight: 400; overflow-wrap: anywhere; -webkit-box-orient: vertical; -webkit-line-clamp: 2; }
.progress-card .caption { display: flex; align-items: center; justify-content: space-between; font-size: 11px; }
.progress-card .tile { width: 24px; height: 24px; border-radius: 7px; background: var(--surface); }
.progress-card .tile img { width: 14px; height: 14px; }
.track { height: 6px; border-radius: 3px; background: var(--surface); }
.track span { display: block; height: 100%; border-radius: 3px; background: var(--accent); }
.list-rows, .items { display: grid; gap: var(--gap); }
.list-row { display: flex; align-items: center; gap: 12px; min-height: 66px; padding: 12px var(--gap); color: var(--ink); text-decoration: none; }
.list-text { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.list-text small { display: block; margin-top: 4px; color: var(--muted); font-size: 11px; }
.empty { display: grid; gap: var(--gap); padding: 24px; text-align: center; }
.empty p { margin: 0; }

/* List */
.list-actions { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 8px; margin: -12px 0 12px; }
.item-form { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.item-form .field { flex: 1 1 180px; min-width: 0; }
.item-form .error { flex-basis: 100%; }
.chips { display: flex; gap: 12px; margin: 24px calc(-1 * var(--margin)) var(--gap); padding: 5px var(--margin); overflow-x: auto; scrollbar-width: none; }
.chips button { position: relative; flex: none; height: 34px; padding: 0 24px; border-radius: 9px; background: var(--violet-pale); color: var(--violet); }
.chips button::after { content: ""; position: absolute; inset: -5px 0; } /* 34px look, 44px tap area */
.chips [aria-pressed="true"] { background: var(--violet); color: #fff; font-weight: 600; }
.item { min-height: 94px; padding: 8px var(--gap); }
.item label { display: flex; align-items: center; gap: 12px; min-height: 44px; }
.item label span { min-width: 0; overflow-wrap: anywhere; }
.item input { flex: none; width: 24px; height: 24px; margin: 0; accent-color: var(--violet); }
.item-actions { display: flex; align-items: center; margin-right: -8px; }
.badge { margin-right: auto; padding: 3px 8px; border-radius: 9px; background: var(--todo-bg); color: var(--todo-text); font-size: 11px; }
.done label span { color: var(--muted); text-decoration: line-through; }
.done .badge { background: var(--violet-pale); color: var(--violet); }

/* Bottom bar */
.bar { position: fixed; right: 0; bottom: 0; left: 0; display: grid; grid-template-columns: 1fr 56px 1fr; max-width: 760px; min-height: 56px; margin: 0 auto; padding-bottom: env(safe-area-inset-bottom); border-radius: 20px 20px 0 0; background: var(--bar); }
.bar a, .bar button { display: grid; place-items: center; align-content: center; gap: 2px; min-height: 56px; padding: 0; color: var(--ink); font-size: 11px; text-decoration: none; }
.bar .active { color: var(--violet); font-weight: 600; }
.bar .add { align-self: start; justify-self: center; width: 44px; height: 44px; min-height: 0; margin-top: -22px; border-radius: 50%; background: var(--violet); box-shadow: var(--glow); }
.flip { margin: 6px; transform: rotate(180deg); } /* 18x12 glyph in a 24px box */

/* The Figma file has no desktop screen: same components, two columns. */
@media (min-width: 700px) {
  .list-rows, .items { grid-template-columns: 1fr 1fr; align-items: start; }
  .stack { max-width: 420px; margin: 0 auto; }
}
```

## Appendix C: build and repository files

### `requirements.txt`

```text
fastapi==0.168.5
starlette==1.11.2
uvicorn==0.58.0
sqlalchemy==2.1.10
psycopg[binary]==3.3.11
pydantic[email]==2.14.4
pwdlib[argon2]==0.4.2
itsdangerous==2.2.0
```

### `requirements-dev.txt`

```text
-r requirements.txt
pytest==9.2.0
httpx2==2.18.2
```

### `Dockerfile`

```dockerfile
FROM node:22-slim AS ui
WORKDIR /ui
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

FROM python:3.13-slim
WORKDIR /app
ENV PYTHONUNBUFFERED=1
COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
COPY main.py ./
COPY --from=ui /ui/dist ./static
RUN useradd --system app
USER app
CMD ["sh", "-c", "exec uvicorn main:app --host 0.0.0.0 --port ${PORT:-8000}"]
```

### `.dockerignore`

```text
.git
.env
.venv
*.db
docs
static
**/node_modules
frontend/dist
```

### `.gitignore`

```text
.env
.venv/
__pycache__/
.pytest_cache/
*.db
node_modules/
frontend/dist/
static/
```

### Local setup

Needs Python 3.13 and Node 22.12 or later. Start the backend from the repository root (on Windows, activate with `.venv\Scripts\activate`):

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements-dev.txt
uvicorn main:app --reload --port 8000
```

In a second terminal, start the frontend:

```bash
cd frontend
npm install
npm run dev
```

Open the address Vite prints, normally `http://localhost:5173`. It forwards `/api` to port 8000. No environment variables are needed.

Run the API tests from the repository root with the virtual environment active:

```bash
pytest
```
