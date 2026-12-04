import React, { useEffect, useRef } from 'react';

interface PixelSnowProps {
  color?: string;
  flakeSize?: number;
  minFlakeSize?: number;
  pixelResolution?: number;
  speed?: number;
  depthFade?: number;
  farPlane?: number;
  brightness?: number;
  gamma?: number;
  density?: number;
  variant?: 'square' | 'round' | 'snowflake';
  direction?: number;
  className?: string;
  style?: React.CSSProperties;
}

interface Particle {
  x: number;
  y: number;
  size: number;
  velocity: number;
  alpha: number;
  phase: number;
}

const MIN_FRAME_INTERVAL = 1000 / 30;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/**
 * Lightweight ambient particle field.
 *
 * This intentionally uses a throttled 2D canvas instead of a dedicated WebGL
 * context. The effect appears in several screens, so avoiding a Three.js scene
 * per instance keeps startup, memory use and low-power devices predictable.
 */
export default function PixelSnow({
  color = '#ffffff',
  flakeSize = 0.01,
  minFlakeSize = 1.25,
  pixelResolution = 200,
  speed = 1.25,
  depthFade = 8,
  farPlane = 20,
  brightness = 1,
  gamma = 0.4545,
  density = 0.3,
  variant = 'square',
  direction = 125,
  className = '',
  style = {},
}: PixelSnowProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const context = canvas.getContext('2d', { alpha: true });
    if (!context) return;

    const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    const directionInRadians = (direction * Math.PI) / 180;
    const depthOpacity = clamp(depthFade / Math.max(farPlane, 1), 0.2, 1);
    const visualGamma = clamp(gamma * 1.35, 0.35, 1);
    let particles: Particle[] = [];
    let animationFrame = 0;
    let lastFrame = 0;
    let isVisible = true;
    let width = 0;
    let height = 0;

    const random = (() => {
      let seed = 0x2f6e2b1;
      return () => {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return seed / 4294967296;
      };
    })();

    const createParticles = () => {
      const area = width * height;
      const resolutionScale = clamp(pixelResolution / 200, 0.6, 1.5);
      const count = clamp(
        Math.round((area / 20_000) * Math.max(density, 0.08) * 3 * resolutionScale),
        8,
        96,
      );

      particles = Array.from({ length: count }, () => ({
        x: random() * width,
        y: random() * height,
        size: clamp(minFlakeSize + random() * flakeSize * 180, 1, 4),
        velocity: (0.45 + random() * 0.9) * speed,
        alpha: (0.18 + random() * 0.52) * depthOpacity,
        phase: random() * Math.PI * 2,
      }));
    };

    const resize = () => {
      const bounds = canvas.getBoundingClientRect();
      width = Math.max(1, Math.round(bounds.width));
      height = Math.max(1, Math.round(bounds.height));
      const ratio = Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      createParticles();
    };

    const drawParticle = (particle: Particle, timestamp: number) => {
      const shimmer = 0.8 + Math.sin(timestamp * 0.0015 + particle.phase) * 0.2;
      context.globalAlpha = clamp(particle.alpha * brightness * visualGamma * shimmer, 0, 0.9);
      context.fillStyle = color;

      if (variant === 'round') {
        context.beginPath();
        context.arc(particle.x, particle.y, particle.size / 2, 0, Math.PI * 2);
        context.fill();
        return;
      }

      const positionX = Math.round(particle.x);
      const positionY = Math.round(particle.y);
      context.fillRect(positionX, positionY, particle.size, particle.size);

      if (variant === 'snowflake' && particle.size > 1.5) {
        context.fillRect(positionX - particle.size, positionY, particle.size * 3, 1);
        context.fillRect(positionX, positionY - particle.size, 1, particle.size * 3);
      }
    };

    const render = (timestamp: number, advance: boolean) => {
      context.clearRect(0, 0, width, height);

      for (const particle of particles) {
        if (advance) {
          const distance = particle.velocity * 0.55;
          particle.x += Math.cos(directionInRadians) * distance;
          particle.y += Math.sin(directionInRadians) * distance;

          if (particle.x < -4) particle.x = width + 4;
          if (particle.x > width + 4) particle.x = -4;
          if (particle.y < -4) particle.y = height + 4;
          if (particle.y > height + 4) particle.y = -4;
        }

        drawParticle(particle, timestamp);
      }

      context.globalAlpha = 1;
    };

    const animate = (timestamp: number) => {
      animationFrame = window.requestAnimationFrame(animate);
      if (!isVisible || document.hidden || reducedMotionQuery.matches) return;
      if (timestamp - lastFrame < MIN_FRAME_INTERVAL) return;
      lastFrame = timestamp;
      render(timestamp, true);
    };

    const renderReducedMotionFrame = () => render(performance.now(), false);
    const handleMotionPreference = () => {
      if (reducedMotionQuery.matches) renderReducedMotionFrame();
    };
    const resizeObserver = new ResizeObserver(() => {
      resize();
      if (reducedMotionQuery.matches) renderReducedMotionFrame();
    });
    const visibilityObserver = new IntersectionObserver(([entry]) => {
      isVisible = entry.isIntersecting;
    });

    resize();
    renderReducedMotionFrame();
    resizeObserver.observe(canvas);
    visibilityObserver.observe(canvas);
    reducedMotionQuery.addEventListener('change', handleMotionPreference);
    animationFrame = window.requestAnimationFrame(animate);

    return () => {
      window.cancelAnimationFrame(animationFrame);
      resizeObserver.disconnect();
      visibilityObserver.disconnect();
      reducedMotionQuery.removeEventListener('change', handleMotionPreference);
    };
  }, [
    brightness,
    color,
    density,
    depthFade,
    direction,
    farPlane,
    flakeSize,
    gamma,
    minFlakeSize,
    pixelResolution,
    speed,
    variant,
  ]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={`pointer-events-none absolute inset-0 h-full w-full ${className}`}
      style={style}
    />
  );
}
