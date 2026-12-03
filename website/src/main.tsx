import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import logo from "../../public/favicon.svg";
import installer from "../../docs/screenshots/installer.png";
import { copy, links, name, overviewShot, repository, version, type Language } from "./content";
import { Gallery } from "./Gallery";
import "./styles.css";

type Theme = "light" | "dark";
const themeKey = "ccc-website-theme";

function initialLanguage(): Language {
  return new URLSearchParams(window.location.search).get("lang") === "en" ? "en" : "zh-CN";
}

function initialTheme(): Theme | null {
  try {
    const stored = localStorage.getItem(themeKey);
    return stored === "dark" || stored === "light" ? stored : null;
  } catch {
    return null;
  }
}

function useTheme() {
  const [override, setOverride] = useState(initialTheme);
  const [systemDark, setSystemDark] = useState(() => matchMedia("(prefers-color-scheme: dark)").matches);
  const theme = override ?? (systemDark ? "dark" : "light");
  useEffect(() => {
    const query = matchMedia("(prefers-color-scheme: dark)");
    const update = (event: MediaQueryListEvent) => setSystemDark(event.matches);
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  function toggleTheme() {
    const next = theme === "dark" ? "light" : "dark";
    setOverride(next);
    try { localStorage.setItem(themeKey, next); } catch { /* Keep the current page preference. */ }
  }

  return { theme, toggleTheme };
}

function Header({ language, changeLanguage }: { language: Language; changeLanguage: () => void }) {
  const text = copy[language];
  const { theme, toggleTheme } = useTheme();
  return (
    <header className="site-header">
      <div className="container header-inner">
        <a className="brand" href="#top"><img src={logo} alt="" width={34} height={34} /><span>{name}</span></a>
        <nav aria-label={text.nav}>
          <a href="#features">{text.showcase}</a>
          <a href="#compatibility">{text.compatibility}</a>
          <a href="#download">{text.install}</a>
        </nav>
        <div className="header-actions">
          <button type="button" onClick={changeLanguage} aria-label={text.languageLabel}>{text.otherLanguage}</button>
          <button type="button" className="theme-button" onClick={toggleTheme} aria-label={theme === "dark" ? text.light : text.dark}>
            <span aria-hidden="true">{theme === "dark" ? "☀" : "☾"}</span>
          </button>
        </div>
      </div>
    </header>
  );
}

function Hero({ language }: { language: Language }) {
  const text = copy[language];
  return (
    <section className="hero">
      <div className="container">
        <div className="hero-copy">
          <p className="platform">v{version} · {text.platform}</p>
          <h1>{name}</h1>
          <p className="tagline">{text.tagline}</p>
          <p className="hero-description">{text.description}</p>
          <div className="actions">
            <a className="button primary" href={links.download}>{text.download}</a>
            <a className="button secondary" href={links.releaseNotes}>{text.releaseNotes}</a>
          </div>
        </div>
        <figure className="hero-preview">
          <img src={overviewShot.image} width={1440} height={overviewShot.height} alt={overviewShot.alt[language]} fetchPriority="high" />
          <figcaption>{text.demo}</figcaption>
        </figure>
      </div>
    </section>
  );
}

function Resources({ language }: { language: Language }) {
  const text = copy[language];
  return (
    <div className="container resources">
      <section id="compatibility" aria-labelledby="support-title">
        <h2 id="support-title">{text.supportTitle}</h2>
        <p>{text.hardware}</p>
        <p>{text.capabilities}</p>
        <a href={links.support}>{text.supportLink}</a>
      </section>
      <section id="download" aria-labelledby="download-title">
        <h2 id="download-title">{text.installTitle}</h2>
        <p>{text.installDetails}</p>
        <a className="button primary" href={links.download}>{text.download}</a>
        <div className="download-links">
          <a href={links.checksum}>{text.verify}</a>
          <a href={links.gettingStarted}>{text.gettingStarted}</a>
        </div>
        <figure className="installer-preview">
          <img src={installer} width={768} height={512} loading="lazy" alt={text.installerPreview} />
        </figure>
      </section>
    </div>
  );
}

function Footer({ language }: { language: Language }) {
  const text = copy[language];
  const docs = language === "en" ? `${repository}/blob/main/README.en.md#documentation` : links.docs;
  return (
    <footer className="container site-footer">
      <a className="brand" href="#top"><img src={logo} alt="" width={30} height={30} /><span>{name}</span></a>
      <div>
        <a href={repository}>{text.source}</a>
        <a href={docs}>{text.docs}</a>
        <a href={links.feedback}>{text.feedback}</a>
        <a href={links.license}>{text.license}</a>
      </div>
    </footer>
  );
}

function App() {
  const [language, setLanguage] = useState(initialLanguage);
  const text = copy[language];
  useEffect(() => {
    document.documentElement.lang = language;
    document.title = `${name} · ${text.tagline}`;
  }, [language, text.tagline]);

  function changeLanguage() {
    const next = language === "en" ? "zh-CN" : "en";
    const url = new URL(window.location.href);
    if (next === "en") url.searchParams.set("lang", "en");
    else url.searchParams.delete("lang");
    window.history.replaceState(null, "", url);
    setLanguage(next);
  }

  return (
    <div id="top">
      <a className="skip" href="#main">{text.skip}</a>
      <Header language={language} changeLanguage={changeLanguage} />
      <main id="main">
        <Hero language={language} />
        <Gallery language={language} />
        <Resources language={language} />
      </main>
      <Footer language={language} />
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
