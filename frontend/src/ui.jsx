import { Link } from "react-router";
import arrowDark from "./assets/icons/arrow-dark.svg";
import bookOrange from "./assets/icons/book-orange.svg";
import bookYellow from "./assets/icons/book-yellow.svg";
import briefcase from "./assets/icons/briefcase.svg";
import userOctagon from "./assets/icons/user-octagon.svg";

// The API has no category field, so each list takes a fixed look from its ID.
const LOOKS = [
  { name: "pink", icon: briefcase },
  { name: "violet", icon: userOctagon },
  { name: "orange", icon: bookOrange },
  { name: "yellow", icon: bookYellow },
];
export const lookOf = (list) => LOOKS[list.id % LOOKS.length];

export function progressOf(items) {
  const total = items.length;
  const done = items.filter((item) => item.done).length;
  return { total, done, open: total - done, percent: total ? Math.round((done / total) * 100) : 0 };
}

export function ListIcon({ list }) {
  const look = lookOf(list);
  return <span className={`tile ${look.name}`}><img src={look.icon} alt="" /></span>;
}

export function ProgressRing({ percent, size, stroke }) {
  const circle = { cx: size / 2, cy: size / 2, r: (size - stroke) / 2, fill: "none", strokeWidth: stroke };
  return (
    <span className="ring" style={{ width: size, height: size }}>
      <svg width={size} height={size} aria-hidden="true">
        <circle className="ring-track" {...circle} />
        {percent > 0 && (
          <circle className="ring-value" {...circle} pathLength="100" strokeDasharray={`${percent} 100`}
            strokeLinecap="round" transform={`rotate(-90 ${size / 2} ${size / 2})`} />
        )}
      </svg>
      <span>{percent}%</span>
    </span>
  );
}

export function ScreenHeader({ title, back }) {
  return (
    <header className="screen-header">
      <Link className="icon-button" to={back} aria-label="Back"><img src={arrowDark} alt="" /></Link>
      <h1>{title}</h1>
    </header>
  );
}

export function Field({ label, ...input }) {
  return (
    <label className="field">
      <span>{label}</span>
      <input {...input} />
    </label>
  );
}
