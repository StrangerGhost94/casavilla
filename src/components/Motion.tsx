/** "Draw the win": the circle draws itself, then the tick (about half a second). */
export function SuccessTick({ className = "h-12 w-12" }: { className?: string }) {
  return (
    <svg viewBox="0 0 52 52" className={`success-tick ${className}`} aria-hidden>
      <circle cx="26" cy="26" r="23" pathLength={100} className="success-tick-circle" />
      <path d="M15 27.5l7.5 7.5L37.5 19" pathLength={100} className="success-tick-check" />
    </svg>
  );
}
