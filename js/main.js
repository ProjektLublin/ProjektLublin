/* =====================================================================
   Projekt Lublin – js/main.js (punkt wejścia, tylko składa moduły)
   Mapa plików: patrz PROJECT_MAP.md
   Kolejność ma znaczenie: moduły rejestrują się w onLangChange / onRoute w tej kolejności.
   ===================================================================== */
import {
  initSmoothScroll, initSnow, initHeader, initLightbox, initCarousels, initGallery, initRouter
} from './ui/ui.js';
import { initI18n } from './core/core.js';
import { initMods, loadMods, initModModal, initModModalNav, initDownloadCounter } from './features/mods.js';
import { initPosts, loadPosts, initProgress, loadProgress, initCoop, initGuides } from './features/pages.js';
import { initNews } from './features/news.js';
import('./features/models.js').catch(err => console.error('Modele 3D:', err));

initSmoothScroll();
initSnow();                   // śnieg przed nagłówkiem – menu odczytuje jego stan
initHeader();
initLightbox();
initCarousels();
initGallery();
initPosts();
initProgress();
initMods();
initModModal();
initCoop();
initNews();

initRouter();                 // strona od razu, bez czekania na dane
initGuides();
initModModalNav();
initDownloadCounter();

(async () => {
  await initI18n();           // najpierw język, dopiero potem dane (render korzysta z t())
  loadPosts();
  loadMods();
  loadProgress();
})();