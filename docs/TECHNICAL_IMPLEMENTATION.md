# To-Do List Web App: Technical Implementation

This document turns the approved design and the warm-up brief into buildable work: exact API contracts, seven phases with exit criteria, and reference code for every file.

**Starting point:** the `warmup` repository contains only a one-line `README.md`, so everything below is new. Files go at the repository root (the design's `todo-app/` folder is this repository).

**What has been checked:** the reference code in the appendices was run before it was written here. The 15 API tests pass on SQLite and PostgreSQL 16, and browser tests at 360 px wide cover sign-up, login, lists and items. The Docker image build and the Railway deployment have **not** been run; Phase 1 proves both.

> **Deadline:** the design document gives 23 December 2026 as the submission date, which had passed when this was written on 26 December. Confirm the current deadline with the organisers.

## Contents

1. [Decisions and additions to the design](#1-decisions-and-additions-to-the-design)
2. [Architecture and repository layout](#2-architecture-and-repository-layout)
3. [Data model](#3-data-model)
4. [API contracts](#4-api-contracts)
5. [Frontend contract](#5-frontend-contract)
6. [Configuration](#6-configuration)
7. [Development phases](#7-development-phases)
8. [Requirement traceability](#8-requirement-traceability)
9. [Known limitations](#9-known-limitations)
10. [Appendix A: backend code](#appendix-a-backend-code)
11. [Appendix B: frontend code](#appendix-b-frontend-code)
12. [Appendix C: build and repository files](#appendix-c-build-and-repository-files)

## 1. Decisions and additions to the design

The stack, endpoints, status codes and screens follow the design unchanged. These points were open or would have caused a fault, and are settled here.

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
  frontend/
    index.html  package.json  package-lock.json  vite.config.js
    src/
      main.jsx            Entry point and hash router
      App.jsx             Session check and route protection
      api.js              Every API call and error conversion
      AuthPage.jsx        Log in and sign up
      ListsPage.jsx       Lists screen and reload logic
      ListCard.jsx        One list and its items
      TextForm.jsx        Shared one-field form
      styles.css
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

| Route | Signed out | Signed in |
| --- | --- | --- |
| `#/login`, `#/signup` | Shows the form | Redirects to `#/` |
| `#/` | Redirects to `#/login` | Shows the lists |
| Anything else | Redirects to `#/`, then login | Redirects to `#/` |

| Component | Responsibility |
| --- | --- |
| `App` | Holds `user`: `undefined` while checking, `null` when signed out, otherwise `{email}` |
| `api.js` | One function per endpoint. Failures become an `Error` with `message`, `status` and `fields` |
| `AuthPage` | Both auth forms; checks empty fields and password length before sending |
| `ListsPage` | Loads lists and owns `run(change)`: make a change, reload from the server, show any error |
| `ListCard` | Name, open count, rename, delete with `window.confirm`, and item rows |
| `TextForm` | Create and edit fields; Enter submits; keeps the typed text when a save fails |

Behaviour rules:

- A 401 from any call sets `user` to `null`, which returns the user to login.
- No list markup is rendered until `/api/auth/me` succeeds.
- Done items are struck through and greyed.
- Item text is rendered as React text. Never use `dangerouslySetInnerHTML`.
- Controls are at least 44 px high (checkboxes sit in a 44 px label), inputs use 16 px text, and content is capped at 640 px wide.

## 6. Configuration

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

## 7. Development phases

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
- [ ] Add the frontend shell: `package.json`, `vite.config.js`, `index.html` and a `main.jsx` that renders a title. Run `npm install` and commit `package-lock.json`, which the Dockerfile needs.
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
- [ ] Add `AuthPage.jsx` for both forms.
- [ ] Add a temporary `ListsPage.jsx` with the email and log out button.

**Done when**, on the live URL

- Sign-up leads straight to the lists page, and a refresh stays there.
- Log out returns to login, and opening `#/` afterwards shows login.
- Wrong password, duplicate email and empty fields each show a clear message.

### Phase 4: Lists

**Goal:** endpoints 5 to 8 and their screen.

- [ ] Add the `owned_list` dependency and the four list endpoints.
- [ ] Add `TextForm.jsx`, then the full `ListsPage.jsx` with `run`, the empty state and errors.
- [ ] Add `ListCard.jsx` with rename and confirmed delete.
- [ ] Add the list tests, including user B attempting to rename and delete user A's list.

**Done when**

- Create, rename and delete work live, and cancelling the confirmation keeps the list.
- A second account sees none of the first account's lists.
- User B's requests for user A's list IDs return 404.

### Phase 5: Items and open count

**Goal:** endpoints 9 to 12 and the finished core.

- [ ] Add the `owned_item` dependency and the four item endpoints.
- [ ] Add item rows with checkbox, edit and delete, plus the add-item form.
- [ ] Show the open count and strike through done items.
- [ ] Complete `test_api.py`, including `test_isolation` across every protected route.

**Done when**

- Add, edit, tick, untick and delete work live, and the open count is right after each.
- The same data appears in a second browser.
- All of `test_api.py` passes.

### Phase 6: Hardening and usability

**Goal:** every requirement checked on the live URL.

- [ ] Finish `styles.css` and check at 360 px and desktop widths, including long unbroken text.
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
- No sideways scrolling at 360 px, and every control works by touch.
- Every row of the design's test plan passes on the live URL.

### Phase 7: Documentation and submission

**Goal:** a complete submission.

- [ ] Write `README.md`: what was built, stack and hosting, local setup (Appendix C), known issues (section 9), live URL.
- [ ] Have a teammate follow it from a fresh clone and fix any gap.
- [ ] Create the judges' account on the live URL with at least one list and both done and open items. Give its password in the submission form, not the public repository.
- [ ] Confirm hosting credit and that the service does not sleep during judging.
- [ ] Share the repository with the judges if it is private.
- [ ] Optional: record a demo of up to 3 minutes.

**Done when**

- The live URL, repository link, README and test account are all submitted.
- The live URL and test account work from a device nobody on the team has used.

Stretch goals start only after Phase 7, and only if the core still passes.

## 8. Requirement traceability

| Brief requirement | Endpoint or component | Phase | Automated API test |
| --- | --- | --- | --- |
| Auth 1: sign up | 1, `AuthPage` | 2, 3 | `test_signup_does_not_log_in`, `test_auth_flow` |
| Auth 2: log in and out | 2, 3 | 2, 3 | `test_auth_flow` |
| Auth 3: session persists | Cookie, 4, `App` | 2, 3 | `test_cookie_flags` |
| Auth 4: signed-out visitors blocked | `current_user`, `App` | 2, 3 | `test_isolation`, `test_tampered_cookie` |
| Auth 5: clear errors | 401, 409, 422 | 2, 3 | `test_auth_errors` |
| Lists 1–2: create, rename | 6, 7 | 4 | `test_lists_and_items` |
| Lists 3: delete with confirmation | 8, `ListCard` | 4 | Delete only; confirmation is manual |
| Lists 4: only own lists | 5 | 4 | `test_isolation` |
| Items 1–3, 5 | 9–12 | 5 | `test_lists_and_items` |
| Items 4: done looks different | `styles.css` | 5 | Manual |
| Items 6: open count | `ListCard` | 5 | Manual |
| Data 1–2: server storage | PostgreSQL | 2, 5 | Manual, second device |
| Data 3: no cross-user access | `owned_list`, `owned_item` | 4, 5, 6 | `test_isolation` |
| Public HTTPS | Railway | 1 | Manual |
| Responsive, usable | `styles.css` | 6 | Manual |
| Reproducible | README | 7 | Manual, fresh clone |

## 9. Known limitations

Repeat these in the README.

- No rate limiting on login or sign-up.
- Logging out clears the browser's cookie, but a copied cookie stays valid until its 7 days end.
- No password reset or email verification, so a forgotten password means a new account.
- Sign-up reveals whether an email is registered, because the brief requires a duplicate-account error.
- Changes made on one device appear on another after a refresh or the next change.
- Database column changes need a manual migration.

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

Final state after Phase 6. All paths are under `frontend/`.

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
import ListsPage from "./ListsPage.jsx";

export default function App() {
  const [user, setUser] = useState(undefined); // undefined = checking, null = signed out
  const [error, setError] = useState("");

  useEffect(() => {
    setSignedOutHandler(() => setUser(null));
    api.me().then(setUser).catch((e) => { if (e.status !== 401) setError(e.message); });
  }, []);

  if (user === undefined) {
    return <main>{error ? <p role="alert" className="error">{error}</p> : <p>Loading…</p>}</main>;
  }
  const guest = (page) => (user ? <Navigate to="/" replace /> : page);
  return (
    <Routes>
      <Route path="/login" element={guest(<AuthPage key="login" mode="login" onLogin={setUser} />)} />
      <Route path="/signup" element={guest(<AuthPage key="signup" mode="signup" onLogin={setUser} />)} />
      <Route path="/" element={user ? <ListsPage user={user} onLogout={() => setUser(null)} /> : <Navigate to="/login" replace />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
```

### `src/AuthPage.jsx`

```jsx
import { useState } from "react";
import { Link } from "react-router";
import { api } from "./api.js";

export default function AuthPage({ mode, onLogin }) {
  const signingUp = mode === "signup";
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
    <main>
      <h1>{signingUp ? "Sign up" : "Log in"}</h1>
      <form className="stack" onSubmit={submit} noValidate>
        <label>
          Email
          <input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label>
          Password{signingUp && " (at least 8 characters)"}
          <input type="password" autoComplete={signingUp ? "new-password" : "current-password"}
            value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        {error && <p role="alert" className="error">{error}</p>}
        <button className="primary" disabled={busy}>{signingUp ? "Sign up" : "Log in"}</button>
      </form>
      <p>
        {signingUp ? "Already have an account? " : "New here? "}
        <Link to={signingUp ? "/login" : "/signup"}>{signingUp ? "Log in" : "Create an account"}</Link>
      </p>
    </main>
  );
}
```

### `src/TextForm.jsx`

```jsx
import { useState } from "react";

// One-field form used to create and edit lists and items.
// onSave returns true when the save worked, so failed input is kept for another try.
export default function TextForm({ label, initial = "", maxLength, button, onSave, onCancel }) {
  const [value, setValue] = useState(initial);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event) {
    event.preventDefault();
    if (!value.trim()) return setError(`${label} cannot be empty.`);
    setError("");
    setBusy(true);
    const saved = await onSave(value.trim());
    setBusy(false);
    if (saved) setValue(onCancel ? value : "");
  }

  return (
    <form className="row" onSubmit={submit}>
      <input aria-label={label} placeholder={label} maxLength={maxLength} autoFocus={Boolean(onCancel)}
        value={value} onChange={(e) => setValue(e.target.value)} />
      <button className="primary" disabled={busy}>{button}</button>
      {onCancel && <button type="button" onClick={onCancel}>Cancel</button>}
      {error && <p role="alert" className="error">{error}</p>}
    </form>
  );
}
```

### `src/ListsPage.jsx`

```jsx
import { useCallback, useEffect, useState } from "react";
import { api } from "./api.js";
import ListCard from "./ListCard.jsx";
import TextForm from "./TextForm.jsx";

export default function ListsPage({ user, onLogout }) {
  const [lists, setLists] = useState(null);
  const [error, setError] = useState("");

  // Runs a change, then reloads from the server. Returns true if the change worked.
  const run = useCallback(async (change) => {
    let saved = true;
    let message = "";
    try {
      await change?.();
    } catch (e) {
      saved = false;
      message = e.message;
    }
    try {
      setLists(await api.getLists());
    } catch (e) {
      message ||= e.message;
    }
    setError(message);
    return saved;
  }, []);

  useEffect(() => { run(); }, [run]);

  async function logout() {
    try {
      await api.logout();
      onLogout();
    } catch (e) {
      setError(e.message);
    }
  }

  return (
    <main>
      <header>
        <h1>My lists</h1>
        <span className="muted">{user.email}</span>
        <button onClick={logout}>Log out</button>
      </header>
      {error && <p role="alert" className="error">{error}</p>}
      <TextForm label="New list name" maxLength={100} button="Add list" onSave={(name) => run(() => api.createList(name))} />
      {lists === null && !error && <p>Loading…</p>}
      {lists?.length === 0 && <p className="muted">You have no lists yet. Name your first one above, for example “Groceries”.</p>}
      {lists?.map((list) => <ListCard key={list.id} list={list} run={run} />)}
    </main>
  );
}
```

### `src/ListCard.jsx`

```jsx
import { useState } from "react";
import { api } from "./api.js";
import TextForm from "./TextForm.jsx";

export default function ListCard({ list, run }) {
  const [renaming, setRenaming] = useState(false);
  const open = list.items.filter((item) => !item.done).length;

  async function rename(name) {
    const saved = await run(() => api.renameList(list.id, name));
    if (saved) setRenaming(false);
    return saved;
  }

  function remove() {
    if (window.confirm(`Delete “${list.name}” and all its items?`)) run(() => api.deleteList(list.id));
  }

  return (
    <section className="card">
      {renaming ? (
        <TextForm label="List name" initial={list.name} maxLength={100} button="Save" onSave={rename} onCancel={() => setRenaming(false)} />
      ) : (
        <div className="row">
          <h2>{list.name}</h2>
          <span className="muted">{open} open</span>
          <button onClick={() => setRenaming(true)} aria-label={`Rename list ${list.name}`}>Rename</button>
          <button className="danger" onClick={remove} aria-label={`Delete list ${list.name}`}>Delete</button>
        </div>
      )}
      <ul>
        {list.items.map((item) => <ItemRow key={item.id} item={item} run={run} />)}
      </ul>
      <TextForm label="New item" maxLength={500} button="Add" onSave={(text) => run(() => api.addItem(list.id, text))} />
    </section>
  );
}

function ItemRow({ item, run }) {
  const [editing, setEditing] = useState(false);

  async function edit(text) {
    const saved = await run(() => api.editItem(item.id, text));
    if (saved) setEditing(false);
    return saved;
  }

  if (editing) {
    return (
      <li>
        <TextForm label="Item text" initial={item.text} maxLength={500} button="Save" onSave={edit} onCancel={() => setEditing(false)} />
      </li>
    );
  }
  return (
    <li className="row">
      <label className={item.done ? "item done" : "item"}>
        <input type="checkbox" checked={item.done} onChange={(e) => { const { checked } = e.target; run(() => api.setDone(item.id, checked)); }} />
        <span>{item.text}</span>
      </label>
      <button onClick={() => setEditing(true)} aria-label={`Edit ${item.text}`}>Edit</button>
      <button className="danger" onClick={() => run(() => api.deleteItem(item.id))} aria-label={`Delete ${item.text}`}>Delete</button>
    </li>
  );
}
```

### `src/styles.css`

```css
* { box-sizing: border-box; }
body { margin: 0; background: #f4f5f7; color: #1c2430; font: 16px/1.5 system-ui, sans-serif; }
main { max-width: 640px; margin: 0 auto; padding: 16px; }
h1 { margin: 0; font-size: 1.6rem; }
h2 { margin: 0; font-size: 1.15rem; }
header, .row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
header { margin-bottom: 16px; }
h1, h2, .item, .row input:not([type="checkbox"]) { flex: 1 1 160px; min-width: 0; }
h2, .item span, .muted { overflow-wrap: anywhere; min-width: 0; }
.stack { display: grid; gap: 16px; margin: 16px 0; }
.stack label { display: grid; gap: 4px; }
/* 16px inputs stop iOS zooming in; 44px is a comfortable tap height. */
input, button { font: inherit; min-height: 44px; padding: 8px 12px; border: 1px solid #8a94a3; border-radius: 8px; background: #fff; color: inherit; }
input[type="checkbox"] { width: 22px; min-height: 22px; flex: none; margin: 0; }
button { cursor: pointer; }
button:disabled { opacity: 0.6; }
.primary { background: #1f5fbf; border-color: #1f5fbf; color: #fff; }
.danger { color: #b3261e; }
.error { flex-basis: 100%; margin: 8px 0; color: #b3261e; }
.muted { color: #5a6472; }
.card { margin-top: 16px; padding: 16px; background: #fff; border: 1px solid #d9dee5; border-radius: 12px; }
.card ul { margin: 12px 0; padding: 0; list-style: none; }
.card li { padding: 6px 0; }
.item { display: flex; align-items: center; gap: 10px; min-height: 44px; }
.done span { text-decoration: line-through; color: #5a6472; }
li.row { flex-wrap: nowrap; }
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

Not yet built; Phase 1 verifies it.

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
