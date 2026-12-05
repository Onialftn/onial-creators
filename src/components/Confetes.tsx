"use client";
import { useEffect, useRef, useState } from "react";

const CORES = ["#E8B014", "#FFD966", "#3DDC97", "#FF5C8A", "#5CA8FF", "#FFFFFF"];

/**
 * Chuva de confetes quando o criador bate uma meta. Aparece uma vez só por meta batida
 * (fica anotado neste aparelho) e não roda para quem escolheu "poucas animações".
 */
export function Confetes({ chave, titulo, texto }: { chave: string; titulo: string; texto: string }) {
  const tela = useRef<HTMLCanvasElement>(null);
  const [aberto, setAberto] = useState(false);

  useEffect(() => {
    let visto = false;
    try { visto = localStorage.getItem(`onialConfete:${chave}`) === "1"; } catch { /* sem armazenamento: mostra mesmo assim */ }
    if (visto) return;
    setAberto(true);
    // anota que já viu (com um pequeno atraso, para não perder a animação se a página montar duas vezes)
    const marcar = setTimeout(() => { try { localStorage.setItem(`onialConfete:${chave}`, "1"); } catch { /* ok */ } }, 800);
    return () => clearTimeout(marcar);
  }, [chave]);

  // a chuva de confetes roda depois que a tela de parabéns aparece (o canvas já existe)
  useEffect(() => {
    if (!aberto) return;
    const calmo = document.documentElement.getAttribute("data-animacoes") === "poucas" || matchMedia("(prefers-reduced-motion: reduce)").matches;
    const c = tela.current;
    if (calmo || !c) return;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    const dpr = window.devicePixelRatio || 1;
    const ajustar = () => { c.width = innerWidth * dpr; c.height = innerHeight * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); };
    ajustar();
    addEventListener("resize", ajustar);
    const pedacos = Array.from({ length: 180 }, () => ({
      x: Math.random() * innerWidth, y: -20 - Math.random() * innerHeight * 0.6,
      vx: (Math.random() - 0.5) * 3, vy: 2 + Math.random() * 3.5,
      r: Math.random() * Math.PI, vr: (Math.random() - 0.5) * 0.25,
      w: 6 + Math.random() * 6, h: 8 + Math.random() * 8, cor: CORES[Math.floor(Math.random() * CORES.length)],
    }));
    const inicio = performance.now();
    let id = 0;
    const quadro = (t: number) => {
      const passou = t - inicio;
      ctx.clearRect(0, 0, innerWidth, innerHeight);
      ctx.globalAlpha = passou > 4500 ? Math.max(0, 1 - (passou - 4500) / 1000) : 1;
      for (const p of pedacos) {
        p.x += p.vx; p.y += p.vy; p.vy += 0.03; p.r += p.vr;
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r); ctx.fillStyle = p.cor; ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h * Math.abs(Math.cos(p.r))); ctx.restore();
      }
      if (passou < 5500) id = requestAnimationFrame(quadro); else ctx.clearRect(0, 0, innerWidth, innerHeight);
    };
    id = requestAnimationFrame(quadro);
    return () => { cancelAnimationFrame(id); removeEventListener("resize", ajustar); };
  }, [aberto]);

  if (!aberto) return null;
  return (
    <>
      <canvas ref={tela} aria-hidden="true" style={{ position: "fixed", inset: 0, width: "100vw", height: "100vh", pointerEvents: "none", zIndex: 100 }} />
      <div role="dialog" aria-modal="false" aria-label={titulo} style={{ position: "fixed", left: "50%", top: "18%", transform: "translateX(-50%)", zIndex: 101, width: "min(92vw, 420px)", padding: "22px 24px", borderRadius: 16, background: "var(--panel)", border: "1px solid var(--ouro)", boxShadow: "0 10px 40px rgba(0,0,0,.5)", textAlign: "center" }}>
        <div style={{ fontSize: 44, lineHeight: 1 }}>🏆</div>
        <div className="num" style={{ fontSize: 26, color: "var(--ouro-texto)", marginTop: 8 }}>{titulo}</div>
        <p style={{ margin: "6px 0 16px", color: "var(--text2)" }}>{texto}</p>
        <button type="button" className="btn-gold" onClick={() => setAberto(false)} style={{ minHeight: 42 }}>Bora pra próxima!</button>
      </div>
    </>
  );
}
