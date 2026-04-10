// useWindowWidth.js - file purpose: .js code
// src/hooks/useWindowWidth.js
// Hook simples para obter a largura atual da janela com debounce no resize.

import { useEffect, useState } from "react";

export default function useWindowWidth() {
  const [width, setWidth] = useState(typeof window !== "undefined" ? window.innerWidth : 800);

  useEffect(() => {
    let timer;
    const handleResize = () => {
      clearTimeout(timer);
      timer = setTimeout(() => setWidth(window.innerWidth), 150);
    };
    window.addEventListener("resize", handleResize);
    return () => {
      window.removeEventListener("resize", handleResize);
      clearTimeout(timer);
    };
  }, []);

  return width;
}

