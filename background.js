// Кнопка расширения открывает боковую панель: она не закрывается,
// пока ты листаешь ВК, и перенос не обрывается на середине.
chrome.sidePanel
  .setPanelBehavior({ openPanelOnActionClick: true })
  .catch((e) => console.warn('sidePanel:', e));
