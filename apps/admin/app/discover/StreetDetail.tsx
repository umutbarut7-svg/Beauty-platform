import { useEffect, useRef, useState } from "react";
import { storefront } from "@beauty-platform/types";
import { streetTileStatus } from "./street-tile-status";

type Point = NonNullable<storefront.Storefront["point"]>;

export function StreetDetail({ point, name }: { point: Point; name: string }) {
  // Changing a published location must never inherit a previous user's map
  // opening action or a stale tile load from another location.
  return (
    <StreetDetailForPoint
      key={JSON.stringify([point.latitude, point.longitude, name])}
      point={point}
      name={name}
    />
  );
}

function StreetDetailForPoint({ point, name }: { point: Point; name: string }) {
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
  const [attempt, retry] = useState(0);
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
  }, []);
  return (
    <>
      <div className="oz-street-map" ref={box}>
        <StreetTiles
          key={JSON.stringify([width, zoom, attempt])}
          point={point}
          name={name}
          width={width}
          zoom={zoom}
          retry={() => retry((value) => value + 1)}
        />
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

function StreetTiles({
  point,
  name,
  width,
  zoom,
  retry,
}: {
  point: Point;
  name: string;
  width: number;
  zoom: number;
  retry: () => void;
}) {
  const [error, fail] = useState(false);
  const [loaded, markLoaded] = useState<ReadonlySet<string>>(new Set());
  const tiles = storefront.streetTiles(point, width, zoom);
  const status = streetTileStatus(tiles, loaded, error);
  const ready = status === "ready";
  const marker = storefront.streetMarkers(point, width, zoom, [
    { businessId: "selected", name, point },
  ])[0];
  if (status === "failed")
    return (
      <div className="oz-street-status" role="status">
        Sokak haritası yüklenemedi.
        <button type="button" onClick={retry}>
          Yeniden dene
        </button>
      </div>
    );
  return (
    <>
      <div
        role={ready ? "img" : undefined}
        aria-label={ready ? name + " · Sokak haritası" : undefined}
        aria-hidden={!ready}
      >
        {tiles.map(({ url, left, top }) => (
          <img
            key={url}
            alt=""
            src={url}
            referrerPolicy="origin"
            onLoad={() =>
              markLoaded((previous) =>
                previous.has(url) ? previous : new Set([...previous, url]),
              )
            }
            onError={() => fail(true)}
            style={{ left, top }}
          />
        ))}
        {ready && marker && (
          <span
            className="oz-street-marker"
            style={{ left: marker.left, top: marker.top }}
            aria-hidden="true"
          />
        )}
      </div>
      {!ready && (
        <div className="oz-street-status" role="status">
          Sokak haritası yükleniyor…
        </div>
      )}
    </>
  );
}
