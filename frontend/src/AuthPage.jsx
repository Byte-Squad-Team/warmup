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
