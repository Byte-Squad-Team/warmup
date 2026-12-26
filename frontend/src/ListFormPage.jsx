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
