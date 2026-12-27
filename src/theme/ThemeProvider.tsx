import { flushSync } from 'react-dom';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Moon, Sun } from 'lucide-react';

export type ThemeMode = 'light' | 'dark';

const STORAGE_KEY = 'cfs-theme';

interface ThemeContextValue {
  theme: ThemeMode;
  setTheme: (mode: ThemeMode) => void;
  toggleTheme: () => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

function readInitialTheme(): ThemeMode {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (stored === 'light' || stored === 'dark') return stored;
  } catch {
    /* storage unavailable — fall through to system preference */
  }
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [theme, setThemeState] = useState<ThemeMode>(readInitialTheme);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      window.localStorage.setItem(STORAGE_KEY, theme);
    } catch {
      /* ignore */
    }
  }, [theme]);

  const setTheme = useCallback((mode: ThemeMode) => {
    const root = document.documentElement;
    const doc = document as Document & { startViewTransition?: (update: () => void) => unknown };
    // Lamp switch: the new theme spreads out from the tapped button, where the browser supports it.
    if (doc.startViewTransition && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const box = document.activeElement?.getBoundingClientRect();
      // Light rises from the bottom like a sunrise; dark spreads from the button like a lamp.
      const sunrise = mode === 'light';
      root.style.setProperty('--lamp-x', sunrise ? '50%' : `${box ? box.left + box.width / 2 : window.innerWidth}px`);
      root.style.setProperty('--lamp-y', sunrise ? '100%' : `${box ? box.top + box.height / 2 : 0}px`);
      root.style.setProperty('--lamp-time', sunrise ? '0.9s' : '0.6s');
      doc.startViewTransition(() => {
        flushSync(() => setThemeState(mode));
        root.setAttribute('data-theme', mode);
      });
      return;
    }
    root.classList.add('theme-transition');
    window.setTimeout(() => root.classList.remove('theme-transition'), 320);
    setThemeState(mode);
  }, []);

  const toggleTheme = useCallback(() => setTheme(theme === 'dark' ? 'light' : 'dark'), [theme, setTheme]);

  const value = useMemo(() => ({ theme, setTheme, toggleTheme }), [theme, setTheme, toggleTheme]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
};

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used inside ThemeProvider');
  return ctx;
}

interface ThemeToggleProps {
  /** `icon` = square header button, `segmented` = labelled two-way switch (used on the login screen). */
  variant?: 'icon' | 'segmented';
  className?: string;
}

export const ThemeToggle: React.FC<ThemeToggleProps> = ({ variant = 'icon', className = '' }) => {
  const { theme, setTheme, toggleTheme } = useTheme();

  if (variant === 'segmented') {
    return (
      <div
        role="radiogroup"
        aria-label="Colour theme"
        className={`inline-flex p-0.5 rounded-full border border-outline-variant bg-surface-container ${className}`}
      >
        {(['light', 'dark'] as const).map((mode) => {
          const Icon = mode === 'light' ? Sun : Moon;
          const active = theme === mode;
          return (
            <button
              key={mode}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => setTheme(mode)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[12px] font-semibold transition-colors ${
                active
                  ? 'bg-surface text-on-surface shadow-[var(--shadow-sm)]'
                  : 'text-on-surface-variant hover:text-on-surface'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {mode === 'light' ? 'Light' : 'Dark'}
            </button>
          );
        })}
      </div>
    );
  }

  const next = theme === 'dark' ? 'light' : 'dark';
  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={`Switch to ${next} theme`}
      title={`Switch to ${next} theme`}
      className={`relative w-9 h-9 inline-flex items-center justify-center rounded-xl border border-outline bg-surface text-tertiary hover:text-primary hover:border-primary-border hover:bg-primary-container transition-colors shadow-[var(--shadow-sm)] ${className}`}
    >
      {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
    </button>
  );
};
