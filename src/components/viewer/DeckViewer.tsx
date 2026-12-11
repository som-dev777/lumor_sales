"use client";

// The deck viewer (F32 phase 2, PRD §6.6): the PDF page by page with pdf.js, Previous / Next,
// swipe and arrow keys, a page counter, fullscreen and Download. pdf.js loads only here.
import { ChevronLeft, ChevronRight, Download, Maximize, Minimize } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { COPY } from "@/lib/content-copy";
import { toggleFullscreen, useFullscreen } from "./browser";
import { useTrack } from "./tracker";
import styles from "./viewer.module.scss";

type Props = {
  title: string;
  pdfUrl: string;
  downloadUrl: string;
  downloadName: string;
};

type PdfDoc = import("pdfjs-dist").PDFDocumentProxy;
const SWIPE_PX = 50;

export function DeckViewer({ title, pdfUrl, downloadUrl, downloadName }: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [doc, setDoc] = useState<PdfDoc | null>(null);
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState<"loading" | "ready" | "failed">("loading");
  const [attempt, setAttempt] = useState(0);
  const [width, setWidth] = useState(0);
  const { active: fullscreen, supported: fsSupported } = useFullscreen();
  const swipe = useRef<number | null>(null);
  const total = doc?.numPages ?? 0;

  // Pages reached and downloads, for a share link's counts (phase 3; a no-op for previews).
  const track = useTrack();
  useEffect(() => {
    if (!total) return;
    track("page_view", { page, pages: total });
    if (page === total) track("complete");
  }, [page, total, track]);
  const download = () => track("download", { format: downloadName.split(".").pop() });

  // Load the PDF.
  useEffect(() => {
    let cancelled = false;
    let task: { destroy: () => Promise<void> } | null = null;
    (async () => {
      try {
        const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
        pdfjs.GlobalWorkerOptions.workerSrc = new URL(
          "pdfjs-dist/legacy/build/pdf.worker.min.mjs",
          import.meta.url,
        ).toString();
        const loading = pdfjs.getDocument({ url: pdfUrl });
        task = loading;
        const loaded = await loading.promise;
        if (cancelled) return;
        setDoc(loaded);
        setStatus("ready");
      } catch {
        if (!cancelled) setStatus("failed");
      }
    })();
    return () => {
      cancelled = true;
      void task?.destroy();
    };
  }, [pdfUrl, attempt]);

  // The sheet's width → the page's drawing size.
  useEffect(() => {
    const el = sheetRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    setWidth(el.clientWidth);
    return () => ro.disconnect();
  }, []);

  // Draw the page.
  useEffect(() => {
    if (!doc || !width || !canvasRef.current) return;
    let cancelled = false;
    let task: { cancel: () => void } | null = null;
    (async () => {
      try {
        const p = await doc.getPage(page);
        if (cancelled) return;
        const base = p.getViewport({ scale: 1 });
        const box = fullscreen
          ? Math.min(window.innerWidth / base.width, (window.innerHeight - 80) / base.height)
          : width / base.width;
        const ratio = Math.min(window.devicePixelRatio || 1, 3);
        const viewport = p.getViewport({ scale: box * ratio });
        const canvas = canvasRef.current!;
        canvas.width = Math.floor(viewport.width);
        canvas.height = Math.floor(viewport.height);
        const render = p.render({ canvas, viewport });
        task = render;
        await render.promise;
      } catch {
        // A newer page replaced this one.
      }
    })();
    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [doc, page, width, fullscreen]);

  const go = useCallback(
    (delta: number) => setPage((p) => Math.min(Math.max(1, p + delta), total || 1)),
    [total],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "ArrowRight" || e.key === "PageDown") go(1);
      else if (e.key === "ArrowLeft" || e.key === "PageUp") go(-1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go]);

  return (
    <div
      ref={rootRef}
      className={`${styles.deck} ${fullscreen ? styles.deckFull : ""}`}
      data-testid="deck"
      data-page={page}
    >
      {!fullscreen && (
        <div className={styles.deckHead}>
          <h1 className={styles.playerTitle}>{title}</h1>
          <a
            className={styles.downloadLink}
            href={downloadUrl}
            download={downloadName}
            onClick={download}
          >
            <Download aria-hidden /> {COPY.deck.download}
          </a>
        </div>
      )}
      <div
        ref={sheetRef}
        className={styles.deckSheet}
        onPointerDown={(e) => {
          swipe.current = e.clientX;
        }}
        onPointerUp={(e) => {
          if (swipe.current === null) return;
          const dx = e.clientX - swipe.current;
          swipe.current = null;
          if (Math.abs(dx) > SWIPE_PX) go(dx < 0 ? 1 : -1);
        }}
      >
        {status === "loading" && <p className={styles.center}>{COPY.deck.loading}</p>}
        {status === "failed" && (
          <div className={styles.center} role="alert">
            <p>{COPY.deck.failed}</p>
            <button
              type="button"
              className={styles.primary}
              onClick={() => {
                setStatus("loading");
                setAttempt((n) => n + 1);
              }}
            >
              {COPY.errors.retry}
            </button>
          </div>
        )}
        <canvas
          ref={canvasRef}
          className={styles.deckCanvas}
          hidden={status !== "ready"}
          role="img"
          aria-label={total ? `${title}: ${COPY.deck.page(page, total)}` : title}
        />
      </div>
      <nav className={styles.deckBar} aria-label="Deck controls">
        <button
          type="button"
          className={styles.control}
          onClick={() => go(-1)}
          disabled={page <= 1}
          aria-label={COPY.deck.previous}
        >
          <ChevronLeft />
        </button>
        <span className={styles.deckCount} aria-live="polite">
          {total ? COPY.deck.page(page, total) : "…"}
        </span>
        <button
          type="button"
          className={styles.control}
          onClick={() => go(1)}
          disabled={!total || page >= total}
          aria-label={COPY.deck.next}
        >
          <ChevronRight />
        </button>
        {fsSupported && (
          <button
            type="button"
            className={styles.control}
            onClick={() => void toggleFullscreen(rootRef.current)}
            aria-label={fullscreen ? "Exit fullscreen" : "Fullscreen"}
          >
            {fullscreen ? <Minimize /> : <Maximize />}
          </button>
        )}
        {fullscreen && (
          <a
            className={styles.downloadLink}
            href={downloadUrl}
            download={downloadName}
            onClick={download}
          >
            <Download aria-hidden /> {COPY.deck.download}
          </a>
        )}
      </nav>
    </div>
  );
}
