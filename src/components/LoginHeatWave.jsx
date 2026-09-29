import React, { useEffect, useRef, useState } from 'react';
import { motion, useMotionValue, useMotionValueEvent, useSpring } from 'motion/react';

const HOME = { x: 255, y: 55 };
const SPRING = { stiffness: 150, damping: 18, mass: .65 };

function Contour({ index, x, y, hovering }) {
  const hitArea = useRef(null);
  const wasHit = useRef(false);
  const [hit, setHit] = useState(false);
  const peakY = HOME.y + index * 4;
  const path = `M0 ${165 + index * 6} C80 ${165 + index * 6}, 90 ${120 - index * 5}, 150 ${120 - index * 5} S${HOME.x - 35} ${peakY}, ${HOME.x} ${peakY} S345 ${145 + index * 4}, 480 ${90 + index * 9}`;

  function updateHighlight() {
    // Use the animated dot's actual position, not the cursor target. The wider
    // invisible stroke accounts for the dot's five-unit radius when it touches.
    const touching = Boolean(hovering.get() && hitArea.current?.isPointInStroke(new DOMPoint(x.get(), y.get())));
    if (touching !== wasHit.current) { wasHit.current = touching; setHit(touching); }
  }
  useMotionValueEvent(x, 'change', updateHighlight);
  useMotionValueEvent(y, 'change', updateHighlight);
  useMotionValueEvent(hovering, 'change', updateHighlight);

  return <>
    <path ref={hitArea} d={path} stroke="transparent" strokeWidth="11" pointerEvents="none" />
    <path className={`login-wave-contour${hit ? ' is-hit' : ''}`} d={path} stroke="url(#login-wave)" opacity={.7 - index * .06} />
  </>;
}

export default function LoginHeatWave() {
  const reducedMotion = useRef(window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const x = useSpring(HOME.x, SPRING);
  const y = useSpring(HOME.y, SPRING);
  const hovering = useMotionValue(false);

  useEffect(() => {
    const preference = window.matchMedia('(prefers-reduced-motion: reduce)');
    function updatePreference() {
      reducedMotion.current = preference.matches;
      if (preference.matches) { hovering.set(false); x.jump(HOME.x); y.jump(HOME.y); }
    }
    updatePreference();
    preference.addEventListener('change', updatePreference);
    return () => preference.removeEventListener('change', updatePreference);
  }, [x, y, hovering]);

  function reset() { hovering.set(false); x.set(HOME.x); y.set(HOME.y); }

  function move(event) {
    if (reducedMotion.current || event.pointerType === 'touch') return;
    // Convert pointer coordinates into SVG space so the response stays consistent
    // when the artwork scales with the desktop or tablet layout.
    const matrix = event.currentTarget.getScreenCTM();
    if (!matrix) return;
    const pointer = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    hovering.set(true);
    // Follow the cursor across the artwork, keeping the dot inside
    // the viewBox. The springs provide a gentle trailing motion.
    x.set(Math.max(16, Math.min(464, pointer.x)));
    y.set(Math.max(16, Math.min(180, pointer.y)));
  }

  return <div className="login-visual" aria-hidden="true">
    <svg viewBox="0 0 480 230" fill="none" onPointerMove={move} onPointerLeave={reset} onPointerCancel={reset}>
      <defs><linearGradient id="login-wave" x1="0" y1="0" x2="480" y2="0" gradientUnits="userSpaceOnUse"><stop stopColor="#f97316" stopOpacity="0" /><stop offset=".5" stopColor="#fb995d" /><stop offset="1" stopColor="#f97316" stopOpacity="0" /></linearGradient></defs>
      <rect width="480" height="230" fill="transparent" />
      {Array.from({ length: 9 }, (_, index) => <Contour key={index} index={index} x={x} y={y} hovering={hovering} />)}
      <motion.circle className="login-wave-dot" cx={x} cy={y} r="5" fill="#ff995d" />
      <motion.circle cx={x} cy={y} r="12" stroke="#ff995d" strokeOpacity=".2" />
    </svg>
    <span>CONNECTED ENVIRONMENT. INFORMED DECISIONS.</span>
  </div>;
}
