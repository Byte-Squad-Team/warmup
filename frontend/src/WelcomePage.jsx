import { Link } from "react-router";
import arrowWhite from "./assets/icons/arrow-white.svg";

const files = import.meta.glob("./assets/onboarding/*", { eager: true, import: "default", query: "?url" });

// [file, left, top, width, height, transform] on the 375 px wide Figma frame.
// Glow boxes include the blur that extends past the original ellipse.
const ART = [
  ["glow-lavender.svg", 233, 132, 260, 260],
  ["glow-blue.svg", -24, 324, 258, 258],
  ["glow-green.svg", -115, 26, 270, 270],
  ["glow-yellow.svg", 163, -100, 270, 270],
  ["glow-orange.svg", 140, 667, 258, 258],
  ["woman.png", 131, 147, 159, 184],
  ["vase.png", 79, 279, 36, 52],
  ["stopwatch.png", 104, 69, 40, 50],
  ["notifications.png", 245, 225, 62, 42, "scaleX(-1)"],
  ["pie-chart.png", 84, 180, 26, 26],
  ["coffee-cup.png", 67, 310, 18, 22, "scaleX(-1)"],
  ["calendar.png", 278.6, 139.2, 31.35, 26.6, "rotate(12.86deg)"],
  ["dot-yellow.svg", 250, 383, 8, 8],
  ["dot-pink.svg", 138, 391, 8, 8],
  ["dot-blue.svg", 252, 73, 8, 8],
  ["dot-violet-small.svg", 202, 92, 4, 4],
  ["dot-green-small.svg", 281, 362, 4, 4],
  ["dot-blue-small.svg", 176, 405, 4, 4],
];

export default function WelcomePage() {
  return (
    <main className="screen welcome">
      <div className="art" aria-hidden="true">
        {ART.map(([file, left, top, width, height, transform]) => (
          <img key={file} src={files[`./assets/onboarding/${file}`]} alt="" style={{ left, top, width, height, transform }} />
        ))}
      </div>
      <h1>Task Management &<br />To-Do List</h1>
      <p>Create lists, add items and tick them off. Your lists are the same on every device.</p>
      <Link className="primary" to="/signup">Let’s Start<img src={arrowWhite} alt="" /></Link>
      <p>Already have an account? <Link to="/login">Log in</Link></p>
    </main>
  );
}
