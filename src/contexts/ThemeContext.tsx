
import React, { useEffect, useLayoutEffect, useState } from 'react';
import { ThemeContext, type Theme } from './theme';

interface ThemeProviderProps {
  children: React.ReactNode;
}

export const ThemeProvider = ({ children }: ThemeProviderProps) => {
  const [preference, setPreference] = useState<Theme | null>(() => {
    const saved = document.documentElement.dataset.themePreference;
    return saved === "light" || saved === "dark" ? saved : null;
  });
  const [media]=useState(()=>window.matchMedia("(prefers-color-scheme: dark)"));
  const [system,setSystem]=useState<Theme>(()=>media.matches?"dark":"light");
  const theme=preference??system;

  useEffect(() => {
    if(preference) return;
    const update=()=>setSystem(media.matches?"dark":"light");
    media.addEventListener("change",update);
    update();
    return ()=>media.removeEventListener("change",update);
  },[media,preference]);

  useLayoutEffect(() => {
    const root = window.document.documentElement;
    root.classList.remove('light', 'dark');
    root.classList.add(theme);
    root.style.colorScheme=theme;
  }, [theme]);

  const toggleTheme = () => {
    const next=theme==="light"?"dark":"light";
    document.documentElement.dataset.themePreference = next;
    setPreference(next);
    try { localStorage.setItem("themePreference",next); } catch { /* Storage may be disabled. */ }
  };

  return (
    <ThemeContext.Provider value={{ theme, toggleTheme }}>
      {children}
    </ThemeContext.Provider>
  );
};
