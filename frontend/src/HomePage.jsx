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
