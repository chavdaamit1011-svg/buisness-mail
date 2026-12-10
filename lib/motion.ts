import type { Transition, Variants } from "framer-motion";

/**
 * Shared Framer Motion configuration for KalpitMail.
 * Keeps transitions snappy, consistent, and accessible.
 */
export const springTransition: Transition = {
  type: "spring",
  stiffness: 420,
  damping: 34,
  mass: 0.8,
};

export const easeTransition: Transition = {
  duration: 0.22,
  ease: [0.22, 1, 0.36, 1],
};

export const pageVariants: Variants = {
  initial: { opacity: 0, y: 10 },
  animate: { opacity: 1, y: 0, transition: easeTransition },
  exit: { opacity: 0, y: -8, transition: { duration: 0.16 } },
};

export const paneVariants: Variants = {
  initial: { opacity: 0, x: 12 },
  animate: { opacity: 1, x: 0, transition: easeTransition },
  exit: { opacity: 0, x: -12, transition: { duration: 0.15 } },
};

export const modalVariants: Variants = {
  initial: { opacity: 0, scale: 0.96, y: 16 },
  animate: { opacity: 1, scale: 1, y: 0, transition: springTransition },
  exit: { opacity: 0, scale: 0.97, y: 12, transition: { duration: 0.15 } },
};

export const backdropVariants: Variants = {
  initial: { opacity: 0 },
  animate: { opacity: 1, transition: { duration: 0.18 } },
  exit: { opacity: 0, transition: { duration: 0.14 } },
};

export const hoverScaleProps = {
  whileHover: { scale: 1.02 },
  whileTap: { scale: 0.97 },
  transition: { duration: 0.15 },
};

export const hoverLiftProps = {
  whileHover: { y: -1.5 },
  whileTap: { scale: 0.98 },
  transition: { duration: 0.15 },
};
