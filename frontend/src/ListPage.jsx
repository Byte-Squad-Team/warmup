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
