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
