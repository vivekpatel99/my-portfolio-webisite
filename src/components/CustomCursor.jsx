import React, { useCallback, useLayoutEffect, useRef } from 'react';
import { m, useMotionValue, useSpring } from 'framer-motion';
import { useMediaQuery, useReducedMotionPreference } from '@/lib/useReducedMotionPreference';

const cursorSpring = { stiffness: 500, damping: 28 };

const ownCursorClass = (node) => {
  document.documentElement.classList.toggle('custom-cursor-enabled', Boolean(node));
};

const CustomCursor = () => {
  const hasFinePointer = useMediaQuery('(pointer: fine)');
  const reduceMotion = useReducedMotionPreference();
  const enabled = hasFinePointer && !reduceMotion;
  const cursorNode = useRef(null);
  const pointerReady = useRef(false);
  const x = useMotionValue(0);
  const y = useMotionValue(0);
  const springX = useSpring(x, cursorSpring);
  const springY = useSpring(y, cursorSpring);

  const setCursorNode = useCallback((node) => {
    cursorNode.current = node;
    if (!node) ownCursorClass(null);
  }, []);

  // Listen before paint so the first movement after the dot mounts cannot be lost.
  useLayoutEffect(() => {
    if (!enabled) return undefined;

    const handleMouseMove = ({ clientX, clientY }) => {
      const node = cursorNode.current;
      if (!node) return;

      if (!pointerReady.current) {
        x.jump(clientX);
        y.jump(clientY);
        springX.jump(clientX);
        springY.jump(clientY);
        node.style.visibility = 'visible';
        pointerReady.current = true;
        ownCursorClass(node);
        return;
      }

      x.set(clientX);
      y.set(clientY);
    };

    window.addEventListener('mousemove', handleMouseMove);
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      // The next dot stays hidden, with the native cursor shown, until the pointer moves again.
      pointerReady.current = false;
      ownCursorClass(null);
    };
  }, [enabled, springX, springY, x, y]);

  if (!enabled) {
    return null;
  }

  return (
    <m.div
      aria-hidden="true"
      data-custom-cursor=""
      ref={setCursorNode}
      style={{
        x: springX,
        y: springY,
        width: 16,
        height: 16,
        marginLeft: -8,
        marginTop: -8,
        visibility: 'hidden',
        backgroundColor: '#9372FF',
        mixBlendMode: 'difference',
      }}
      className="fixed top-0 left-0 rounded-full pointer-events-none z-[10001]"
    />
  );
};

export default CustomCursor;
