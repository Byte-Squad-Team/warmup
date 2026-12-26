# To-Do List Web App

A to-do list web app with user accounts. Sign up, create lists, add items and tick them off, and see the same lists on any device.

> **Status:** design complete, app code not yet added. This repository currently holds the implementation document and the design images. The setup steps below work once the code from the document is in place.

**Live URL:** not deployed yet

![Home screen](docs/design/home-desktop.png)

## Features

- Sign up, log in and log out, with sessions that last 7 days
- Create, rename and delete lists, with a confirmation before deleting
- Add, edit, tick, untick and delete items
- Open item count and progress for each list
- Private data: users can only read or change their own lists
- Layouts for phone and desktop

## Stack and hosting

| Layer | Choice |
| --- | --- |
| Frontend | React, Vite, React Router, Axios |
| Backend | Python, FastAPI, SQLAlchemy |
| Database | PostgreSQL in production, SQLite locally |
| Security | Argon2 password hashing, signed HttpOnly session cookie |
| Hosting | Railway, one Docker service for the API and the UI |

## Run locally

You need Python 3.13 and Node 22.12 or later. No environment variables or database setup are needed.

Clone the repository:

```bash
git clone https://github.com/Byte-Squad-Team/warmup.git
cd warmup
```

Start the backend (on Windows, activate with `.venv\Scripts\activate`):

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements-dev.txt
uvicorn main:app --reload --port 8000
```

In a second terminal, from the `warmup` folder, start the frontend:

```bash
cd frontend
npm install
npm run dev
```

Open the address Vite prints, normally `http://localhost:5173`. API documentation is at `http://localhost:8000/api/docs`.

## Run the tests

From the repository root, with the virtual environment active:

```bash
pytest
```

## Deploy

Railway builds the `Dockerfile` and redeploys on each push to `main`. Set these variables on the app service:

| Variable | Value |
| --- | --- |
| `DATABASE_URL` | Reference to the Railway PostgreSQL service |
| `SECRET_KEY` | Long random string; never commit it |
| `COOKIE_SECURE` | `true` |

Railway sets `PORT` itself. Phase 1 of the implementation document has the full steps.

## Known issues

- No rate limiting on login or sign-up.
- Logging out clears the browser's cookie, but a copied cookie works until its 7 days end.
- No password reset or email verification.
- Sign-up reveals whether an email is already registered.
- Changes made on one device appear on another after a refresh.
- Changing database columns needs a manual migration.

## Documentation

[Technical implementation](docs/TECHNICAL_IMPLEMENTATION.md): API contracts, UI/UX design, development phases and reference code.

## Credits

The interface is adapted from the [Task management & to-do list app](https://www.figma.com/design/5BYn1lQM8WqhQkUAXz6hnR/Task-management---to-do-list-app--Community-?node-id=1-87) template on Figma Community, including its icons and illustrations.
