import { useRef, useState, type KeyboardEvent } from "react";
import { copy, views, type Language } from "./content";

export function Gallery({ language }: { language: Language }) {
  const [active, setActive] = useState(0);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const selected = views[active];
  const text = copy[language];

  function moveTab(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    let next: number;
    switch (event.key) {
      case "ArrowRight": next = (index + 1) % views.length; break;
      case "ArrowLeft": next = (index + views.length - 1) % views.length; break;
      case "Home": next = 0; break;
      case "End": next = views.length - 1; break;
      default: return;
    }
    event.preventDefault();
    setActive(next);
    tabs.current[next]?.focus();
  }

  return (
    <section id="features" className="container features" aria-labelledby="features-title">
      <h2 id="features-title">{text.previewTitle}</h2>
      <div className="gallery-tabs" role="tablist" aria-label={text.galleryLabel}>
        {views.map(({ id, title }, index) => (
          <button
            ref={(element) => { tabs.current[index] = element; }}
            key={id}
            id={`tab-${id}`}
            type="button"
            role="tab"
            aria-selected={index === active}
            aria-controls={`panel-${id}`}
            tabIndex={index === active ? 0 : -1}
            onClick={() => setActive(index)}
            onKeyDown={(event) => moveTab(event, index)}
          >
            {title[language]}
          </button>
        ))}
      </div>
      {views.map(({ id }, index) => (
        <div
          key={id}
          className="gallery-panel"
          id={`panel-${id}`}
          role="tabpanel"
          aria-labelledby={`tab-${id}`}
          hidden={index !== active}
        >
          {index === active && (
            <>
              <div className="gallery-description">
                <p>{selected.description[language]}</p>
                <a href={selected.image} target="_blank" rel="noreferrer">{text.original}</a>
              </div>
              <img src={selected.image} width={1440} height={selected.height} alt={selected.alt[language]} loading="lazy" decoding="async" />
            </>
          )}
        </div>
      ))}
    </section>
  );
}
