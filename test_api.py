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
