// Browsers that keep no data of this site, which some do in a frame of another
// site, throw at any use of their storage. What is written there then lasts until
// the page is left.
function createStorage(name) {
  const spare = new Map();
  return {
    // Returns null for what was never written.
    read: function (key) {
      if (spare.has(key)) return spare.get(key);
      try {
        return window[name].getItem(key);
      } catch {
        return null;
      }
    },
    write: function (key, value) {
      try {
        window[name].setItem(key, value);
      } catch {
        spare.set(key, String(value));
      }
    },
  };
}

export const storage = createStorage('localStorage');
// Until the window is closed.
export const windowStorage = createStorage('sessionStorage');
