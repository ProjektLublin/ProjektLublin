/* =====================================================================
   features/mod-modal-nav.js – zamykanie okna moda (#modModal)
   ---------------------------------------------------------------------
   – Esc zamyka tylko okno moda, a strona zostaje w zakładce „MODY".
   – Telefon: gest „wstecz" (przesunięcie od krawędzi ekranu) albo
     systemowy przycisk wstecz zamyka tylko okno moda, a nie całą zakładkę.
     Działa to tak: przy otwarciu okna dodajemy wpis do historii
     (ten sam adres, więc router nie zmienia strony), a „wstecz" go
     zdejmuje i zamyka okno.
   – Gdy okno zamkniesz krzyżykiem lub kliknięciem w tło, ten wpis
     jest usuwany z historii, więc kolejne „wstecz" działa normalnie.
   Działa bez zmian w js/features/mods.js (obserwuje klasę .open).
   Ładowany osobno w index.html (<script type="module">) – sam się uruchamia.
   ===================================================================== */
import { $ } from '../core/dom.js';

const modal = $('#modModal');
const KEY = 'plModModal';

let ignorePop = false;    // popstate wywołany przez nasze history.back()

const isOpen = () => !!modal && modal.classList.contains('open');
const ourEntryOnTop = () => !!(history.state && history.state[KEY]);

// zamknij okno tak, jak zrobiłby to mods.js (klik w ×), a w razie czego ręcznie
function closeModal() {
  if (!isOpen()) return;
  modal.querySelector('.mod-modal-close')?.click();
  if (isOpen()) {
    modal.classList.remove('open');
    document.body.classList.remove('modal-open');
  }
}

if (modal) {
  // po odświeżeniu strony nie zostawiaj „starego" wpisu okna w historii
  if (ourEntryOnTop()) {
    const st = { ...history.state }; delete st[KEY];
    history.replaceState(st, '', location.href);
  }

  // otwarcie / zamknięcie okna (niezależnie od tego, kto je zmienił)
  let wasOpen = isOpen();
  new MutationObserver(() => {
    const open = isOpen();
    if (open === wasOpen) return;
    wasOpen = open;

    if (open) {
      // nowy wpis w historii (ten sam adres – nie ma hashchange, zakładka się nie zmienia)
      if (!ourEntryOnTop()) history.pushState({ ...(history.state || {}), [KEY]: true }, '', location.href);
    } else if (ourEntryOnTop()) {
      // zamknięte krzyżykiem / tłem / Esc – zdejmij nasz wpis
      ignorePop = true;
      history.back();
    }
  }).observe(modal, { attributes: true, attributeFilter: ['class'] });

  // „wstecz" (gest na telefonie, przycisk w przeglądarce) przy otwartym oknie
  addEventListener('popstate', () => {
    if (ignorePop) { ignorePop = false; return; }
    if (isOpen()) closeModal();
  });

  // Esc – zamknij tylko okno moda (lightbox ma pierwszeństwo, jeśli jest otwarty nad oknem)
  addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !isOpen()) return;
    if ($('#lightbox')?.classList.contains('open')) return;
    e.preventDefault();
    closeModal();
  });
}
