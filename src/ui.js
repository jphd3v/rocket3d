const TOAST_MS = 3600;
const ANNOUNCEMENT_MS = 2400;

let toastTimer = 0;
let announcementTimer = 0;

export function addElement(parent, className, text = '') {
  const element = document.createElement('div');
  element.className = className;
  element.textContent = text;
  parent.appendChild(element);
  return element;
}

export function showToast(title, text) {
  const toast = document.getElementById('toast');
  document.getElementById('toast-title').textContent = title;
  document.getElementById('toast-text').textContent = text;
  toast.classList.add('visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(function () {
    toast.classList.remove('visible');
  }, TOAST_MS);
}

// A few large words in the picture, for what begins.
export function announce(text) {
  const announcement = document.getElementById('announcement');
  announcement.textContent = text;
  announcement.classList.add('visible');
  clearTimeout(announcementTimer);
  announcementTimer = setTimeout(function () {
    announcement.classList.remove('visible');
  }, ANNOUNCEMENT_MS);
}
