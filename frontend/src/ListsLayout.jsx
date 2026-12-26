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
