import { useEffect, useRef, useState } from "react";
import { storefront } from "@beauty-platform/types";

type Point = NonNullable<storefront.Storefront["point"]>;

export function StreetDetail({ point, name }: { point: Point; name: string }) {
  const [show, toggle] = useState(false);
  const route = storefront.directions(point);
  if (!route) return null;
  return (
    <div className="oz-street">
      <div className="oz-street-actions">
        {Math.abs(point.latitude) <= 85 && (
          <button
            type="button"
            aria-expanded={show}
            onClick={() => toggle(!show)}
          >
            {show ? "Haritayı kapat" : "Sokakları göster · OpenStreetMap"}
          </button>
        )}
        <a href={route} target="_blank" rel="noopener noreferrer">
          Yol tarifi ↗
        </a>
      </div>
      {show && <StreetMap point={point} name={name} />}
    </div>
  );
}

function StreetMap({ point, name }: { point: Point; name: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, resize] = useState(0);
  const [zoom, setZoom] = useState(16);
  const [error, fail] = useState(false);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    function measure() {
      resize(el?.clientWidth ?? 0);
    }
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [error]);
  if (error)
    return (
      <div role="status">
        Sokak haritası yüklenemedi.{" "}
        <button type="button" onClick={() => fail(false)}>
          Yeniden dene
        </button>
      </div>
    );
  return (
    <>
      <div
        className="oz-street-map"
        ref={box}
        role="img"
        aria-label={name + " · Sokak haritası"}
      >
        {storefront
          .streetTiles(point, width, zoom)
          .map(({ url, left, top }) => (
            <img
              key={url}
              alt=""
              src={url}
              referrerPolicy="origin"
              onError={() => fail(true)}
              style={{ left, top }}
            />
          ))}
      </div>
      <div className="oz-street-actions">
        <a
          href="https://www.openstreetmap.org/copyright"
          target="_blank"
          rel="noopener noreferrer"
        >
          © OpenStreetMap contributors
        </a>
        <button
          type="button"
          aria-label="Uzaklaştır"
          disabled={zoom <= 14}
          onClick={() => setZoom(zoom - 1)}
        >
          −
        </button>
        <button
          type="button"
          aria-label="Yakınlaştır"
          disabled={zoom >= 18}
          onClick={() => setZoom(zoom + 1)}
        >
          +
        </button>
      </div>
    </>
  );
}
