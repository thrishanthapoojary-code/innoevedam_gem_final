import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { motion } from "motion/react";
import {
  computeScrollDispersion,
  generateScatterVector,
} from "../lib/kineticGlass";

function findScrollParent(el: HTMLElement | null): HTMLElement | Window {
  let node = el?.parentElement || null;
  while (node) {
    const style = window.getComputedStyle(node);
    const overflowY = style.overflowY;
    if (
      (overflowY === "auto" || overflowY === "scroll") &&
      node.scrollHeight > node.clientHeight + 8
    ) {
      return node;
    }
    node = node.parentElement;
  }
  const mainEl = document.querySelector("main");
  if (mainEl && mainEl instanceof HTMLElement) {
    return mainEl;
  }
  return window;
}

export function useKineticSessionSeed() {
  const [seed, setSeed] = useState<number>(() =>
    Math.floor(Math.random() * 899999 + 100000)
  );
  const reshuffle = () =>
    setSeed(Math.floor(Math.random() * 899999 + 100000));
  return { seed, reshuffle };
}

interface KineticLiquidItemProps {
  children: ReactNode;
  index: number;
  sessionSeed: number;
  className?: string;
  scatterIntensity?: number;
  scrollDisperse?: boolean;
  scrollStrength?: number;
  scrollContainerRef?: RefObject<HTMLElement | null>;
}

/**
 * Wraps any Liquid Glass panel or card with:
 * 1. Randomized organic scatter entrance on dashboard open (or Reshuffle)
 *    that springs smoothly into crisp grid alignment.
 * 2. Compositor-only 60fps scroll-reactive alignment & dispersion: elements
 *    lock into sharp alignment near the viewport focal center and organically
 *    disperse outward along their unique scatter trajectory as you scroll.
 */
export function KineticLiquidItem({
  children,
  index,
  sessionSeed,
  className = "",
  scatterIntensity = 1,
  scrollDisperse = true,
  scrollStrength = 0.85,
  scrollContainerRef,
}: KineticLiquidItemProps) {
  const outerRef = useRef<HTMLDivElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);

  const vector = useMemo(
    () => generateScatterVector(sessionSeed, index, scatterIntensity),
    [sessionSeed, index, scatterIntensity]
  );

  useEffect(() => {
    if (!scrollDisperse) return;
    if (
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      return;
    }

    const outerEl = outerRef.current;
    const innerEl = innerRef.current;
    if (!outerEl || !innerEl) return;

    const scrollTarget =
      scrollContainerRef?.current || findScrollParent(outerEl);

    let rafId = 0;

    const applyScrollFrame = () => {
      rafId = 0;
      const rect = outerEl.getBoundingClientRect();
      if (rect.height === 0) return;

      let containerTop = 0;
      let containerHeight = window.innerHeight;
      if (scrollTarget instanceof HTMLElement) {
        const cRect = scrollTarget.getBoundingClientRect();
        containerTop = cRect.top;
        containerHeight = cRect.height;
      }

      if (containerHeight < 120) return;

      const elCenter = rect.top + rect.height * 0.5;
      const containerCenter = containerTop + containerHeight * 0.5;
      const normalizedOffset =
        (elCenter - containerCenter) / (containerHeight * 0.5);

      const frame = computeScrollDispersion(
        normalizedOffset,
        vector,
        scrollStrength
      );

      if (frame.aligned) {
        innerEl.style.transform = "translate3d(0px, 0px, 0px) rotate(0deg) scale(1)";
        innerEl.style.opacity = "1";
        innerEl.style.filter = "none";
      } else {
        innerEl.style.transform = `translate3d(${frame.tx}px, ${frame.ty}px, 0px) rotate(${frame.rotate}deg) scale(${frame.scale})`;
        innerEl.style.opacity = String(frame.opacity);
        innerEl.style.filter = frame.blur > 0.2 ? `blur(${frame.blur}px)` : "none";
      }
    };

    const scheduleUpdate = () => {
      if (!rafId) {
        rafId = window.requestAnimationFrame(applyScrollFrame);
      }
    };

    // Wait for entrance spring to settle briefly before applying edge dispersion
    const initTimer = window.setTimeout(scheduleUpdate, 650);
    scrollTarget.addEventListener("scroll", scheduleUpdate, { passive: true });
    window.addEventListener("resize", scheduleUpdate, { passive: true });

    return () => {
      window.clearTimeout(initTimer);
      if (rafId) window.cancelAnimationFrame(rafId);
      scrollTarget.removeEventListener("scroll", scheduleUpdate);
      window.removeEventListener("resize", scheduleUpdate);
      innerEl.style.transform = "";
      innerEl.style.opacity = "";
      innerEl.style.filter = "";
    };
  }, [scrollDisperse, scrollStrength, scrollContainerRef, vector]);

  return (
    <motion.div
      ref={outerRef}
      key={`${sessionSeed}-${index}`}
      initial={{
        x: vector.x,
        y: vector.y,
        rotate: vector.rotate,
        scale: vector.scale,
        opacity: 0,
        filter: `blur(${vector.blur}px)`,
      }}
      animate={{
        x: 0,
        y: 0,
        rotate: 0,
        scale: 1,
        opacity: 1,
        filter: "blur(0px)",
      }}
      transition={{
        type: "spring",
        stiffness: 138,
        damping: 20,
        mass: 0.86,
        delay: vector.delay,
      }}
      className={className}
      style={{ willChange: "transform, opacity" }}
    >
      <div
        ref={innerRef}
        className="h-full w-full transition-[transform,opacity,filter] duration-150 ease-out"
        style={{ willChange: "transform, opacity" }}
      >
        {children}
      </div>
    </motion.div>
  );
}
