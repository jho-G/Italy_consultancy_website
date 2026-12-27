"use client";

import { useEffect, useRef, useState } from "react";

/** Large statement whose words light up in reading order while scrolling. */
export function Tagline({ text }: { text: string }) {
  const ref = useRef<HTMLParagraphElement>(null);
  const lines = text.split("\n").map((line) => line.split(" "));
  const total = lines.flat().length;
  // Starts fully lit so the text is complete without JavaScript.
  const [lit, setLit] = useState(total);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let frame = 0;
    let furthest = 0;

    const measure = () => {
      frame = 0;
      const box = ref.current?.getBoundingClientRect();
      if (!box) return;
      // 0 when the text top is at 85% of the screen, 1 when its middle is at 45%.
      const start = window.innerHeight * 0.85;
      const end = window.innerHeight * 0.45 - box.height / 2;
      const progress = Math.min(1, Math.max(0, (start - box.top) / (start - end)));
      furthest = Math.max(furthest, Math.round(progress * total));
      setLit(furthest);
      if (furthest === total) window.removeEventListener("scroll", schedule);
    };
    // At most one measurement per painted frame.
    const schedule = () => {
      frame ||= requestAnimationFrame(measure);
    };

    window.addEventListener("scroll", schedule, { passive: true });
    schedule();
    return () => {
      window.removeEventListener("scroll", schedule);
      cancelAnimationFrame(frame);
    };
  }, [total]);

  return (
    <section className="bg-brand-deep text-white">
      <div className="container-page py-24">
        <p ref={ref} className="mx-auto max-w-170 text-center text-balance heading-4 md:heading-2">
          {lines.map((words, lineIndex) => {
            const offset = lines.slice(0, lineIndex).flat().length;
            return (
              <span key={lineIndex} className="md:block">
                {words.map((word, index) => (
                  <span
                    key={index}
                    className={`transition-opacity duration-500 ${offset + index < lit ? "opacity-100" : "opacity-30"}`}
                  >
                    {word}{" "}
                  </span>
                ))}
              </span>
            );
          })}
        </p>
      </div>
    </section>
  );
}
