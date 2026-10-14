let style;

export default {
  init() {
    style = document.createElement('style');
    document.head.append(style);
  },
  onSettings(s) {
    style.textContent = s.css || '';
  },
  destroy() {
    style?.remove();
    style = null;
  },
};
