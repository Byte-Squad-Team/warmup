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
